import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  stocktakes,
  stocktakeItems,
  stockAdjustments,
  itemDamageComplaints,
  items,
  warehouseStock,
  stockLedger,
  itemPriceHistory,
  auditLogs,
} from "@/db/schema";
import { bumpCatalogEpoch, getAuthContext } from "@/lib/auth";
import {
  canAccessPage,
  canPerformAction,
  canViewCosts,
  forbiddenResponse,
  isWarehouseAllowed,
  unauthorizedResponse,
} from "@/lib/rbac";
import { enqueueItemsSync } from "@/lib/joe-store-sync";
import { round2 } from "@/lib/accounting";

export async function GET() {
  const ctx = await getAuthContext();
  if (!ctx) return unauthorizedResponse();
  if (!canAccessPage(ctx, "stocktake")) return forbiddenResponse();

  const showCosts = canViewCosts(ctx);

  const [stRows, stItemRows, adjRows, dmgRows, itemRows, transferRows] = await Promise.all([
    db.select().from(stocktakes).orderBy(desc(stocktakes.stocktakeDate)).limit(50),
    db.select().from(stocktakeItems),
    db.select().from(stockAdjustments).orderBy(desc(stockAdjustments.adjustmentDate)).limit(100),
    db.select().from(itemDamageComplaints).orderBy(desc(itemDamageComplaints.createdAt)).limit(100),
    db.select({ id: items.id, nameAr: items.nameAr, barcode: items.barcode }).from(items),
    db
      .select()
      .from(stockLedger)
      .where(eq(stockLedger.movementType, "transfer_out"))
      .orderBy(desc(stockLedger.movementDate))
      .limit(80),
  ]);

  const itemMap = new Map(itemRows.map((i) => [i.id, i]));
  const itemsBySt = new Map<string, Record<string, unknown>[]>();
  for (const si of stItemRows) {
    const arr = itemsBySt.get(si.stocktakeId) ?? [];
    arr.push({
      ...si,
      itemName: itemMap.get(si.itemId)?.nameAr || si.itemId,
      barcode: itemMap.get(si.itemId)?.barcode || "",
      systemQty: Number(si.systemQty),
      countedQty: Number(si.countedQty),
      qtyDiff: Number(si.qtyDiff),
      oldAvgCost: showCosts ? Number(si.oldAvgCost) : undefined,
      newAvgCost: showCosts ? Number(si.newAvgCost) : undefined,
      diffValue: showCosts ? Number(si.diffValue) : undefined,
    });
    itemsBySt.set(si.stocktakeId, arr);
  }

  return NextResponse.json({
    stocktakes: stRows.map((s) => ({ ...s, lines: itemsBySt.get(s.id) ?? [] })),
    adjustments: adjRows.map((a) => ({
      ...a,
      itemName: itemMap.get(a.itemId)?.nameAr || a.itemId,
      qtyDelta: Number(a.qtyDelta),
      unitCostSnapshot: showCosts ? Number(a.unitCostSnapshot) : undefined,
      totalCost: showCosts ? Number(a.totalCost) : undefined,
    })),
    damageComplaints: dmgRows.map((d) => ({
      ...d,
      itemName: itemMap.get(d.itemId)?.nameAr || d.itemId,
      quantity: Number(d.quantity),
      costLoss: showCosts ? Number(d.costLoss) : undefined,
    })),
    transfers: transferRows.map((t) => ({
      ...t,
      itemName: itemMap.get(t.itemId)?.nameAr || t.itemId,
      quantity: Number(t.qtyOut),
    })),
  });
}

