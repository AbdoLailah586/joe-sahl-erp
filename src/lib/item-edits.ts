import crypto from "node:crypto";
import { and, eq, ne, sql } from "drizzle-orm";
import type { DB } from "@/db";
import {
  items,
  itemPrices,
  itemPriceHistory,
  warehouseStock,
  stockAdjustments,
  stockBatches,
  stockLedger,
  auditLogs,
} from "@/db/schema";
import type { AuthContext } from "@/lib/auth";
import { canPerformAction, isWarehouseAllowed } from "@/lib/rbac";
import { round2 } from "@/lib/accounting";

export interface ItemPatchInput {
  id: string;
  nameAr?: string;
  nameEn?: string;
  code?: string | null;
  barcode?: string | null;
  defaultSellPrice?: number;
  minSellPrice?: number;
  defaultDiscountPct?: number;
  tierPrices?: Record<string, number>;
  currentQty?: number;
  warehouseId?: string;
  categoryId?: string | null;
  unitId?: string | null;
  brand?: string;
  specsText?: string;
  reorderPoint?: number;
  isActive?: boolean;
  openingQty?: number;
  forceOpeningEdit?: boolean;
}

export class ItemPermissionError extends Error {
  status: number;
  constructor(message: string, status = 403) {
    super(message);
    this.status = status;
  }
}

type DbTx = Parameters<Parameters<DB["transaction"]>[0]>[0];

