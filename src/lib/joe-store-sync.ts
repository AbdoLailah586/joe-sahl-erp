import crypto from "node:crypto";
import { Pool } from "pg";
import { attachDatabasePool } from "@vercel/functions";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  appSettings,
  items,
  warehouseStock,
  storeSyncOutbox,
  joeStoreSyncedOrders,
  stockLedger,
  stockAdjustments,
  categories,
  itemPrices,
  stockBatches,
  invoices,
  invoiceItems,
  itemPriceHistory,
} from "@/db/schema";
import { round2 } from "@/lib/accounting";

declare global {
  var __joeStorePool: Pool | undefined;
}

export function getJoeStorePool(): Pool | null {
  let url = process.env.JOE_STORE_DATABASE_URL?.trim();
  if (!url) return null;
  if (url.includes("sslmode=require") && !url.includes("uselibpqcompat=")) {
    url = url.replace("sslmode=require", "sslmode=verify-full");
  }
  if (!globalThis.__joeStorePool) {
    globalThis.__joeStorePool = new Pool({
      connectionString: url,
      max: 5,
      idleTimeoutMillis: 15_000,
      connectionTimeoutMillis: 8_000,
    });
    globalThis.__joeStorePool.on("error", (e) => {
      console.error("Joe Store PG pool error:", e.message);
    });
    try {
      attachDatabasePool(globalThis.__joeStorePool);
    } catch {
      // No-op outside Vercel Fluid Compute
    }
  }
  return globalThis.__joeStorePool;
}

export interface SyncPushOptions {
  syncPrice?: boolean;
  syncName?: boolean;
  syncBarcode?: boolean;
  skipPrePull?: boolean;
}

export async function enqueueItemsSync(
  itemIds: string[],
  triggerSource: string,
  opts: SyncPushOptions = {}
): Promise<{ queued: number; synced: number; failed: number }> {
  const uniqueIds = Array.from(new Set(itemIds.filter(Boolean)));
  if (uniqueIds.length === 0) return { queued: 0, synced: 0, failed: 0 };

  const settingsRows = await db.select().from(appSettings).where(eq(appSettings.id, "main")).limit(1);
  const cfg = settingsRows[0];
  if (cfg && !cfg.joeStoreSyncEnabled) {
    return { queued: 0, synced: 0, failed: 0 };
  }

  // Pull any missed Joe Store online orders before computing & pushing ERP stock so an online sale isn't overwritten
  if (!opts.skipPrePull && getJoeStorePool()) {
    try {
      await pullOrdersFromJoeStore({ recentOnly: true });
    } catch (e) {
      console.error("Pre-push order pull warning:", e instanceof Error ? e.message : String(e));
    }
  }

  const hideWhenZero = cfg?.joeStoreHideWhenZero ?? true;
  const safetyBuffer = Math.max(0, cfg?.joeStoreSafetyBuffer ?? 0);
  const syncPrices = opts.syncPrice || (cfg?.joeStoreSyncPrices ?? false);

  const itemRows = await db
    .select({
      id: items.id,
      joeStoreProductId: items.joeStoreProductId,
      barcode: items.barcode,
      code: items.code,
      nameAr: items.nameAr,
      nameEn: items.nameEn,
      defaultSellPrice: items.defaultSellPrice,
      isActive: items.isActive,
    })
    .from(items)
    .where(inArray(items.id, uniqueIds));

  const linked = itemRows.filter((r) => Boolean(r.joeStoreProductId));
  if (linked.length === 0) return { queued: 0, synced: 0, failed: 0 };

  const stockRows = await db
    .select({
      itemId: warehouseStock.itemId,
      totalQty: sql<number>`COALESCE(SUM(GREATEST(0, ${warehouseStock.quantity}::numeric - ${warehouseStock.reservedQuantity}::numeric)), 0)::float8`,
    })
    .from(warehouseStock)
    .where(inArray(warehouseStock.itemId, linked.map((r) => r.id)))
    .groupBy(warehouseStock.itemId);

  const stockMap = new Map(stockRows.map((s) => [s.itemId, Math.max(0, Math.floor(s.totalQty))]));

  const outboxRows = linked.map((r) => {
    const rawAvailable = stockMap.get(r.id) ?? 0;
    const onlineQty = Math.max(0, rawAvailable - safetyBuffer);
    const isActive = !r.isActive ? false : hideWhenZero ? onlineQty > 0 : true;
    return {
      id: `sync-${crypto.randomUUID().slice(0, 18)}`,
      itemId: r.id,
      joeStoreProductId: r.joeStoreProductId!,
      barcode: r.barcode || "",
      newStock: onlineQty,
      newIsActive: isActive,
      newPrice: syncPrices ? r.defaultSellPrice : null,
      newNameAr: opts.syncName ? r.nameAr : null,
      newNameEn: opts.syncName ? r.nameEn : null,
      newBarcode: opts.syncBarcode ? (r.barcode ?? "") : null,
      newCode: opts.syncBarcode ? (r.code ?? "") : null,
      triggerSource,
      status: "pending",
      attempts: 0,
      lastError: "",
    };
  });

  await db.insert(storeSyncOutbox).values(outboxRows);
  const result = await flushStoreSyncOutbox(outboxRows.map((o) => o.id));
  return { queued: outboxRows.length, ...result };
}