export async function POST(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return unauthorizedResponse();

  const body = await req.json();
  const mode = String(body.mode || "stocktake"); // stocktake | adjustment | complaint
  const warehouseId = String(body.warehouseId || "wh-main");
  if (!isWarehouseAllowed(ctx, warehouseId)) return forbiddenResponse("المخزن غير مسموح");

  if (mode === "complaint") {
    const itemId = String(body.itemId || "");
    const itRows = await db.select().from(items).where(eq(items.id, itemId)).limit(1);
    if (!itRows[0]) return NextResponse.json({ error: "الصنف غير موجود" }, { status: 404 });
    const id = `cmp-${crypto.randomUUID().slice(0, 12)}`;
    await db.insert(itemDamageComplaints).values({
      id,
      itemId,
      barcode: itRows[0].barcode || "",
      entryType: "complaint",
      quantity: String(Math.max(1, Number(body.quantity || 1))),
      reason: String(body.reason || "شكوى عميل"),
      costLoss: "0",
      accountId: body.accountId ? String(body.accountId) : null,
      createdBy: ctx.effectiveUser.id,
    });
    return NextResponse.json({ ok: true, id });
  }

  if (!canPerformAction(ctx, "stocktake.approve")) return forbiddenResponse();

  if (mode === "transfer") {
    const fromWarehouseId = String(body.fromWarehouseId || warehouseId);
    const toWarehouseId = String(body.toWarehouseId || "");
    const tLines = Array.isArray(body.lines) ? body.lines : [];
    if (!toWarehouseId || toWarehouseId === fromWarehouseId) {
      return NextResponse.json({ error: "اختر مخزنين مختلفين للتحويل بينهما" }, { status: 400 });
    }
    if (!isWarehouseAllowed(ctx, fromWarehouseId) || !isWarehouseAllowed(ctx, toWarehouseId)) {
      return forbiddenResponse("أحد المخازن غير مسموح لك");
    }
    if (tLines.length === 0) {
      return NextResponse.json({ error: "أضف صنفاً واحداً على الأقل للتحويل" }, { status: 400 });
    }

    const trId = `wtr-${crypto.randomUUID().slice(0, 12)}`;
    const trRef = trId.slice(-6).toUpperCase();
    const trDate = new Date();
    const itemIds = tLines.map((l: { itemId: string }) => String(l.itemId));

    await db.transaction(async (tx) => {
      for (const l of tLines) {
        const itemId = String(l.itemId);
        const qty = Math.max(0.001, Number(l.quantity || 0));
        const itRows = await tx.select().from(items).where(eq(items.id, itemId)).limit(1);
        const it = itRows[0];
        if (!it) throw new Error("الصنف غير موجود");

        const srcRes = await tx.execute<{ id: string; quantity: string }>(
          sql`SELECT id, quantity FROM warehouse_stock WHERE warehouse_id = ${fromWarehouseId} AND item_id = ${itemId} FOR UPDATE`
        );
        const srcQty = Number(srcRes.rows[0]?.quantity ?? 0);
        if (srcQty < qty) throw new Error(`الكمية المتاحة من "${it.nameAr}" في المخزن المصدر (${srcQty}) أقل من التحويل`);
        const nextSrc = round2(srcQty - qty);
        if (srcRes.rows[0]) {
          await tx.update(warehouseStock).set({ quantity: String(nextSrc), updatedAt: new Date() }).where(eq(warehouseStock.id, srcRes.rows[0].id));
        }

        const dstRes = await tx.execute<{ id: string; quantity: string }>(
          sql`SELECT id, quantity FROM warehouse_stock WHERE warehouse_id = ${toWarehouseId} AND item_id = ${itemId} FOR UPDATE`
        );
        const dstQty = Number(dstRes.rows[0]?.quantity ?? 0);
        const nextDst = round2(dstQty + qty);
        if (dstRes.rows[0]) {
          await tx.update(warehouseStock).set({ quantity: String(nextDst), updatedAt: new Date() }).where(eq(warehouseStock.id, dstRes.rows[0].id));
        } else {
          await tx.insert(warehouseStock).values({
            id: `ws-${toWarehouseId}-${itemId}`.slice(0, 115),
            warehouseId: toWarehouseId,
            itemId,
            quantity: String(nextDst),
            reservedQuantity: "0",
          });
        }

        const unitCost = Number(it.weightedAvgCost || 0);
        const noteText = String(body.notes || `تحويل من ${fromWarehouseId} إلى ${toWarehouseId}`);
        await tx.insert(stockLedger).values([
          {
            id: `led-${crypto.randomUUID().slice(0, 14)}`,
            itemId,
            warehouseId: fromWarehouseId,
            movementType: "transfer_out",
            refType: "transfer",
            refId: trId,
            refNumber: trRef,
            qtyIn: "0",
            qtyOut: String(qty),
            balanceAfter: String(nextSrc),
            unitSellPrice: String(it.defaultSellPrice),
            totalSell: "0",
            unitCost: String(unitCost),
            totalCost: String(round2(qty * unitCost)),
            profit: "0",
            notes: noteText,
            movementDate: trDate,
            createdBy: ctx.effectiveUser.id,
          },
          {
            id: `led-${crypto.randomUUID().slice(0, 14)}`,
            itemId,
            warehouseId: toWarehouseId,
            movementType: "transfer_in",
            refType: "transfer",
            refId: trId,
            refNumber: trRef,
            qtyIn: String(qty),
            qtyOut: "0",
            balanceAfter: String(nextDst),
            unitSellPrice: String(it.defaultSellPrice),
            totalSell: "0",
            unitCost: String(unitCost),
            totalCost: String(round2(qty * unitCost)),
            profit: "0",
            notes: noteText,
            movementDate: trDate,
            createdBy: ctx.effectiveUser.id,
          },
        ]);
      }

      await tx.insert(auditLogs).values({
        id: `aud-${crypto.randomUUID().slice(0, 16)}`,
        actorUserId: ctx.effectiveUser.id,
        actorName: ctx.effectiveUser.displayName,
        action: "warehouse_transfer",
        entityType: "transfer",
        entityId: trId,
        afterJson: { fromWarehouseId, toWarehouseId, itemsCount: tLines.length },
        ipAddress: ctx.clientIp,
      });
    });

    await bumpCatalogEpoch();
    return NextResponse.json({ ok: true, id: trId });
  }

  if (mode === "adjustment") {
    const itemId = String(body.itemId || "");
    const qtyDelta = Number(body.qtyDelta || 0);
    const reasonType = String(body.reasonType || "damage");
    if (!itemId || qtyDelta === 0) {
      return NextResponse.json({ error: "اختر الصنف وأدخل الكمية (+ أو -)" }, { status: 400 });
    }

    const adjId = `adj-${crypto.randomUUID().slice(0, 12)}`;
    const adjDate = body.adjustmentDate ? new Date(body.adjustmentDate) : new Date();

    await db.transaction(async (tx) => {
      const itRows = await tx.select().from(items).where(eq(items.id, itemId)).limit(1);
      const it = itRows[0];
      if (!it) throw new Error("الصنف غير موجود");

      const wsRes = await tx.execute<{ id: string; quantity: string }>(
        sql`SELECT id, quantity FROM warehouse_stock WHERE warehouse_id = ${warehouseId} AND item_id = ${itemId} FOR UPDATE`
      );
      const curQty = Number(wsRes.rows[0]?.quantity ?? 0);
      const nextQty = Math.max(0, curQty + qtyDelta);

      if (wsRes.rows[0]) {
        await tx
          .update(warehouseStock)
          .set({ quantity: String(nextQty), updatedAt: new Date() })
          .where(eq(warehouseStock.id, wsRes.rows[0].id));
      } else {
        await tx.insert(warehouseStock).values({
          id: `ws-${warehouseId}-${itemId}`.slice(0, 115),
          warehouseId,
          itemId,
          quantity: String(nextQty),
          reservedQuantity: "0",
        });
      }

      const unitCost = Number(it.weightedAvgCost || 0);
      const totalCost = round2(qtyDelta * unitCost);

      const ins = await tx
        .insert(stockAdjustments)
        .values({
          id: adjId,
          warehouseId,
          itemId,
          qtyDelta: String(qtyDelta),
          reasonType,
          unitCostSnapshot: String(unitCost),
          totalCost: String(totalCost),
          notes: String(body.notes || ""),
          createdBy: ctx.effectiveUser.id,
          adjustmentDate: adjDate,
        })
        .returning({ adjustmentNumber: stockAdjustments.adjustmentNumber });

      await tx.insert(stockLedger).values({
        id: `led-${crypto.randomUUID().slice(0, 14)}`,
        itemId,
        warehouseId,
        movementType: "adjustment",
        refType: "adjustment",
        refId: adjId,
        refNumber: String(ins[0]?.adjustmentNumber || ""),
        qtyIn: qtyDelta > 0 ? String(qtyDelta) : "0",
        qtyOut: qtyDelta < 0 ? String(Math.abs(qtyDelta)) : "0",
        balanceAfter: String(nextQty),
        unitSellPrice: "0",
        totalSell: "0",
        unitCost: String(unitCost),
        totalCost: String(totalCost),
        profit: "0",
        notes: `تسوية مخزن (${reasonType}): ${body.notes || ""}`,
        movementDate: adjDate,
        createdBy: ctx.effectiveUser.id,
      });

      if (qtyDelta < 0 && reasonType === "damage") {
        await tx.insert(itemDamageComplaints).values({
          id: `dmg-${crypto.randomUUID().slice(0, 12)}`,
          itemId,
          barcode: it.barcode || "",
          entryType: "damage",
          quantity: String(Math.abs(qtyDelta)),
          reason: String(body.notes || "تلف بضاعة"),
          costLoss: String(Math.abs(totalCost)),
          adjustmentId: adjId,
          createdBy: ctx.effectiveUser.id,
        });
      }
    });

    await bumpCatalogEpoch();
    await enqueueItemsSync([itemId], "stock_adjustment");
    return NextResponse.json({ ok: true, id: adjId });
  }

  // Stocktake Mode (Video 16: Replace current balance, never add! Warn if inventoried today!)
  const lines = Array.isArray(body.lines) ? body.lines : [];
  if (lines.length === 0) return NextResponse.json({ error: "أضف صنفاً واحداً على الأقل للجرد" }, { status: 400 });

  const itemIds = lines.map((l: { itemId: string }) => String(l.itemId));
  if (!body.confirmSameDayRepeat) {
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    const todaySt = await db
      .select({ itemId: stocktakeItems.itemId })
      .from(stocktakeItems)
      .innerJoin(stocktakes, eq(stocktakeItems.stocktakeId, stocktakes.id))
      .where(and(inArray(stocktakeItems.itemId, itemIds), gte(stocktakes.stocktakeDate, startOfDay)))
      .limit(1);

    if (todaySt[0]) {
      return NextResponse.json(
        {
          error: "تم جرد أحد هذه الأصناف اليوم بالفعل! تذكّر أن الجرد يستبدل الرصيد ولا يجمعه. هل تريد المتابعة واستبدال الرصيد؟",
          requiresConfirm: true,
        },
        { status: 409 }
      );
    }
  }

  const stId = `st-${crypto.randomUUID().slice(0, 12)}`;
  const stDate = body.stocktakeDate ? new Date(body.stocktakeDate) : new Date();

  await db.transaction(async (tx) => {
    const insSt = await tx
      .insert(stocktakes)
      .values({
        id: stId,
        warehouseId,
        status: "approved",
        notes: String(body.notes || ""),
        createdBy: ctx.effectiveUser.id,
        stocktakeDate: stDate,
      })
      .returning({ stocktakeNumber: stocktakes.stocktakeNumber });

    const stNo = String(insSt[0]?.stocktakeNumber || "");

    for (const l of lines) {
      const itemId = String(l.itemId);
      const countedQty = Math.max(0, Number(l.countedQty ?? 0)); // Video 16 accepts 0!

      const itRows = await tx.select().from(items).where(eq(items.id, itemId)).limit(1);
      const it = itRows[0];
      if (!it) throw new Error(`الصنف غير موجود: ${itemId}`);

      const wsRes = await tx.execute<{ id: string; quantity: string }>(
        sql`SELECT id, quantity FROM warehouse_stock WHERE warehouse_id = ${warehouseId} AND item_id = ${itemId} FOR UPDATE`
      );
      const systemQty = Number(wsRes.rows[0]?.quantity ?? 0);
      const qtyDiff = countedQty - systemQty;

      const oldAvg = Number(it.weightedAvgCost || 0);
      const newAvg = l.newAvgCost !== undefined && canViewCosts(ctx) ? Math.max(0, Number(l.newAvgCost)) : oldAvg;
      const diffValue = round2(qtyDiff * newAvg);

      await tx.insert(stocktakeItems).values({
        id: `sti-${crypto.randomUUID().slice(0, 14)}`,
        stocktakeId: stId,
        itemId,
        systemQty: String(systemQty),
        countedQty: String(countedQty),
        qtyDiff: String(qtyDiff),
        oldAvgCost: String(oldAvg),
        newAvgCost: String(newAvg),
        diffValue: String(diffValue),
      });

      if (wsRes.rows[0]) {
        await tx
          .update(warehouseStock)
          .set({ quantity: String(countedQty), updatedAt: new Date() })
          .where(eq(warehouseStock.id, wsRes.rows[0].id));
      } else {
        await tx.insert(warehouseStock).values({
          id: `ws-${warehouseId}-${itemId}`.slice(0, 115),
          warehouseId,
          itemId,
          quantity: String(countedQty),
          reservedQuantity: "0",
        });
      }

      if (newAvg !== oldAvg) {
        await tx.update(items).set({ weightedAvgCost: String(newAvg), updatedAt: new Date() }).where(eq(items.id, itemId));
        await tx.insert(itemPriceHistory).values({
          id: `ph-${crypto.randomUUID().slice(0, 14)}`,
          itemId,
          fieldChanged: "avg_cost",
          oldValue: String(oldAvg),
          newValue: String(newAvg),
          reason: `تعديل متوسط من جرد #${stNo}`,
          changedBy: ctx.effectiveUser.id,
        });
      }

      await tx.insert(stockLedger).values({
        id: `led-${crypto.randomUUID().slice(0, 14)}`,
        itemId,
        warehouseId,
        movementType: "stocktake",
        refType: "stocktake",
        refId: stId,
        refNumber: stNo,
        qtyIn: qtyDiff > 0 ? String(qtyDiff) : "0",
        qtyOut: qtyDiff < 0 ? String(Math.abs(qtyDiff)) : "0",
        balanceAfter: String(countedQty),
        unitSellPrice: "0",
        totalSell: "0",
        unitCost: String(newAvg),
        totalCost: String(diffValue),
        profit: "0",
        notes: `جرد مخزن #${stNo} (الرصيد الدفتري ${systemQty} -> الفعلي ${countedQty})`,
        movementDate: stDate,
        createdBy: ctx.effectiveUser.id,
      });
    }

    await tx.insert(auditLogs).values({
      id: `aud-${crypto.randomUUID().slice(0, 16)}`,
      actorUserId: ctx.effectiveUser.id,
      actorName: ctx.effectiveUser.displayName,
      action: "approve_stocktake",
      entityType: "stocktake",
      entityId: stId,
      afterJson: { itemsCount: lines.length },
      ipAddress: ctx.clientIp,
    });
  });

  await bumpCatalogEpoch();
  await enqueueItemsSync(itemIds, "stocktake");
  return NextResponse.json({ ok: true, id: stId });
}

