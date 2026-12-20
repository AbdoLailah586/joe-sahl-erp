import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { eq, and, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  items,
  itemPrices,
  warehouseStock,
  stockBatches,
  stockLedger,
  categories,
  units,
  itemPriceHistory,
  invoiceItems,
  auditLogs,
} from "@/db/schema";
import { bumpCatalogEpoch, getAuthContext } from "@/lib/auth";
import {
  canAccessPage,
  canEditAnyItemField,
  canPerformAction,
  canViewCosts,
  forbiddenResponse,
  isWarehouseAllowed,
  stripRestrictedColumns,
  unauthorizedResponse,
} from "@/lib/rbac";
import { createJoeStoreProductForItem, enqueueItemsSync } from "@/lib/joe-store-sync";
import { applyItemFieldEdits, ItemPermissionError } from "@/lib/item-edits";
import { searchErpItems } from "@/lib/nlp-search";

export async function GET(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return unauthorizedResponse();
  if (!canAccessPage(ctx, "items") && !canAccessPage(ctx, "pos") && !canAccessPage(ctx, "sales_scan")) {
    return forbiddenResponse();
  }

  const categoryId = req.nextUrl.searchParams.get("categoryId");
  const warehouseId = req.nextUrl.searchParams.get("warehouseId");
  const includeInactive = req.nextUrl.searchParams.get("includeInactive") === "1";
  const q = (req.nextUrl.searchParams.get("q") || "").trim().toLowerCase();

  const [itemRows, priceRows, stockRows, catRows, unitRows] = await Promise.all([
    includeInactive ? db.select().from(items) : db.select().from(items).where(eq(items.isActive, true)),
    db.select().from(itemPrices),
    db.select().from(warehouseStock),
    db.select().from(categories),
    db.select().from(units),
  ]);

  const catMap = new Map(catRows.map((c) => [c.id, c.nameAr]));
  const unitMap = new Map(unitRows.map((u) => [u.id, u.nameAr]));
  const priceMap = new Map<string, Record<string, number>>();
  for (const p of priceRows) {
    const obj = priceMap.get(p.itemId) ?? {};
    obj[p.tierId] = Number(p.price);
    priceMap.set(p.itemId, obj);
  }

  const stockMap = new Map<string, { qty: number; reserved: number }>();
  for (const s of stockRows) {
    if (!isWarehouseAllowed(ctx, s.warehouseId)) continue;
    if (warehouseId && warehouseId !== "all" && s.warehouseId !== warehouseId) continue;
    const prev = stockMap.get(s.itemId) ?? { qty: 0, reserved: 0 };
    prev.qty += Number(s.quantity || 0);
    prev.reserved += Number(s.reservedQuantity || 0);
    stockMap.set(s.itemId, prev);
  }

  const showCosts = canViewCosts(ctx);
  const categoryScope = ctx.permissions.dataScope.category_ids;

  const baseItems = itemRows.filter((i) => {
    if (categoryScope !== "all" && (!i.categoryId || !categoryScope.includes(i.categoryId))) return false;
    if (categoryId && categoryId !== "all" && i.categoryId !== categoryId) return false;
    return true;
  });

  const matchedItems = q
    ? searchErpItems(
        baseItems.map((i) => ({
          ...i,
          categoryName: i.categoryId ? catMap.get(i.categoryId) || "عام" : "عام",
          quantity: stockMap.get(i.id)?.qty ?? 0,
        })),
        q,
        { topK: baseItems.length },
      ).results.map((h) => h.item)
    : baseItems;

  const list = matchedItems
    .map((i) => {
      const st = stockMap.get(i.id) ?? { qty: 0, reserved: 0 };
      const tierPrices = priceMap.get(i.id) ?? { "tier-retail": Number(i.defaultSellPrice) };
      const row: Record<string, unknown> = {
        id: i.id,
        itemNumber: i.itemNumber,
        code: i.code,
        barcode: i.barcode,
        nameAr: i.nameAr,
        nameEn: i.nameEn,
        categoryId: i.categoryId,
        categoryName: i.categoryId ? catMap.get(i.categoryId) || "عام" : "عام",
        unitId: i.unitId,
        unitName: i.unitId ? unitMap.get(i.unitId) || "قطعة" : "قطعة",
        brand: i.brand,
        specsText: i.specsText,
        imageUrl: i.imageUrl,
        joeStoreProductId: i.joeStoreProductId,
        joeStoreStatus: i.joeStoreProductId ? (st.qty > 0 ? "متاح بالموقع" : "مغلق لنفاد الكمية") : "غير مربوط",
        openingQty: Number(i.openingQty),
        openingCost: showCosts ? Number(i.openingCost) : undefined,
        quantity: st.qty,
        reservedQuantity: st.reserved,
        defaultSellPrice: Number(i.defaultSellPrice),
        wholesalePrice: tierPrices["tier-wholesale"] ?? Number(i.defaultSellPrice),
        minSellPrice: Number(i.minSellPrice),
        defaultDiscountPct: Number(i.defaultDiscountPct),
        reorderPoint: Number(i.reorderPoint),
        tierPrices,
        isActive: i.isActive,
      };
      if (showCosts) {
        row.weightedAvgCost = Number(i.weightedAvgCost);
        row.lastPurchasePrice = Number(i.lastPurchasePrice);
        row.lastPurchaseNetPrice = Number(i.lastPurchaseNetPrice);
        row.expectedProfit = Math.round((Number(i.defaultSellPrice) - Number(i.weightedAvgCost)) * 100) / 100;
      }
      return row;
    });

  return NextResponse.json({
    items: stripRestrictedColumns(ctx, "items", list),
  });
}