export async function flushStoreSyncOutbox(onlyIds?: string[]): Promise<{ synced: number; failed: number }> {
  const joePool = getJoeStorePool();
  if (!joePool) {
    return { synced: 0, failed: 0 };
  }

  const pending = onlyIds?.length
    ? await db.select().from(storeSyncOutbox).where(inArray(storeSyncOutbox.id, onlyIds))
    : await db
        .select()
        .from(storeSyncOutbox)
        .where(inArray(storeSyncOutbox.status, ["pending", "failed"]))
        .orderBy(storeSyncOutbox.createdAt)
        .limit(120);

  let synced = 0;
  let failed = 0;

  for (const job of pending) {
    try {
      const setClauses: string[] = [
        `stock_quantity = $1`,
        `is_active = $2`,
        `updated_at = NOW()`,
      ];
      const params: unknown[] = [job.newStock, job.newIsActive];
      let pIdx = 3;

      // Keep specs.__product_data.recorded_stock aligned
      let specsExpr = `jsonb_set(COALESCE(specs, '{}'::jsonb), '{__product_data,recorded_stock}', to_jsonb($1::int), true)`;

      if (job.newPrice != null) {
        setClauses.push(`price = $${pIdx}`);
        params.push(Number(job.newPrice));
        pIdx++;
      }

      if (job.newNameAr != null && job.newNameAr.trim()) {
        setClauses.push(`name_ar = $${pIdx}`);
        params.push(job.newNameAr.slice(0, 255));
        pIdx++;
      }

      if (job.newNameEn != null) {
        setClauses.push(`name_en = $${pIdx}`);
        params.push(job.newNameEn.slice(0, 255));
        pIdx++;
      }

      if (job.newBarcode !== null && job.newBarcode !== undefined) {
        const cleanBc = String(job.newBarcode).trim().slice(0, 80);
        specsExpr = `jsonb_set(jsonb_set(${specsExpr}, '{الباركود الدولي}', to_jsonb($${pIdx}::text), true), '{__product_data,sku}', to_jsonb($${pIdx}::text), true)`;
        params.push(cleanBc);
        pIdx++;
      }

      if (job.newCode !== null && job.newCode !== undefined) {
        const cleanCode = String(job.newCode).trim().slice(0, 80);
        specsExpr = `jsonb_set(${specsExpr}, '{__product_data,source_item_code}', to_jsonb($${pIdx}::text), true)`;
        params.push(cleanCode);
        pIdx++;
      }

      setClauses.push(`specs = ${specsExpr}`);
      params.push(job.joeStoreProductId);

      await joePool.query(
        `UPDATE products SET ${setClauses.join(", ")} WHERE id = $${pIdx}`,
        params
      );

      await db
        .update(storeSyncOutbox)
        .set({
          status: "synced",
          attempts: job.attempts + 1,
          lastError: "",
          syncedAt: new Date(),
        })
        .where(eq(storeSyncOutbox.id, job.id));
      synced++;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      await db
        .update(storeSyncOutbox)
        .set({
          status: "failed",
          attempts: job.attempts + 1,
          lastError: msg.slice(0, 400),
        })
        .where(eq(storeSyncOutbox.id, job.id));
      failed++;
    }
  }

  return { synced, failed };
}

export interface IncomingJoeStoreOrderEvent {
  eventType: "order_created" | "order_cancelled";
  orderId: string;
  orderNumber: string;
  orderDate?: Date;
  customerName?: string;
  customerPhone?: string;
  sourceTag?: string;
  items: Array<{ productId: string; quantity: number; price: number }>;
}

/**
 * Shared atomic, idempotent handler for Joe Store orders (both instant Webhook and Pull-Orders fallback).
 * Updates warehouse_stock, FIFO stockBatches, creates an official sale / sale_return invoice + stock_ledger,
 * and NEVER re-enqueues back to Joe Store (prevents ping-pong loops).
 */