export async function applyItemFieldEdits(
  tx: DbTx,
  ctx: AuthContext,
  existing: typeof items.$inferSelect,
  patch: ItemPatchInput,
  reasonLabel = "تعديل مباشر على المنتج"
): Promise<{
  changed: boolean;
  syncPrice: boolean;
  syncName: boolean;
  syncBarcode: boolean;
  qtyChanged: boolean;
  requiresForce?: boolean;
}> {
  const id = existing.id;
  const warehouseId = String(patch.warehouseId || "wh-main");
  const updates: Record<string, unknown> = { updatedAt: new Date() };

  let changed = false;
  let syncPrice = false;
  let syncName = false;
  let syncBarcode = false;
  let qtyChanged = false;

  // 1. Name edit (items.edit_name)
  const cleanNameAr = patch.nameAr !== undefined ? String(patch.nameAr).trim() : undefined;
  const cleanNameEn = patch.nameEn !== undefined ? String(patch.nameEn).trim() : undefined;
  const nameArModified = cleanNameAr !== undefined && cleanNameAr !== existing.nameAr;
  const nameEnModified = cleanNameEn !== undefined && cleanNameEn !== existing.nameEn;

  if (nameArModified || nameEnModified) {
    if (!canPerformAction(ctx, "items.edit_name")) {
      throw new ItemPermissionError("ليس لديك صلاحية تعديل اسم المنتج (مخصص للأدمن أو بالصلاحية)");
    }
    if (cleanNameAr !== undefined) {
      if (!cleanNameAr) throw new ItemPermissionError("اسم الصنف لا يمكن أن يكون فارغاً", 400);
      updates.nameAr = cleanNameAr.slice(0, 235);
    }
    if (cleanNameEn !== undefined) {
      updates.nameEn = cleanNameEn.slice(0, 235);
    }
    syncName = true;
    changed = true;
  }

  // 2. Barcode / Code edit (items.edit_barcode)
  const cleanBarcode = patch.barcode !== undefined ? (patch.barcode ? String(patch.barcode).trim().slice(0, 75) : null) : undefined;
  const cleanCode = patch.code !== undefined ? (patch.code ? String(patch.code).trim().slice(0, 75) : null) : undefined;
  const barcodeModified = cleanBarcode !== undefined && cleanBarcode !== existing.barcode;
  const codeModified = cleanCode !== undefined && cleanCode !== existing.code;

  if (barcodeModified || codeModified) {
    if (!canPerformAction(ctx, "items.edit_barcode")) {
      throw new ItemPermissionError("ليس لديك صلاحية تعديل باركود أو كود المنتج");
    }
    if (barcodeModified) updates.barcode = cleanBarcode;
    if (codeModified) updates.code = cleanCode;
    syncBarcode = true;
    changed = true;
  }

  // 3. Price edit (items.edit_price)
  const newSellPrice =
    patch.defaultSellPrice !== undefined
      ? Math.max(0, Number(patch.defaultSellPrice))
      : Number(existing.defaultSellPrice);
  const newMinSell =
    patch.minSellPrice !== undefined
      ? Math.max(0, Number(patch.minSellPrice))
      : Number(existing.minSellPrice);
  const newDiscPct =
    patch.defaultDiscountPct !== undefined
      ? Math.max(0, Math.min(100, Number(patch.defaultDiscountPct)))
      : Number(existing.defaultDiscountPct);

  const sellChanged = patch.defaultSellPrice !== undefined && newSellPrice !== Number(existing.defaultSellPrice);
  const minChanged = patch.minSellPrice !== undefined && newMinSell !== Number(existing.minSellPrice);
  const discChanged = patch.defaultDiscountPct !== undefined && newDiscPct !== Number(existing.defaultDiscountPct);

  let tierPriceEdited = false;
  if (patch.tierPrices && typeof patch.tierPrices === "object") {
    const curTiers = await tx.select().from(itemPrices).where(eq(itemPrices.itemId, id));
    const curMap = new Map(curTiers.map((t) => [t.tierId, Number(t.price)]));
    for (const [tId, rawVal] of Object.entries(patch.tierPrices)) {
      const nextVal = Math.max(0, Number(rawVal || 0));
      if (nextVal !== (curMap.get(tId) ?? 0)) {
        tierPriceEdited = true;
        break;
      }
    }
  }

  if (sellChanged || minChanged || discChanged || tierPriceEdited) {
    if (!canPerformAction(ctx, "items.edit_price")) {
      throw new ItemPermissionError("ليس لديك صلاحية تعديل سعر المنتج");
    }
    if (sellChanged) updates.defaultSellPrice = String(newSellPrice);
    if (minChanged) updates.minSellPrice = String(newMinSell);
    if (discChanged) updates.defaultDiscountPct = String(newDiscPct);
    syncPrice = true;
    changed = true;
  }

  // 4. General metadata (items.edit)
  const metaTouched =
    (patch.categoryId !== undefined && (patch.categoryId || null) !== existing.categoryId) ||
    (patch.unitId !== undefined && (patch.unitId || null) !== existing.unitId) ||
    (patch.brand !== undefined && String(patch.brand || "") !== existing.brand) ||
    (patch.specsText !== undefined && String(patch.specsText || "") !== existing.specsText) ||
    (patch.reorderPoint !== undefined && Math.max(0, Number(patch.reorderPoint)) !== Number(existing.reorderPoint)) ||
    (patch.isActive !== undefined && Boolean(patch.isActive) !== existing.isActive);

  if (metaTouched) {
    if (!canPerformAction(ctx, "items.edit")) {
      throw new ItemPermissionError("ليس لديك صلاحية تعديل التصنيف أو بيانات الصنف العامة");
    }
    if (patch.categoryId !== undefined) updates.categoryId = patch.categoryId || null;
    if (patch.unitId !== undefined) updates.unitId = patch.unitId || null;
    if (patch.brand !== undefined) updates.brand = String(patch.brand || "").slice(0, 75);
    if (patch.specsText !== undefined) updates.specsText = String(patch.specsText || "");
    if (patch.reorderPoint !== undefined) updates.reorderPoint = String(Math.max(0, Number(patch.reorderPoint)));
    if (patch.isActive !== undefined) updates.isActive = Boolean(patch.isActive);
    changed = true;
  }

  // 5. Direct Current Quantity Edit (items.edit_quantity)
  if (patch.currentQty !== undefined) {
    if (!isWarehouseAllowed(ctx, warehouseId)) {
      throw new ItemPermissionError("المخزن المختار غير مسموح لهذا الحساب");
    }
    const targetQty = Math.max(0, Number(patch.currentQty));
    const wsRes = await tx.execute<{ id: string; quantity: string }>(
      sql`SELECT id, quantity FROM warehouse_stock WHERE warehouse_id = ${warehouseId} AND item_id = ${id} FOR UPDATE`
    );
    const curQty = Number(wsRes.rows[0]?.quantity ?? 0);

    if (Math.abs(targetQty - curQty) > 0.0001) {
      if (!canPerformAction(ctx, "items.edit_quantity")) {
        throw new ItemPermissionError("ليس لديك صلاحية تعديل كمية المنتج مباشرة");
      }

      const delta = round2(targetQty - curQty);
      const wsId = wsRes.rows[0]?.id;
      if (wsId) {
        await tx
          .update(warehouseStock)
          .set({ quantity: String(targetQty), updatedAt: new Date() })
          .where(eq(warehouseStock.id, wsId));
      } else {
        await tx.insert(warehouseStock).values({
          id: `ws-${warehouseId}-${id}`.slice(0, 115),
          warehouseId,
          itemId: id,
          quantity: String(targetQty),
          reservedQuantity: "0",
        });
      }

      const unitCost = Number(existing.weightedAvgCost || 0);
      const totalCost = round2(delta * unitCost);
      const adjId = `adj-edt-${crypto.randomUUID().slice(0, 12)}`;

      const [insAdj] = await tx
        .insert(stockAdjustments)
        .values({
          id: adjId,
          warehouseId,
          itemId: id,
          qtyDelta: String(delta),
          reasonType: "direct_edit",
          unitCostSnapshot: String(unitCost),
          totalCost: String(totalCost),
          notes: `${reasonLabel}: من ${curQty} إلى ${targetQty}`,
          createdBy: ctx.effectiveUser.id,
        })
        .returning({ adjustmentNumber: stockAdjustments.adjustmentNumber });

      await tx.insert(stockLedger).values({
        id: `led-edt-${crypto.randomUUID().slice(0, 12)}`,
        itemId: id,
        warehouseId,
        movementType: "adjustment",
        refType: "adjustment",
        refId: adjId,
        refNumber: String(insAdj?.adjustmentNumber || "EDIT"),
        qtyIn: delta > 0 ? String(delta) : "0",
        qtyOut: delta < 0 ? String(Math.abs(delta)) : "0",
        balanceAfter: String(targetQty),
        unitSellPrice: "0",
        totalSell: "0",
        unitCost: String(unitCost),
        totalCost: String(totalCost),
        profit: "0",
        notes: `${reasonLabel} (${curQty} -> ${targetQty})`,
        createdBy: ctx.effectiveUser.id,
      });

      if (delta > 0) {
        await tx.insert(stockBatches).values({
          id: `bat-edt-${crypto.randomUUID().slice(0, 12)}`,
          itemId: id,
          warehouseId,
          sourceType: "adjustment",
          sourceId: adjId,
          initialQty: String(delta),
          remainingQty: String(delta),
          soldQty: "0",
          unitCost: String(unitCost),
          totalCost: String(round2(delta * unitCost)),
          notes: reasonLabel,
        });
      } else {
        let remReduce = Math.abs(delta);
        const batches = await tx
          .select()
          .from(stockBatches)
          .where(and(eq(stockBatches.itemId, id), sql`${stockBatches.remainingQty}::numeric > 0`))
          .orderBy(stockBatches.receivedAt);

        for (const b of batches) {
          if (remReduce <= 0) break;
          const avail = Number(b.remainingQty);
          const take = Math.min(avail, remReduce);
          await tx
            .update(stockBatches)
            .set({ remainingQty: String(avail - take) })
            .where(eq(stockBatches.id, b.id));
          remReduce -= take;
        }
      }

      qtyChanged = true;
      changed = true;
    }
  }

  // Optional openingQty adjustment with Video 3 protection
  let openingDelta = 0;
  if (patch.openingQty !== undefined && Number(patch.openingQty) !== Number(existing.openingQty)) {
    if (!canPerformAction(ctx, "items.edit_quantity")) {
      throw new ItemPermissionError("ليس لديك صلاحية تعديل الكمية الافتتاحية");
    }
    const movCount = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(stockLedger)
      .where(and(eq(stockLedger.itemId, id), ne(stockLedger.movementType, "opening")));

    if ((movCount[0]?.count ?? 0) > 0 && !patch.forceOpeningEdit) {
      return { changed: false, syncPrice: false, syncName: false, syncBarcode: false, qtyChanged: false, requiresForce: true };
    }
    openingDelta = Number(patch.openingQty) - Number(existing.openingQty);
    updates.openingQty = String(Math.max(0, Number(patch.openingQty)));
    changed = true;
  }

  if (changed) {
    await tx.update(items).set(updates).where(eq(items.id, id));

    if (sellChanged) {
      await tx.insert(itemPriceHistory).values({
        id: `ph-${crypto.randomUUID().slice(0, 14)}`,
        itemId: id,
        fieldChanged: "sell_price",
        oldValue: existing.defaultSellPrice,
        newValue: String(newSellPrice),
        reason: reasonLabel,
        changedBy: ctx.effectiveUser.id,
      });

      await tx
        .insert(itemPrices)
        .values({
          id: `ip-${id}-tier-retail`.slice(0, 95),
          itemId: id,
          tierId: "tier-retail",
          price: String(newSellPrice),
        })
        .onConflictDoUpdate({
          target: [itemPrices.itemId, itemPrices.tierId],
          set: { price: String(newSellPrice) },
        });
    }

    if (patch.tierPrices && typeof patch.tierPrices === "object" && syncPrice) {
      for (const [tierId, price] of Object.entries(patch.tierPrices)) {
        const finalP = tierId === "tier-retail" && sellChanged ? newSellPrice : Math.max(0, Number(price || 0));
        await tx
          .insert(itemPrices)
          .values({
            id: `ip-${id}-${tierId}`.slice(0, 95),
            itemId: id,
            tierId,
            price: String(finalP),
          })
          .onConflictDoUpdate({
            target: [itemPrices.itemId, itemPrices.tierId],
            set: { price: String(finalP) },
          });
      }
    }

    if (openingDelta !== 0) {
      const wsRows = await tx
        .select()
        .from(warehouseStock)
        .where(and(eq(warehouseStock.warehouseId, warehouseId), eq(warehouseStock.itemId, id)))
        .limit(1);
      if (wsRows[0]) {
        const nextQty = Math.max(0, Number(wsRows[0].quantity) + openingDelta);
        await tx
          .update(warehouseStock)
          .set({ quantity: String(nextQty), updatedAt: new Date() })
          .where(eq(warehouseStock.id, wsRows[0].id));
        qtyChanged = true;
      }
    }

    await tx.insert(auditLogs).values({
      id: `aud-${crypto.randomUUID().slice(0, 16)}`,
      actorUserId: ctx.effectiveUser.id,
      actorName: ctx.effectiveUser.displayName,
      action: "edit_item",
      entityType: "item",
      entityId: id,
      afterJson: {
        syncPrice,
        syncName,
        syncBarcode,
        qtyChanged,
        reasonLabel,
      },
      ipAddress: ctx.clientIp,
    });
  }

  return { changed, syncPrice, syncName, syncBarcode, qtyChanged };
}