export async function POST(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return unauthorizedResponse();
  if (!canPerformAction(ctx, "items.create")) return forbiddenResponse();

  const body = await req.json();
  const nameAr = String(body.nameAr || "").trim();
  if (!nameAr) {
    return NextResponse.json({ error: "اسم الصنف مطلوب" }, { status: 400 });
  }

  const itemId = `itm-${crypto.randomUUID().slice(0, 12)}`;
  const warehouseId = String(body.warehouseId || "wh-main");
  let categoryId = body.categoryId ? String(body.categoryId) : null;
  if (!categoryId && body.newCategoryName) {
    const newCatName = String(body.newCategoryName).trim();
    if (newCatName) {
      categoryId = `cat-${crypto.randomUUID().slice(0, 8)}`;
      await db.insert(categories).values({ id: categoryId, nameAr: newCatName, isActive: true });
    }
  }

  let unitId = body.unitId ? String(body.unitId) : "unit-piece";
  if (body.newUnitName) {
    const newUnit = String(body.newUnitName).trim();
    if (newUnit) {
      unitId = `unit-${crypto.randomUUID().slice(0, 8)}`;
      await db.insert(units).values({ id: unitId, nameAr: newUnit, isActive: true });
    }
  }

  const openingQty = Math.max(0, Number(body.openingQty ?? 0));
  const openingCost = Math.max(0, Number(body.openingCost ?? 0));
  const defaultSellPrice = Math.max(0, Number(body.defaultSellPrice ?? 0));
  const minSellPrice = Math.max(0, Number(body.minSellPrice ?? 0));
  const defaultDiscountPct = Math.max(0, Math.min(100, Number(body.defaultDiscountPct ?? 0)));
  const openingDate = body.openingDate ? new Date(body.openingDate) : new Date("2026-01-01T00:00:00.000Z");
  const finalBarcode = body.barcode ? String(body.barcode).trim() : `200${Math.floor(100000000 + Math.random() * 899999999)}`;
  const finalCode = body.code ? String(body.code).trim() : "";
  const joeStoreProductId = body.joeStoreProductId
    ? String(body.joeStoreProductId)
    : body.publishToJoeStore
      ? `prod-erp-${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`
      : null;

  await db.transaction(async (tx) => {
    await tx.insert(items).values({
      id: itemId,
      code: finalCode || null,
      barcode: finalBarcode,
      nameAr,
      nameEn: String(body.nameEn || "").trim(),
      categoryId,
      unitId,
      brand: String(body.brand || "").trim(),
      specsText: String(body.specsText || "").trim(),
      joeStoreProductId,
      openingQty: String(openingQty),
      openingCost: String(openingCost),
      openingDate,
      weightedAvgCost: String(openingCost),
      lastPurchasePrice: String(openingCost),
      lastPurchaseNetPrice: String(openingCost),
      defaultSellPrice: String(defaultSellPrice),
      minSellPrice: String(minSellPrice),
      defaultDiscountPct: String(defaultDiscountPct),
      reorderPoint: String(Math.max(0, Number(body.reorderPoint ?? 3))),
      isActive: true,
    });

    const tierPrices: Record<string, number> = body.tierPrices || { "tier-retail": defaultSellPrice };
    if (!tierPrices["tier-retail"]) tierPrices["tier-retail"] = defaultSellPrice;
    for (const [tierId, price] of Object.entries(tierPrices)) {
      await tx.insert(itemPrices).values({
        id: `ip-${itemId}-${tierId}`.slice(0, 95),
        itemId,
        tierId,
        price: String(Math.max(0, Number(price || 0))),
      });
    }

    await tx.insert(warehouseStock).values({
      id: `ws-${warehouseId}-${itemId}`.slice(0, 115),
      warehouseId,
      itemId,
      quantity: String(openingQty),
      reservedQuantity: "0",
    });

    if (openingQty > 0) {
      const totalCost = Math.round(openingQty * openingCost * 100) / 100;
      await tx.insert(stockBatches).values({
        id: `bat-open-${itemId}`,
        itemId,
        warehouseId,
        sourceType: "opening",
        sourceId: "opening",
        receivedAt: openingDate,
        initialQty: String(openingQty),
        remainingQty: String(openingQty),
        soldQty: "0",
        unitCost: String(openingCost),
        totalCost: String(totalCost),
        notes: "رصيد افتتاحي",
      });

      await tx.insert(stockLedger).values({
        id: `led-open-${itemId}`,
        itemId,
        warehouseId,
        movementType: "opening",
        refType: "opening",
        refId: "opening",
        refNumber: "OPEN",
        qtyIn: String(openingQty),
        qtyOut: "0",
        balanceAfter: String(openingQty),
        unitSellPrice: "0",
        totalSell: "0",
        unitCost: String(openingCost),
        totalCost: String(totalCost),
        profit: "0",
        notes: "رصيد افتتاحي",
        movementDate: openingDate,
        createdBy: ctx.effectiveUser.id,
      });
    }

    await tx.insert(auditLogs).values({
      id: `aud-${crypto.randomUUID().slice(0, 16)}`,
      actorUserId: ctx.effectiveUser.id,
      actorName: ctx.effectiveUser.displayName,
      action: "create_item",
      entityType: "item",
      entityId: itemId,
      afterJson: { nameAr, defaultSellPrice, openingQty },
      ipAddress: ctx.clientIp,
    });
  });

  if (body.publishToJoeStore && joeStoreProductId) {
    const catKey = (categoryId || "accessories").replace(/^cat-/, "");
    await createJoeStoreProductForItem({
      joeProductId: joeStoreProductId,
      nameAr,
      nameEn: String(body.nameEn || "").trim(),
      categoryKey: catKey || "accessories",
      brand: String(body.brand || "").trim(),
      sellPrice: defaultSellPrice,
      costPrice: openingCost,
      stockQty: openingQty,
      barcode: finalBarcode,
      code: finalCode,
      isActive: true,
    }).catch(() => {});
  }

  await bumpCatalogEpoch();
  await enqueueItemsSync([itemId], "item_create", { syncPrice: true, syncName: true, syncBarcode: true });

  return NextResponse.json({ ok: true, id: itemId, joeStoreProductId });
}