export async function applyJoeStoreOrderEvent(
  event: IncomingJoeStoreOrderEvent
): Promise<{ applied: boolean; reason?: string; invoiceId?: string }> {
  const { eventType, orderId, orderNumber, lines } = {
    eventType: event.eventType,
    orderId: event.orderId,
    orderNumber: event.orderNumber,
    lines: event.items,
  };
  if (!orderId || lines.length === 0) {
    return { applied: false, reason: "empty_order" };
  }

  const invDate = event.orderDate || new Date();
  const isCancel = eventType === "order_cancelled";
  const targetInvType = isCancel ? "sale_return" : "sale";

  return db.transaction(async (tx) => {
    const existingRes = await tx.execute<{ joe_order_id: string; order_status: string; synced_invoice_id: string | null }>(
      sql`SELECT joe_order_id, order_status, synced_invoice_id FROM joe_store_synced_orders WHERE joe_order_id = ${orderId} FOR UPDATE`
    );
    const existing = existingRes.rows[0];

    if (!isCancel && existing) {
      return { applied: false, reason: "already_synced" };
    }
    if (isCancel && existing?.order_status === "cancelled") {
      return { applied: false, reason: "already_cancelled" };
    }
    if (isCancel && !existing) {
      // Order was never subtracted from ERP in the first place (e.g. cancelled immediately on failed checkout).
      // Record as cancelled so future pulls never process it negatively.
      await tx.insert(joeStoreSyncedOrders).values({
        joeOrderId: orderId,
        orderNumber,
        orderStatus: "cancelled",
        syncedInvoiceId: null,
      });
      return { applied: false, reason: "cancelled_before_sync" };
    }

    const matchedLines: Array<{
      item: typeof items.$inferSelect;
      qty: number;
      price: number;
      lineFinal: number;
      avgCost: number;
      lineTotalCost: number;
      lineProfit: number;
      newQty: number;
    }> = [];

    for (const line of lines) {
      const prodId = String(line.productId || "");
      const qty = Math.max(0, Number(line.quantity || 0));
      const price = Math.max(0, Number(line.price || 0));
      if (!prodId || qty <= 0) continue;

      const itRows = await tx.select().from(items).where(eq(items.joeStoreProductId, prodId)).limit(1);
      const it = itRows[0];
      if (!it) continue;

      const wsRes = await tx.execute<{ id: string; quantity: string }>(
        sql`SELECT id, quantity FROM warehouse_stock WHERE warehouse_id = 'wh-main' AND item_id = ${it.id} FOR UPDATE`
      );
      const curQty = Number(wsRes.rows[0]?.quantity ?? 0);
      const nextQty = isCancel ? curQty + qty : Math.max(0, curQty - qty);

      if (wsRes.rows[0]) {
        await tx
          .update(warehouseStock)
          .set({ quantity: String(nextQty), updatedAt: new Date() })
          .where(eq(warehouseStock.id, wsRes.rows[0].id));
      } else {
        await tx.insert(warehouseStock).values({
          id: `ws-wh-main-${it.id}`.slice(0, 115),
          warehouseId: "wh-main",
          itemId: it.id,
          quantity: String(nextQty),
          reservedQuantity: "0",
        });
      }

      const avgCost = Number(it.weightedAvgCost || 0);
      const lineFinal = round2(qty * price);
      const lineTotalCost = round2(qty * avgCost);
      const lineProfit = isCancel ? -round2(lineFinal - lineTotalCost) : round2(lineFinal - lineTotalCost);

      // Update FIFO stock_batches so break-even / aging reports stay accurate
      if (!isCancel) {
        let rem = qty;
        const openBatches = await tx
          .select()
          .from(stockBatches)
          .where(and(eq(stockBatches.itemId, it.id), sql`${stockBatches.remainingQty}::numeric > 0`))
          .orderBy(stockBatches.receivedAt);

        for (const b of openBatches) {
          if (rem <= 0) break;
          const avail = Number(b.remainingQty);
          const take = Math.min(avail, rem);
          const revShare = qty > 0 ? round2((lineFinal * take) / qty) : 0;
          const nextRev = round2(Number(b.revenueCollected) + revShare);
          const reachedNow = !b.breakEvenReachedAt && nextRev >= Number(b.totalCost) ? invDate : b.breakEvenReachedAt;

          await tx
            .update(stockBatches)
            .set({
              remainingQty: String(avail - take),
              soldQty: String(Number(b.soldQty) + take),
              revenueCollected: String(nextRev),
              breakEvenReachedAt: reachedNow,
            })
            .where(eq(stockBatches.id, b.id));
          rem -= take;
        }
      } else {
        let remReturn = qty;
        const usedBatches = await tx
          .select()
          .from(stockBatches)
          .where(and(eq(stockBatches.itemId, it.id), sql`${stockBatches.soldQty}::numeric > 0`))
          .orderBy(stockBatches.receivedAt);

        for (const b of usedBatches) {
          if (remReturn <= 0) break;
          const sold = Number(b.soldQty);
          const restore = Math.min(sold, remReturn);
          const revSub = qty > 0 ? round2((lineFinal * restore) / qty) : 0;
          await tx
            .update(stockBatches)
            .set({
              remainingQty: String(Number(b.remainingQty) + restore),
              soldQty: String(Math.max(0, sold - restore)),
              revenueCollected: String(Math.max(0, round2(Number(b.revenueCollected) - revSub))),
            })
            .where(eq(stockBatches.id, b.id));
          remReturn -= restore;
        }
      }

      matchedLines.push({
        item: it,
        qty,
        price,
        lineFinal,
        avgCost,
        lineTotalCost,
        lineProfit,
        newQty: nextQty,
      });
    }

    const totalSell = round2(matchedLines.reduce((s, l) => s + l.lineFinal, 0));
    const totalCost = round2(matchedLines.reduce((s, l) => s + l.lineTotalCost, 0));
    const grossProfit = isCancel ? -round2(totalSell - totalCost) : round2(totalSell - totalCost);

    const maxRes = await tx
      .select({ maxNo: sql<number>`COALESCE(MAX(${invoices.invoiceNumber}), 0)::int` })
      .from(invoices)
      .where(eq(invoices.invoiceType, targetInvType));
    const invoiceNumber = (maxRes[0]?.maxNo ?? 0) + 1;
    const invoiceId = `inv-joe-${crypto.randomUUID().slice(0, 12)}`;

    if (matchedLines.length > 0) {
      await tx.insert(invoices).values({
        id: invoiceId,
        invoiceType: targetInvType,
        invoiceNumber,
        referenceNo: orderNumber,
        originalInvoiceId: isCancel ? existing?.synced_invoice_id || null : null,
        warehouseId: "wh-main",
        treasuryId: null, // Online storefront orders do not hit branch physical cash drawer directly
        accountId: null,
        salesRepId: null,
        cashierUserId: "usr-admin",
        shiftId: null,
        priceTierId: "tier-retail",
        paymentMode: "cash",
        paidAmount: String(totalSell),
        subtotal: String(totalSell),
        discountType: "fixed",
        discountValue: "0",
        discountAmount: "0",
        roundingDiscount: "0",
        extraChargeName: "",
        extraChargeType: "fixed",
        extraChargeValue: "0",
        extraChargeAmount: "0",
        taxAmount: "0",
        total: String(totalSell),
        totalCost: String(totalCost),
        grossProfit: String(grossProfit),
        isReserved: false,
        notes: isCancel
          ? `إلغاء أونلاين Joe Store #${orderNumber}`
          : `طلب أونلاين Joe Store #${orderNumber}${event.customerName ? ` (${event.customerName})` : ""}`,
        invoiceDate: invDate,
      });

      for (let idx = 0; idx < matchedLines.length; idx++) {
        const l = matchedLines[idx];
        await tx.insert(invoiceItems).values({
          id: `il-joe-${crypto.randomUUID().slice(0, 12)}`,
          invoiceId,
          itemId: l.item.id,
          lineOrder: idx + 1,
          quantity: String(l.qty),
          unitPrice: String(l.price),
          itemDiscountType: "fixed",
          itemDiscountValue: "0",
          itemDiscountAmount: "0",
          allocatedInvoiceDiscount: "0",
          allocatedInvoiceExtra: "0",
          lineSubtotal: String(l.lineFinal),
          lineFinal: String(l.lineFinal),
          unitCostSnapshot: String(l.avgCost),
          lineTotalCost: String(l.lineTotalCost),
          lineProfit: String(l.lineProfit),
        });

        await tx.insert(stockLedger).values({
          id: `led-joe-${crypto.randomUUID().slice(0, 14)}`,
          itemId: l.item.id,
          warehouseId: "wh-main",
          movementType: isCancel ? "online_return" : "online_sale",
          refType: event.sourceTag || "joe_order",
          refId: orderId,
          refNumber: orderNumber,
          qtyIn: isCancel ? String(l.qty) : "0",
          qtyOut: isCancel ? "0" : String(l.qty),
          balanceAfter: String(l.newQty),
          unitSellPrice: String(l.price),
          totalSell: String(l.lineFinal),
          unitCost: String(l.avgCost),
          totalCost: String(isCancel ? l.lineTotalCost : -l.lineTotalCost),
          profit: String(l.lineProfit),
          notes: isCancel ? `إلغاء أونلاين Joe Store #${orderNumber}` : `طلب أونلاين Joe Store #${orderNumber}`,
          movementDate: invDate,
        });
      }
    }

    await tx
      .insert(joeStoreSyncedOrders)
      .values({
        joeOrderId: orderId,
        orderNumber,
        orderStatus: isCancel ? "cancelled" : "confirmed",
        syncedInvoiceId: matchedLines.length > 0 ? invoiceId : existing?.synced_invoice_id || null,
      })
      .onConflictDoUpdate({
        target: joeStoreSyncedOrders.joeOrderId,
        set: {
          orderStatus: isCancel ? "cancelled" : "confirmed",
          syncedAt: new Date(),
        },
      });

    return { applied: true, invoiceId: matchedLines.length > 0 ? invoiceId : undefined };
  });
}

