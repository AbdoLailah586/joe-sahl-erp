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
  canPerformAction,
  canViewCosts,
  forbiddenResponse,
  isWarehouseAllowed,
  stripRestrictedColumns,
  unauthorizedResponse,
} from "@/lib/rbac";
import { enqueueItemsSync } from "@/lib/joe-store-sync";

export async function GET(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return unauthorizedResponse();
  if (!canAccessPage(ctx, "items") && !canAccessPage(ctx, "pos") && !canAccessPage(ctx, "sales_scan")) {
    return forbiddenResponse();
  }

  const categoryId = req.nextUrl.searchParams.get("categoryId");
  const warehouseId = req.nextUrl.searchParams.get("warehouseId");
  const q = (req.nextUrl.searchParams.get("q") || "").trim().toLowerCase();

  const [itemRows, priceRows, stockRows, catRows, unitRows] = await Promise.all([
    db.select().from(items).where(eq(items.isActive, true)),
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

  const list = itemRows
    .filter((i) => {
      if (categoryScope !== "all" && (!i.categoryId || !categoryScope.includes(i.categoryId))) return false;
      if (categoryId && categoryId !== "all" && i.categoryId !== categoryId) return false;
      if (q) {
        const hay = `${i.itemNumber} ${i.code || ""} ${i.barcode || ""} ${i.nameAr} ${i.nameEn}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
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

  await db.transaction(async (tx) => {
    await tx.insert(items).values({
      id: itemId,
      code: body.code ? String(body.code).trim() : null,
      barcode: body.barcode ? String(body.barcode).trim() : `200${Math.floor(100000000 + Math.random() * 899999999)}`,
      nameAr,
      nameEn: String(body.nameEn || "").trim(),
      categoryId,
      unitId,
      brand: String(body.brand || "").trim(),
      specsText: String(body.specsText || "").trim(),
      joeStoreProductId: body.joeStoreProductId || null,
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

  await bumpCatalogEpoch();
  await enqueueItemsSync([itemId], "item_create");

  return NextResponse.json({ ok: true, id: itemId });
}

export async function PATCH(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return unauthorizedResponse();
  if (!canPerformAction(ctx, "items.edit")) return forbiddenResponse();

  const body = await req.json();
  const id = String(body.id || "");
  if (!id) return NextResponse.json({ error: "معرف الصنف مطلوب" }, { status: 400 });

  const existingRows = await db.select().from(items).where(eq(items.id, id)).limit(1);
  const existing = existingRows[0];
  if (!existing) return NextResponse.json({ error: "الصنف غير موجود" }, { status: 404 });

  const updates: Record<string, unknown> = { updatedAt: new Date() };
  if (body.nameAr !== undefined) updates.nameAr = String(body.nameAr).trim();
  if (body.nameEn !== undefined) updates.nameEn = String(body.nameEn).trim();
  if (body.code !== undefined) updates.code = body.code ? String(body.code).trim() : null;
  if (body.barcode !== undefined) updates.barcode = body.barcode ? String(body.barcode).trim() : null;
  if (body.categoryId !== undefined) updates.categoryId = body.categoryId || null;
  if (body.unitId !== undefined) updates.unitId = body.unitId || null;
  if (body.brand !== undefined) updates.brand = String(body.brand || "");
  if (body.specsText !== undefined) updates.specsText = String(body.specsText || "");
  if (body.reorderPoint !== undefined) updates.reorderPoint = String(Math.max(0, Number(body.reorderPoint)));
  if (body.minSellPrice !== undefined) updates.minSellPrice = String(Math.max(0, Number(body.minSellPrice)));
  if (body.defaultDiscountPct !== undefined) {
    updates.defaultDiscountPct = String(Math.max(0, Math.min(100, Number(body.defaultDiscountPct))));
  }

  const newSellPrice = body.defaultSellPrice !== undefined ? Math.max(0, Number(body.defaultSellPrice)) : Number(existing.defaultSellPrice);
  if (body.defaultSellPrice !== undefined) {
    updates.defaultSellPrice = String(newSellPrice);
  }

  // Handle opening qty modification warning/protection (Video 3)
  let openingDelta = 0;
  if (body.openingQty !== undefined && Number(body.openingQty) !== Number(existing.openingQty)) {
    const movCount = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(stockLedger)
      .where(and(eq(stockLedger.itemId, id), ne(stockLedger.movementType, "opening")));

    if ((movCount[0]?.count ?? 0) > 0 && !body.forceOpeningEdit) {
      return NextResponse.json(
        {
          error: "توجد حركات بيع/شراء سابقة على هذا الصنف؛ تعديل الكمية الافتتاحية قد يغير الرصيد التراكمي. استخدم التسوية أو الجرد أو أكد التعديل.",
          requiresForce: true,
        },
        { status: 409 }
      );
    }
    openingDelta = Number(body.openingQty) - Number(existing.openingQty);
    updates.openingQty = String(Math.max(0, Number(body.openingQty)));
  }

  await db.transaction(async (tx) => {
    await tx.update(items).set(updates).where(eq(items.id, id));

    if (newSellPrice !== Number(existing.defaultSellPrice)) {
      await tx.insert(itemPriceHistory).values({
        id: `ph-${crypto.randomUUID().slice(0, 14)}`,
        itemId: id,
        fieldChanged: "sell_price",
        oldValue: existing.defaultSellPrice,
        newValue: String(newSellPrice),
        reason: "تعديل يدوي من كارت الصنف",
        changedBy: ctx.effectiveUser.id,
      });
    }

    if (body.tierPrices && typeof body.tierPrices === "object") {
      for (const [tierId, price] of Object.entries(body.tierPrices as Record<string, number>)) {
        await tx
          .insert(itemPrices)
          .values({
            id: `ip-${id}-${tierId}`.slice(0, 95),
            itemId: id,
            tierId,
            price: String(Math.max(0, Number(price || 0))),
          })
          .onConflictDoUpdate({
            target: [itemPrices.itemId, itemPrices.tierId],
            set: { price: String(Math.max(0, Number(price || 0))) },
          });
      }
    }

    if (openingDelta !== 0) {
      const whId = String(body.warehouseId || "wh-main");
      const wsRows = await tx
        .select()
        .from(warehouseStock)
        .where(and(eq(warehouseStock.warehouseId, whId), eq(warehouseStock.itemId, id)))
        .limit(1);
      if (wsRows[0]) {
        const nextQty = Math.max(0, Number(wsRows[0].quantity) + openingDelta);
        await tx
          .update(warehouseStock)
          .set({ quantity: String(nextQty), updatedAt: new Date() })
          .where(eq(warehouseStock.id, wsRows[0].id));
      }
    }
  });

  await bumpCatalogEpoch();
  await enqueueItemsSync([id], "item_edit");

  return NextResponse.json({ ok: true });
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
