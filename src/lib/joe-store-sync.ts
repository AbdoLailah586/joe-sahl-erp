import crypto from "node:crypto";
import { Pool } from "pg";
import { eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  appSettings,
  items,
  warehouseStock,
  storeSyncOutbox,
  joeStoreSyncedOrders,
  stockLedger,
  categories,
  itemPrices,
  stockBatches,
} from "@/db/schema";

declare global {
  var __joeStorePool: Pool | undefined;
}

export function getJoeStorePool(): Pool | null {
  const url = process.env.JOE_STORE_DATABASE_URL?.trim();
  if (!url) return null;
  if (!globalThis.__joeStorePool) {
    globalThis.__joeStorePool = new Pool({
      connectionString: url,
      max: 4,
      idleTimeoutMillis: 15_000,
      connectionTimeoutMillis: 8_000,
    });
    globalThis.__joeStorePool.on("error", (e) => {
      console.error("Joe Store PG pool error:", e.message);
    });
  }
  return globalThis.__joeStorePool;
}

export async function enqueueItemsSync(
  itemIds: string[],
  triggerSource: string
): Promise<{ queued: number; synced: number; failed: number }> {
  const uniqueIds = Array.from(new Set(itemIds.filter(Boolean)));
  if (uniqueIds.length === 0) return { queued: 0, synced: 0, failed: 0 };

  const settingsRows = await db.select().from(appSettings).where(eq(appSettings.id, "main")).limit(1);
  const cfg = settingsRows[0];
  if (cfg && !cfg.joeStoreSyncEnabled) {
    return { queued: 0, synced: 0, failed: 0 };
  }

  const hideWhenZero = cfg?.joeStoreHideWhenZero ?? true;
  const safetyBuffer = Math.max(0, cfg?.joeStoreSafetyBuffer ?? 0);
  const syncPrices = cfg?.joeStoreSyncPrices ?? false;

  const itemRows = await db
    .select({
      id: items.id,
      joeStoreProductId: items.joeStoreProductId,
      barcode: items.barcode,
      defaultSellPrice: items.defaultSellPrice,
    })
    .from(items)
    .where(inArray(items.id, uniqueIds));

  const linked = itemRows.filter((r) => Boolean(r.joeStoreProductId));
  if (linked.length === 0) return { queued: 0, synced: 0, failed: 0 };

  const stockRows = await db
    .select({
      itemId: warehouseStock.itemId,
      totalQty: sql<number>`COALESCE(SUM(${warehouseStock.quantity}::numeric - ${warehouseStock.reservedQuantity}::numeric), 0)::float8`,
    })
    .from(warehouseStock)
    .where(inArray(warehouseStock.itemId, linked.map((r) => r.id)))
    .groupBy(warehouseStock.itemId);

  const stockMap = new Map(stockRows.map((s) => [s.itemId, Math.max(0, Math.floor(s.totalQty))]));

  const outboxRows = linked.map((r) => {
    const rawAvailable = stockMap.get(r.id) ?? 0;
    const onlineQty = Math.max(0, rawAvailable - safetyBuffer);
    const isActive = hideWhenZero ? onlineQty > 0 : true;
    return {
      id: `sync-${crypto.randomUUID().slice(0, 18)}`,
      itemId: r.id,
      joeStoreProductId: r.joeStoreProductId!,
      barcode: r.barcode || "",
      newStock: onlineQty,
      newIsActive: isActive,
      newPrice: syncPrices ? r.defaultSellPrice : null,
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
        .limit(100);

  let synced = 0;
  let failed = 0;

  for (const job of pending) {
    try {
      if (job.newPrice != null) {
        await joePool.query(
          `UPDATE products SET stock_quantity = $1, is_active = $2, price = $3, updated_at = NOW() WHERE id = $4`,
          [job.newStock, job.newIsActive, Number(job.newPrice), job.joeStoreProductId]
        );
      } else {
        await joePool.query(
          `UPDATE products SET stock_quantity = $1, is_active = $2, updated_at = NOW() WHERE id = $3`,
          [job.newStock, job.newIsActive, job.joeStoreProductId]
        );
      }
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

  let imported = 0;
  let updated = 0;
  const now = new Date();

  for (const p of res.rows) {
    const pId = String(p.id);
    const specs = (typeof p.specs === "object" && p.specs ? p.specs : {}) as Record<string, unknown>;
    const pData = (typeof specs.__product_data === "object" && specs.__product_data ? specs.__product_data : {}) as Record<string, unknown>;
    const catKey = String(p.category || "accessories");
    const catId = `cat-${catKey.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 50)}`;

    await db
      .insert(categories)
      .values({ id: catId, nameAr: catKey, codePrefix: catKey.slice(0, 4).toUpperCase(), isActive: true })
      .onConflictDoNothing();

    const existing = await db
      .select({ id: items.id })
      .from(items)
      .where(eq(items.joeStoreProductId, pId))
      .limit(1);

    const sellPrice = Number(p.price || 0);
    const costPrice = p.cost_price != null ? Number(p.cost_price) : Math.round(sellPrice * 0.72 * 100) / 100;
    const qty = Math.max(0, Number(p.stock_quantity ?? 0));
    const rawCode = String(pData.source_item_code || pData.sku || specs["كود الصنف"] || "").slice(0, 75);
    const rawBarcode = String(specs["الباركود الدولي"] || pData.sku || rawCode || pId.slice(0, 24)).slice(0, 75);
    const imgs = Array.isArray(p.images) ? p.images : [];

    if (existing[0]) {
      await db
        .update(items)
        .set({
          nameAr: String(p.name_ar || p.name_en || pId).slice(0, 235),
          nameEn: String(p.name_en || "").slice(0, 235),
          defaultSellPrice: String(sellPrice),
          isActive: Boolean(p.is_active ?? true),
          updatedAt: now,
        })
        .where(eq(items.id, existing[0].id));
      updated++;
    } else {
      const itemId = `itm-${pId.slice(0, 70)}`;
      await db
        .insert(items)
        .values({
          id: itemId,
          code: rawCode || null,
          barcode: rawBarcode || null,
          nameAr: String(p.name_ar || p.name_en || pId).slice(0, 235),
          nameEn: String(p.name_en || "").slice(0, 235),
          categoryId: catId,
          unitId: "unit-piece",
          brand: String(p.brand || "").slice(0, 75),
          imageUrl: typeof imgs[0] === "string" ? imgs[0] : "",
          joeStoreProductId: pId,
          openingQty: String(qty),
          openingCost: String(costPrice),
          openingDate: now,
          weightedAvgCost: String(costPrice),
          lastPurchasePrice: String(costPrice),
          lastPurchaseNetPrice: String(costPrice),
          defaultSellPrice: String(sellPrice),
          minSellPrice: String(Math.round(sellPrice * 0.85 * 100) / 100),
          isActive: Boolean(p.is_active ?? true),
        })
        .onConflictDoNothing();

      await db
        .insert(itemPrices)
        .values({ id: `ip-${itemId}-retail`.slice(0, 95), itemId, tierId: "tier-retail", price: String(sellPrice) })
        .onConflictDoNothing();

      await db
        .insert(warehouseStock)
        .values({ id: `ws-wh-main-${itemId}`.slice(0, 115), warehouseId: "wh-main", itemId, quantity: String(qty), reservedQuantity: "0" })
        .onConflictDoNothing();

      if (qty > 0) {
        await db
          .insert(stockBatches)
          .values({
            id: `bat-imp-${itemId}`.slice(0, 75),
            itemId,
            warehouseId: "wh-main",
            sourceType: "opening",
            sourceId: "joe-store-import",
            receivedAt: now,
            initialQty: String(qty),
            remainingQty: String(qty),
            unitCost: String(costPrice),
            totalCost: String(Math.round(qty * costPrice * 100) / 100),
          })
          .onConflictDoNothing();
      }
      imported++;
    }
  }

  return {
    connected: true,
    imported,
    updated,
    message: `تم استيراد ${imported} صنف جديد وتحديث ${updated} صنف من Joe Store.`,
  };
}

export async function pullOrdersFromJoeStore(): Promise<{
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
      message: "متغير JOE_STORE_DATABASE_URL غير مضاف؛ المزامنة من المتجر معطلة مؤقتاً.",
    };
  }

  const ordersRes = await joePool.query(
    `SELECT id, order_number, items, status, created_at FROM orders ORDER BY created_at DESC LIMIT 100`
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

    if (!prev && oStatus !== "cancelled") {
      await db.transaction(async (tx) => {
        for (const line of ordItems) {
          const prodId = String(line?.product?.id || line?.product_id || "");
          const qty = Math.max(0, Number(line?.quantity || 0));
          const unitSell = Number(line?.product?.price || 0);
          if (!prodId || qty <= 0) continue;

          const matched = await tx.select().from(items).where(eq(items.joeStoreProductId, prodId)).limit(1);
          const item = matched[0];
          if (!item) continue;

          const wsRows = await tx
            .select()
            .from(warehouseStock)
            .where(sql`${warehouseStock.warehouseId} = 'wh-main' AND ${warehouseStock.itemId} = ${item.id}`)
            .limit(1);
          const curQty = Number(wsRows[0]?.quantity ?? 0);
          const newQty = Math.max(0, curQty - qty);

          if (wsRows[0]) {
            await tx
              .update(warehouseStock)
              .set({ quantity: String(newQty), updatedAt: new Date() })
              .where(eq(warehouseStock.id, wsRows[0].id));
          }

          const avgCost = Number(item.weightedAvgCost || 0);
          const totalSell = Math.round(qty * unitSell * 100) / 100;
          const totalCost = Math.round(qty * avgCost * 100) / 100;

          await tx.insert(stockLedger).values({
            id: `led-joe-${crypto.randomUUID().slice(0, 14)}`,
            itemId: item.id,
            warehouseId: "wh-main",
            movementType: "online_sale",
            refType: "joe_order",
            refId: oId,
            refNumber: oNum,
            qtyIn: "0",
            qtyOut: String(qty),
            balanceAfter: String(newQty),
            unitSellPrice: String(unitSell),
            totalSell: String(totalSell),
            unitCost: String(avgCost),
            totalCost: String(-totalCost),
            profit: String(Math.round((totalSell - totalCost) * 100) / 100),
            notes: `طلب أونلاين من Joe Store #${oNum}`,
            movementDate: ord.created_at ? new Date(ord.created_at) : new Date(),
          });
        }

        await tx.insert(joeStoreSyncedOrders).values({
          joeOrderId: oId,
          orderNumber: oNum,
          orderStatus: oStatus,
        });
      });
      processedOrders++;
    } else if (prev && prev.orderStatus !== "cancelled" && oStatus === "cancelled") {
      await db.transaction(async (tx) => {
        for (const line of ordItems) {
          const prodId = String(line?.product?.id || line?.product_id || "");
          const qty = Math.max(0, Number(line?.quantity || 0));
          const unitSell = Number(line?.product?.price || 0);
          if (!prodId || qty <= 0) continue;

          const matched = await tx.select().from(items).where(eq(items.joeStoreProductId, prodId)).limit(1);
          const item = matched[0];
          if (!item) continue;

          const wsRows = await tx
            .select()
            .from(warehouseStock)
            .where(sql`${warehouseStock.warehouseId} = 'wh-main' AND ${warehouseStock.itemId} = ${item.id}`)
            .limit(1);
          const curQty = Number(wsRows[0]?.quantity ?? 0);
          const newQty = curQty + qty;

          if (wsRows[0]) {
            await tx
              .update(warehouseStock)
              .set({ quantity: String(newQty), updatedAt: new Date() })
              .where(eq(warehouseStock.id, wsRows[0].id));
          }

          const avgCost = Number(item.weightedAvgCost || 0);
          await tx.insert(stockLedger).values({
            id: `led-joec-${crypto.randomUUID().slice(0, 14)}`,
            itemId: item.id,
            warehouseId: "wh-main",
            movementType: "online_return",
            refType: "joe_order_cancel",
            refId: oId,
            refNumber: oNum,
            qtyIn: String(qty),
            qtyOut: "0",
            balanceAfter: String(newQty),
            unitSellPrice: String(unitSell),
            totalSell: String(Math.round(qty * unitSell * 100) / 100),
            unitCost: String(avgCost),
            totalCost: String(Math.round(qty * avgCost * 100) / 100),
            profit: "0",
            notes: `إلغاء طلب أونلاين Joe Store #${oNum}`,
          });
        }
        await tx
          .update(joeStoreSyncedOrders)
          .set({ orderStatus: "cancelled", syncedAt: new Date() })
          .where(eq(joeStoreSyncedOrders.joeOrderId, oId));
      });
      cancelledOrders++;
    }
  }

  return {
    connected: true,
    processedOrders,
    cancelledOrders,
    message: `تمت مزامنة ${processedOrders} طلب جديد و${cancelledOrders} طلب ملغى من Joe Store.`,
  };
}