export interface IncomingJoeStoreProductSync {
  id: string;
  nameAr?: string;
  nameEn?: string;
  category?: string;
  brand?: string;
  price?: number;
  costPrice?: number;
  stockQuantity?: number;
  isActive?: boolean;
  barcode?: string;
  code?: string;
  imageUrl?: string;
}

/**
 * Syncs product metadata/price/stock coming FROM Joe Store Admin into Sahl ERP
 * WITHOUT re-enqueuing back to Store Outbox (zero ping-pong loops).
 */
export async function applyJoeStoreProductsSync(
  productsList: IncomingJoeStoreProductSync[]
): Promise<{ imported: number; updated: number }> {
  const cleanList = productsList.filter((p) => String(p.id || "").trim());
  if (cleanList.length === 0) return { imported: 0, updated: 0 };

  const now = new Date();
  const joeIds = Array.from(new Set(cleanList.map((p) => String(p.id).trim())));

  // Preload existing items and wh-main stocks in 2 parallel round-trips
  const [existingRows, existingStockRows] = await Promise.all([
    db.select().from(items).where(inArray(items.joeStoreProductId, joeIds)),
    db.select().from(warehouseStock).where(eq(warehouseStock.warehouseId, "wh-main")),
  ]);

  const existingByJoeId = new Map(existingRows.map((r) => [r.joeStoreProductId!, r]));
  const stockByItemId = new Map(existingStockRows.map((s) => [s.itemId, s]));

  // Pre-insert missing categories in one batch
  const catPayloads: Array<{ id: string; nameAr: string; codePrefix: string; isActive: boolean }> = [];
  const seenCats = new Set<string>();
  for (const p of cleanList) {
    if (!p.category) continue;
    const catKey = String(p.category);
    const catId = `cat-${catKey.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 50)}`;
    if (!seenCats.has(catId)) {
      seenCats.add(catId);
      catPayloads.push({ id: catId, nameAr: catKey, codePrefix: catKey.slice(0, 4).toUpperCase(), isActive: true });
    }
  }
  if (catPayloads.length > 0) {
    await db.insert(categories).values(catPayloads).onConflictDoNothing();
  }

  const newItemsRows: Array<typeof items.$inferInsert> = [];
  const newPriceRows: Array<typeof itemPrices.$inferInsert> = [];
  const newStockRows: Array<typeof warehouseStock.$inferInsert> = [];
  const newBatchRows: Array<typeof stockBatches.$inferInsert> = [];
  const newLedgerRows: Array<typeof stockLedger.$inferInsert> = [];

  const itemUpdatePayloads: Array<{
    id: string;
    name_ar: string;
    name_en: string;
    default_sell_price: number;
    is_active: boolean;
    barcode: string | null;
    code: string | null;
  }> = [];
  const priceUpserts: Array<typeof itemPrices.$inferInsert> = [];
  const priceHistRows: Array<typeof itemPriceHistory.$inferInsert> = [];
  const stockUpdates: Array<{ wsId: string | null; itemId: string; targetQty: number }> = [];
  const adjRows: Array<typeof stockAdjustments.$inferInsert> = [];
  const adjLedgerRows: Array<typeof stockLedger.$inferInsert> = [];

  let imported = 0;
  let updated = 0;

  for (const p of cleanList) {
    const pId = String(p.id).trim();
    const existing = existingByJoeId.get(pId);

    if (existing) {
      const nextSell = p.price != null ? Math.max(0, Number(p.price)) : Number(existing.defaultSellPrice);
      const nextNameAr = p.nameAr ? String(p.nameAr).slice(0, 235) : existing.nameAr;
      const nextNameEn = p.nameEn !== undefined ? String(p.nameEn).slice(0, 235) : existing.nameEn;
      const nextActive = p.isActive !== undefined ? Boolean(p.isActive) : existing.isActive;
      const nextBarcode = p.barcode !== undefined ? (String(p.barcode).trim().slice(0, 75) || null) : existing.barcode;
      const nextCode = p.code !== undefined ? (String(p.code).trim().slice(0, 75) || null) : existing.code;

      const metaChanged =
        nextNameAr !== existing.nameAr ||
        nextNameEn !== existing.nameEn ||
        nextSell !== Number(existing.defaultSellPrice) ||
        nextActive !== existing.isActive ||
        nextBarcode !== existing.barcode ||
        nextCode !== existing.code;

      if (metaChanged) {
        itemUpdatePayloads.push({
          id: existing.id,
          name_ar: nextNameAr,
          name_en: nextNameEn,
          default_sell_price: nextSell,
          is_active: nextActive,
          barcode: nextBarcode,
          code: nextCode,
        });

        if (nextSell !== Number(existing.defaultSellPrice)) {
          priceUpserts.push({
            id: `ip-${existing.id}-tier-retail`.slice(0, 95),
            itemId: existing.id,
            tierId: "tier-retail",
            price: String(nextSell),
          });
          priceHistRows.push({
            id: `ph-joe-${crypto.randomUUID().slice(0, 12)}`,
            itemId: existing.id,
            fieldChanged: "sell_price",
            oldValue: existing.defaultSellPrice,
            newValue: String(nextSell),
            reason: "مزامنة سعر من لوحة Joe Store",
          });
        }
      }

      let qtyChanged = false;
      if (p.stockQuantity != null) {
        const targetQty = Math.max(0, Math.floor(Number(p.stockQuantity)));
        const curWs = stockByItemId.get(existing.id);
        const curQty = Number(curWs?.quantity ?? 0);
        if (!curWs || curQty !== targetQty) {
          qtyChanged = true;
          stockUpdates.push({ wsId: curWs?.id || null, itemId: existing.id, targetQty });
          const delta = targetQty - curQty;
          if (delta !== 0) {
            const unitCost = Number(existing.weightedAvgCost || 0);
            const totalCost = round2(delta * unitCost);
            const adjId = `adj-joe-${crypto.randomUUID().slice(0, 12)}`;
            adjRows.push({
              id: adjId,
              warehouseId: "wh-main",
              itemId: existing.id,
              qtyDelta: String(delta),
              reasonType: "joe_store_sync",
              unitCostSnapshot: String(unitCost),
              totalCost: String(totalCost),
              notes: `مزامنة كمية من Joe Store (${curQty} -> ${targetQty})`,
            });
            adjLedgerRows.push({
              id: `led-jsy-${crypto.randomUUID().slice(0, 12)}`,
              itemId: existing.id,
              warehouseId: "wh-main",
              movementType: "adjustment",
              refType: "joe_store_sync",
              refId: adjId,
              refNumber: "SYNC",
              qtyIn: delta > 0 ? String(delta) : "0",
              qtyOut: delta < 0 ? String(Math.abs(delta)) : "0",
              balanceAfter: String(targetQty),
              unitSellPrice: "0",
              totalSell: "0",
              unitCost: String(unitCost),
              totalCost: String(totalCost),
              profit: "0",
              notes: "تحديث مخزون من Joe Store",
            });
          }
        }
      }

      if (metaChanged || qtyChanged) updated++;
    } else {
      const catKey = String(p.category || "accessories");
      const catId = `cat-${catKey.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 50)}`;
      const sellPrice = Math.max(0, Number(p.price || 0));
      const costPrice = p.costPrice != null ? Math.max(0, Number(p.costPrice)) : Math.round(sellPrice * 0.72 * 100) / 100;
      const qty = Math.max(0, Math.floor(Number(p.stockQuantity ?? 0)));
      const itemId = `itm-${pId.slice(0, 70)}`;

      newItemsRows.push({
        id: itemId,
        code: p.code ? String(p.code).slice(0, 75) : null,
        barcode: p.barcode ? String(p.barcode).slice(0, 75) : pId.slice(0, 24),
        nameAr: String(p.nameAr || p.nameEn || pId).slice(0, 235),
        nameEn: String(p.nameEn || "").slice(0, 235),
        categoryId: catId,
        unitId: "unit-piece",
        brand: String(p.brand || "").slice(0, 75),
        imageUrl: p.imageUrl || "",
        joeStoreProductId: pId,
        openingQty: String(qty),
        openingCost: String(costPrice),
        openingDate: now,
        weightedAvgCost: String(costPrice),
        lastPurchasePrice: String(costPrice),
        lastPurchaseNetPrice: String(costPrice),
        defaultSellPrice: String(sellPrice),
        minSellPrice: String(Math.round(sellPrice * 0.85 * 100) / 100),
        isActive: p.isActive !== false,
      });

      newPriceRows.push({
        id: `ip-${itemId}-tier-retail`.slice(0, 95),
        itemId,
        tierId: "tier-retail",
        price: String(sellPrice),
      });

      newStockRows.push({
        id: `ws-wh-main-${itemId}`.slice(0, 115),
        warehouseId: "wh-main",
        itemId,
        quantity: String(qty),
        reservedQuantity: "0",
      });

      if (qty > 0) {
        const totalCost = round2(qty * costPrice);
        newBatchRows.push({
          id: `bat-imp-${itemId}`.slice(0, 75),
          itemId,
          warehouseId: "wh-main",
          sourceType: "opening",
          sourceId: "joe-store-import",
          receivedAt: now,
          initialQty: String(qty),
          remainingQty: String(qty),
          unitCost: String(costPrice),
          totalCost: String(totalCost),
          notes: "استيراد تلقائي من Joe Store",
        });
        newLedgerRows.push({
          id: `led-imp-${itemId}`.slice(0, 75),
          itemId,
          warehouseId: "wh-main",
          movementType: "opening",
          refType: "opening",
          refId: "joe-store-import",
          refNumber: "OPEN-SYNC",
          qtyIn: String(qty),
          qtyOut: "0",
          balanceAfter: String(qty),
          unitSellPrice: "0",
          totalSell: "0",
          unitCost: String(costPrice),
          totalCost: String(totalCost),
          profit: "0",
          notes: "استيراد من Joe Store",
          movementDate: now,
        });
      }
      imported++;
    }
  }

  // Execute batched DB writes cleanly in minimal round-trips inside 1 transaction
  await db.transaction(async (tx) => {
    if (itemUpdatePayloads.length > 0) {
      await tx.execute(
        sql`UPDATE items AS i SET
          name_ar = r.name_ar,
          name_en = r.name_en,
          default_sell_price = r.default_sell_price,
          is_active = r.is_active,
          barcode = r.barcode,
          code = r.code,
          updated_at = NOW()
        FROM jsonb_to_recordset(${JSON.stringify(itemUpdatePayloads)}::jsonb) AS r(
          id varchar(80),
          name_ar varchar(240),
          name_en varchar(240),
          default_sell_price numeric(14,2),
          is_active boolean,
          barcode varchar(80),
          code varchar(80)
        )
        WHERE i.id = r.id`
      );
    }

    for (const pr of priceUpserts) {
      await tx
        .insert(itemPrices)
        .values(pr)
        .onConflictDoUpdate({ target: [itemPrices.itemId, itemPrices.tierId], set: { price: pr.price } });
    }
    if (priceHistRows.length > 0) await tx.insert(itemPriceHistory).values(priceHistRows);

    const existingWsUpdates = stockUpdates.filter((s) => s.wsId);
    if (existingWsUpdates.length > 0) {
      await tx.execute(
        sql`UPDATE warehouse_stock AS ws SET quantity = r.qty, updated_at = NOW()
            FROM jsonb_to_recordset(${JSON.stringify(
              existingWsUpdates.map((s) => ({ id: s.wsId, qty: s.targetQty }))
            )}::jsonb) AS r(id varchar(120), qty numeric(14,3))
            WHERE ws.id = r.id`
      );
    }
    const missingWsInserts = stockUpdates.filter((s) => !s.wsId);
    if (missingWsInserts.length > 0) {
      await tx
        .insert(warehouseStock)
        .values(
          missingWsInserts.map((s) => ({
            id: `ws-wh-main-${s.itemId}`.slice(0, 115),
            warehouseId: "wh-main",
            itemId: s.itemId,
            quantity: String(s.targetQty),
            reservedQuantity: "0",
          }))
        )
        .onConflictDoNothing();
    }

    if (adjRows.length > 0) await tx.insert(stockAdjustments).values(adjRows);
    if (adjLedgerRows.length > 0) await tx.insert(stockLedger).values(adjLedgerRows);

    if (newItemsRows.length > 0) await tx.insert(items).values(newItemsRows).onConflictDoNothing();
    if (newPriceRows.length > 0) await tx.insert(itemPrices).values(newPriceRows).onConflictDoNothing();
    if (newStockRows.length > 0) await tx.insert(warehouseStock).values(newStockRows).onConflictDoNothing();
    if (newBatchRows.length > 0) await tx.insert(stockBatches).values(newBatchRows).onConflictDoNothing();
    if (newLedgerRows.length > 0) await tx.insert(stockLedger).values(newLedgerRows).onConflictDoNothing();
  });

  return { imported, updated };
}