export async function PATCH(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return unauthorizedResponse();
  if (!canEditAnyItemField(ctx)) return forbiddenResponse();

  const body = await req.json();
  const id = String(body.id || "");
  if (!id) return NextResponse.json({ error: "معرف الصنف مطلوب" }, { status: 400 });

  const existingRows = await db.select().from(items).where(eq(items.id, id)).limit(1);
  const existing = existingRows[0];
  if (!existing) return NextResponse.json({ error: "الصنف غير موجود" }, { status: 404 });

  try {
    const res = await db.transaction(async (tx) => {
      return applyItemFieldEdits(tx, ctx, existing, body, "تعديل مباشر من كارت الصنف");
    });

    if (res.requiresForce) {
      return NextResponse.json(
        {
          error: "توجد حركات بيع/شراء سابقة على هذا الصنف؛ تعديل الكمية الافتتاحية قد يغير الرصيد التراكمي. استخدم تعديل الكمية الحالية أو أكد التعديل.",
          requiresForce: true,
        },
        { status: 409 }
      );
    }

    if (res.changed) {
      await bumpCatalogEpoch();
      await enqueueItemsSync([id], "item_edit", {
        syncPrice: res.syncPrice,
        syncName: res.syncName,
        syncBarcode: res.syncBarcode,
      });
    }

    return NextResponse.json({ ok: true, ...res });
  } catch (err) {
    if (err instanceof ItemPermissionError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "فشل تحديث الصنف" },
      { status: 400 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return unauthorizedResponse();
  if (!canPerformAction(ctx, "items.delete")) return forbiddenResponse();

  const id = req.nextUrl.searchParams.get("id");
  if (!id) return NextResponse.json({ error: "معرف الصنف مطلوب" }, { status: 400 });

  const invRefs = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(invoiceItems)
    .where(eq(invoiceItems.itemId, id));

  if ((invRefs[0]?.count ?? 0) > 0) {
    return NextResponse.json(
      { error: "يوجد فواتير مسجلة لهذا الصنف — لا يمكن حذفه حسب قواعد البرنامج (فيديو 3)." },
      { status: 409 }
    );
  }

  await db.delete(items).where(eq(items.id, id));
  await bumpCatalogEpoch();

  return NextResponse.json({ ok: true });
}