export async function DELETE(req: NextRequest) {
  // Deleting a stocktake restores previous quantities (Video 16)
  const ctx = await getAuthContext();
  if (!ctx) return unauthorizedResponse();
  if (!canPerformAction(ctx, "stocktake.approve")) return forbiddenResponse();

  const id = req.nextUrl.searchParams.get("id");
  if (!id) return NextResponse.json({ error: "معرف الجرد مطلوب" }, { status: 400 });

  const stRows = await db.select().from(stocktakes).where(eq(stocktakes.id, id)).limit(1);
  const st = stRows[0];
  if (!st) return NextResponse.json({ error: "فاتورة الجرد غير موجودة" }, { status: 404 });

  const stLines = await db.select().from(stocktakeItems).where(eq(stocktakeItems.stocktakeId, id));

  await db.transaction(async (tx) => {
    for (const l of stLines) {
      const ws = await tx
        .select()
        .from(warehouseStock)
        .where(and(eq(warehouseStock.warehouseId, st.warehouseId), eq(warehouseStock.itemId, l.itemId)))
        .limit(1);
      if (ws[0]) {
        const reverted = Math.max(0, Number(ws[0].quantity) - Number(l.qtyDiff));
        await tx.update(warehouseStock).set({ quantity: String(reverted) }).where(eq(warehouseStock.id, ws[0].id));
      }
    }
    await tx.delete(stockLedger).where(and(eq(stockLedger.refType, "stocktake"), eq(stockLedger.refId, id)));
    await tx.delete(stocktakes).where(eq(stocktakes.id, id));
  });

  await bumpCatalogEpoch();
  await enqueueItemsSync(stLines.map((l) => l.itemId), "stocktake_delete");
  return NextResponse.json({ ok: true });
}