export async function importProductsFromJoeStoreLive(): Promise<{
  connected: boolean;
  imported: number;
  updated: number;
  message: string;
}> {
  const joePool = getJoeStorePool();
  if (!joePool) {
    return {
      connected: false,
      imported: 0,
      updated: 0,
      message: "متغير JOE_STORE_DATABASE_URL غير مضاف في البيئة حالياً.",
    };
  }

  const res = await joePool.query(
    `SELECT id, name_ar, name_en, category, brand, price, cost_price, stock_quantity, is_active, images, specs FROM products ORDER BY created_at ASC`
  );

  const mapped: IncomingJoeStoreProductSync[] = res.rows.map((p) => {
    const pId = String(p.id);
    const specs = (typeof p.specs === "object" && p.specs ? p.specs : {}) as Record<string, unknown>;
    const pData = (typeof specs.__product_data === "object" && specs.__product_data ? specs.__product_data : {}) as Record<string, unknown>;
    const rawCode = String(pData.source_item_code || pData.sku || specs["كود الصنف"] || "").slice(0, 75);
    const rawBarcode = String(specs["الباركود الدولي"] || pData.sku || rawCode || pId.slice(0, 24)).slice(0, 75);
    const imgs = Array.isArray(p.images) ? p.images : [];
    const sellPrice = Number(p.price || 0);
    const costPrice = p.cost_price != null ? Number(p.cost_price) : pData.cost_price != null ? Number(pData.cost_price) : Math.round(sellPrice * 0.72 * 100) / 100;

    return {
      id: pId,
      nameAr: String(p.name_ar || p.name_en || pId),
      nameEn: String(p.name_en || ""),
      category: String(p.category || "accessories"),
      brand: String(p.brand || ""),
      price: sellPrice,
      costPrice,
      stockQuantity: Math.max(0, Number(p.stock_quantity ?? 0)),
      isActive: Boolean(p.is_active ?? true),
      barcode: rawBarcode,
      code: rawCode,
      imageUrl: typeof imgs[0] === "string" ? imgs[0] : "",
    };
  });

  const { imported, updated } = await applyJoeStoreProductsSync(mapped);

  // Register any historical Joe Store orders already reflected in products.stock_quantity
  // so subsequent pullOrdersFromJoeStore runs do not deduct them a second time.
  const existingOrdersRes = await joePool.query(
    `SELECT id, order_number, status FROM orders ORDER BY created_at DESC LIMIT 500`
  );
  if (existingOrdersRes.rows.length > 0) {
    await db
      .insert(joeStoreSyncedOrders)
      .values(
        existingOrdersRes.rows.map((o) => ({
          joeOrderId: String(o.id),
          orderNumber: String(o.order_number || o.id),
          orderStatus: String(o.status) === "cancelled" ? "cancelled" : "confirmed",
          syncedInvoiceId: null,
        }))
      )
      .onConflictDoNothing();
  }

  return {
    connected: true,
    imported,
    updated,
    message: `تم استيراد ${imported} صنف جديد وتحديث ${updated} صنف ومطابقة أرصدة المتجر الحية بنجاح.`,
  };
}

