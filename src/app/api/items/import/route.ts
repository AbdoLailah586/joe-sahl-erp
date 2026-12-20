import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  items,
  itemPrices,
  warehouseStock,
  stockLedger,
  categories,
  accounts,
  accountLedger,
  auditLogs,
} from "@/db/schema";
import { bumpCatalogEpoch, getAuthContext } from "@/lib/auth";
import { canPerformAction, forbiddenResponse, unauthorizedResponse } from "@/lib/rbac";

export async function POST(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return unauthorizedResponse();

  const body = await req.json().catch(() => null);
  const kind = String(body?.kind || "items"); // items | accounts | opening_stock
  const rows = Array.isArray(body?.rows) ? body.rows : [];
  const warehouseId = String(body?.warehouseId || "wh-main");

  if (rows.length === 0) {
    return NextResponse.json({ error: "لا توجد صفوف صالحة للاستيراد" }, { status: 400 });
  }
  if (rows.length > 5000) {
    return NextResponse.json({ error: "الحد الأقصى 5000 صف في الدفعة الواحدة" }, { status: 400 });
  }

  if (kind === "items" || kind === "opening_stock") {
    if (!canPerformAction(ctx, "items.create") && !canPerformAction(ctx, "settings.manage")) {
      return forbiddenResponse("ليس لديك صلاحية استيراد الأصناف");
    }
  } else if (kind === "accounts") {
    if (!canPerformAction(ctx, "accounts.create_edit") && !canPerformAction(ctx, "settings.manage")) {
      return forbiddenResponse("ليس لديك صلاحية استيراد الحسابات");
    }
  }

  let imported = 0;
  let updated = 0;
  let skipped = 0;

  if (kind === "items") {
    const existingCats = await db.select().from(categories);
    const catByName = new Map(existingCats.map((c) => [c.nameAr.trim().toLowerCase(), c.id]));

    for (const r of rows) {
      const nameAr = String(r.nameAr || r.name || "").trim();
      if (!nameAr) {
        skipped += 1;
        continue;
      }
      const barcode = String(r.barcode || "").trim() || null;
      const code = String(r.code || "").trim() || null;
      const sellPrice = Math.max(0, Number(r.sellPrice || r.price || 0) || 0);
      const buyCost = Math.max(0, Number(r.cost || r.buyPrice || 0) || 0);
      const qty = Math.max(0, Number(r.quantity || r.qty || 0) || 0);
      const catName = String(r.category || "").trim();

      let catId: string | null = null;
      if (catName) {
        const hit = catByName.get(catName.toLowerCase());
        if (hit) {
          catId = hit;
        } else {
          const newCatId = `cat-${crypto.randomUUID().slice(0, 8)}`;
          await db.insert(categories).values({ id: newCatId, nameAr: catName, codePrefix: "IMP" });
          catByName.set(catName.toLowerCase(), newCatId);
          catId = newCatId;
        }
      }

      const existing = barcode
        ? await db.select({ id: items.id }).from(items).where(eq(items.barcode, barcode)).limit(1)
        : [];

      if (existing[0]) {
        await db
          .update(items)
          .set({
            nameAr,
            defaultSellPrice: sellPrice > 0 ? String(sellPrice) : undefined,
            weightedAvgCost: buyCost > 0 ? String(buyCost) : undefined,
            updatedAt: new Date(),
          })
          .where(eq(items.id, existing[0].id));
        if (qty > 0) {
          await db
            .insert(warehouseStock)
            .values({
              id: `${warehouseId}__${existing[0].id}`,
              warehouseId,
              itemId: existing[0].id,
              quantity: String(qty),
              reservedQuantity: "0",
            })
            .onConflictDoUpdate({
              target: warehouseStock.id,
              set: { quantity: sql`${warehouseStock.quantity} + ${qty}`, updatedAt: new Date() },
            });
        }
        updated += 1;
        continue;
      }

      const id = `item-${crypto.randomUUID().slice(0, 12)}`;
      await db.insert(items).values({
        id,
        code,
        barcode,
        nameAr,
        nameEn: String(r.nameEn || ""),
        categoryId: catId,
        unitId: "unit-piece",
        openingQty: String(qty),
        openingCost: String(buyCost),
        openingDate: qty > 0 ? new Date() : null,
        weightedAvgCost: String(buyCost),
        lastPurchasePrice: String(buyCost),
        lastPurchaseNetPrice: String(buyCost),
        defaultSellPrice: String(sellPrice),
        isActive: true,
      });
      await db.insert(itemPrices).values({
        id: `${id}__tier-retail`,
        itemId: id,
        tierId: "tier-retail",
        price: String(sellPrice),
      });
      await db.insert(warehouseStock).values({
        id: `${warehouseId}__${id}`,
        warehouseId,
        itemId: id,
        quantity: String(qty),
        reservedQuantity: "0",
      });
      if (qty > 0) {
        const ledId = `led-${crypto.randomUUID().slice(0, 12)}`;
        await db.insert(stockLedger).values({
          id: ledId,
          itemId: id,
          warehouseId,
          movementType: "opening",
          refType: "opening_import",
          refId: id,
          qtyIn: String(qty),
          qtyOut: "0",
          balanceAfter: String(qty),
          unitCost: String(buyCost),
          notes: "استيراد رصيد أول المدة من Excel",
          createdBy: ctx.effectiveUser.id,
        });
      }
      imported += 1;
    }
  } else if (kind === "opening_stock") {
    for (const r of rows) {
      const barcode = String(r.barcode || "").trim();
      const qty = Number(r.quantity ?? r.qty ?? 0);
      if (!barcode || !Number.isFinite(qty)) {
        skipped += 1;
        continue;
      }
      const found = await db.select().from(items).where(eq(items.barcode, barcode)).limit(1);
      if (!found[0]) {
        skipped += 1;
        continue;
      }
      const cost = r.cost != null ? Number(r.cost) : Number(found[0].weightedAvgCost || 0);
      await db
        .insert(warehouseStock)
        .values({
          id: `${warehouseId}__${found[0].id}`,
          warehouseId,
          itemId: found[0].id,
          quantity: String(Math.max(0, qty)),
          reservedQuantity: "0",
        })
        .onConflictDoUpdate({
          target: warehouseStock.id,
          set: { quantity: String(Math.max(0, qty)), updatedAt: new Date() },
        });
      await db.insert(stockLedger).values({
        id: `led-${crypto.randomUUID().slice(0, 12)}`,
        itemId: found[0].id,
        warehouseId,
        movementType: "opening",
        refType: "opening_import",
        refId: found[0].id,
        qtyIn: String(Math.max(0, qty)),
        qtyOut: "0",
        balanceAfter: String(Math.max(0, qty)),
        unitCost: String(Math.max(0, cost)),
        notes: "تحديث رصيد أول المدة عبر الاستيراد",
        createdBy: ctx.effectiveUser.id,
      });
      updated += 1;
    }
  } else if (kind === "accounts") {
    for (const r of rows) {
      const name = String(r.name || "").trim();
      if (!name) {
        skipped += 1;
        continue;
      }
      const rawType = String(r.accountType || r.type || "customer").trim().toLowerCase();
      const accountType = rawType.includes("مورد") || rawType === "supplier" ? "supplier" : rawType.includes("مندوب") ? "sales_rep" : "customer";
      const bal = Number(r.openingBalance ?? r.balance ?? 0) || 0;
      const id = `acc-${crypto.randomUUID().slice(0, 12)}`;
      await db.insert(accounts).values({
        id,
        name,
        accountType,
        phone: String(r.phone || "").trim(),
        classification: String(r.classification || "").trim(),
        address1: String(r.address || "").trim(),
        code: String(r.code || "").trim() || null,
        openingBalance: String(bal),
        currentBalance: String(bal),
        notes: String(r.notes || "").trim(),
        isActive: true,
      });
      if (bal !== 0) {
        await db.insert(accountLedger).values({
          id: `aled-${crypto.randomUUID().slice(0, 12)}`,
          accountId: id,
          refType: "opening",
          refId: id,
          debitAmount: bal > 0 ? String(bal) : "0",
          creditAmount: bal < 0 ? String(Math.abs(bal)) : "0",
          balanceAfter: String(bal),
          notes: "رصيد افتتاحي من استيراد Excel",
        });
      }
      imported += 1;
    }
  } else {
    return NextResponse.json({ error: "نوع استيراد غير معروف" }, { status: 400 });
  }

  await bumpCatalogEpoch();
  await db.insert(auditLogs).values({
    id: `aud-${crypto.randomUUID().slice(0, 16)}`,
    actorUserId: ctx.realUser.id,
    actorName: ctx.realUser.displayName,
    action: `import_${kind}`,
    entityType: kind,
    afterJson: { imported, updated, skipped },
    ipAddress: ctx.clientIp,
  });

  return NextResponse.json({ ok: true, imported, updated, skipped });
}