export async function pullOrdersFromJoeStore(opts?: { recentOnly?: boolean }): Promise<{
  connected: boolean;
  processedOrders: number;
  cancelledOrders: number;
  message: string;
}> {
  const joePool = getJoeStorePool();
  if (!joePool) {
    return {
      connected: false,
      processedOrders: 0,
      cancelledOrders: 0,
      message: "متغير JOE_STORE_DATABASE_URL غير مضاف؛ السحب المباشر معطل حالياً.",
    };
  }

  const ordersRes = await joePool.query(
    opts?.recentOnly
      ? `SELECT id, order_number, customer_name, customer_phone, items, status, created_at FROM orders WHERE created_at > NOW() - INTERVAL '7 days' ORDER BY created_at ASC LIMIT 100`
      : `SELECT id, order_number, customer_name, customer_phone, items, status, created_at FROM orders ORDER BY created_at ASC LIMIT 300`
  );
  const alreadySynced = await db.select().from(joeStoreSyncedOrders);
  const syncedMap = new Map(alreadySynced.map((r) => [r.joeOrderId, r]));

  let processedOrders = 0;
  let cancelledOrders = 0;

  for (const ord of ordersRes.rows) {
    const oId = String(ord.id);
    const oNum = String(ord.order_number || oId);
    const oStatus = String(ord.status || "pending");
    const ordItems = Array.isArray(ord.items) ? ord.items : [];
    const prev = syncedMap.get(oId);

    const parsedItems = ordItems.map((line: Record<string, unknown>) => {
      const pObj = (line?.product as Record<string, unknown>) || {};
      return {
        productId: String(line?.productId || pObj?.id || line?.product_id || ""),
        quantity: Math.max(0, Number(line?.quantity || 0)),
        price: Number(line?.price || pObj?.price || 0),
      };
    });

    if (!prev && oStatus !== "cancelled") {
      const res = await applyJoeStoreOrderEvent({
        eventType: "order_created",
        orderId: oId,
        orderNumber: oNum,
        orderDate: ord.created_at ? new Date(ord.created_at) : new Date(),
        customerName: String(ord.customer_name || ""),
        customerPhone: String(ord.customer_phone || ""),
        sourceTag: "joe_pull",
        items: parsedItems,
      });
      if (res.applied) processedOrders++;
    } else if (prev && prev.orderStatus !== "cancelled" && oStatus === "cancelled") {
      const res = await applyJoeStoreOrderEvent({
        eventType: "order_cancelled",
        orderId: oId,
        orderNumber: oNum,
        customerName: String(ord.customer_name || ""),
        customerPhone: String(ord.customer_phone || ""),
        sourceTag: "joe_pull_cancel",
        items: parsedItems,
      });
      if (res.applied) cancelledOrders++;
    } else if (!prev && oStatus === "cancelled") {
      await applyJoeStoreOrderEvent({
        eventType: "order_cancelled",
        orderId: oId,
        orderNumber: oNum,
        sourceTag: "joe_pull_cancel",
        items: parsedItems,
      });
    }
  }

  return {
    connected: true,
    processedOrders,
    cancelledOrders,
    message: `تمت مزامنة ${processedOrders} طلب جديد و${cancelledOrders} طلب ملغى من Joe Store.`,
  };
}

export async function createJoeStoreProductForItem(params: {
  joeProductId: string;
  nameAr: string;
  nameEn: string;
  categoryKey: string;
  brand: string;
  sellPrice: number;
  costPrice: number;
  stockQty: number;
  barcode: string;
  code: string;
  isActive: boolean;
}): Promise<boolean> {
  const joePool = getJoeStorePool();
  if (!joePool) return false;
  const specs = {
    ...(params.barcode ? { "الباركود الدولي": params.barcode } : {}),
    __product_data: {
      sku: params.barcode || params.code || params.joeProductId,
      source_item_code: params.code || params.barcode || "",
      recorded_stock: Math.max(0, Math.floor(params.stockQty)),
      origin: "joe_sahl_erp",
    },
  };
  await joePool.query(
    `INSERT INTO products (
      id, name_ar, name_en, category, brand, price, cost_price,
      stock_quantity, is_active, is_featured, is_preowned,
      colors, storage_options, images, specs
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,false,false,'[]'::jsonb,'[]'::jsonb,'[]'::jsonb,$10::jsonb)
    ON CONFLICT (id) DO UPDATE SET
      name_ar = EXCLUDED.name_ar,
      name_en = EXCLUDED.name_en,
      price = EXCLUDED.price,
      stock_quantity = EXCLUDED.stock_quantity,
      is_active = EXCLUDED.is_active,
      updated_at = NOW()`,
    [
      params.joeProductId,
      params.nameAr.slice(0, 255),
      params.nameEn.slice(0, 255),
      params.categoryKey.slice(0, 50) || "accessories",
      params.brand.slice(0, 100),
      params.sellPrice,
      params.costPrice,
      Math.max(0, Math.floor(params.stockQty)),
      params.isActive,
      JSON.stringify(specs),
    ]
  );
  return true;
}
