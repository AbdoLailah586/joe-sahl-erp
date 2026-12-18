import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { items, warehouseStock, stockLedger, joeStoreSyncedOrders } from "@/db/schema";
import { bumpCatalogEpoch } from "@/lib/auth";

export async function POST(req: NextRequest) {
  const secret = process.env.SYNC_WEBHOOK_SECRET || "";
  const rawBody = await req.text();
  const sig = req.headers.get("x-joe-sync-signature") || "";

  if (!secret || !sig) {
    return NextResponse.json({ error: "Missing webhook signature" }, { status: 401 });
  }

  const expected = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return NextResponse.json({ error: "Invalid webhook signature" }, { status: 403 });
  }

  const payload = JSON.parse(rawBody);
  const eventType = String(payload.event || "order_created"); // order_created | order_cancelled
  const orderId = String(payload.orderId || "");
  const orderNumber = String(payload.orderNumber || orderId);
  const lines = Array.isArray(payload.items) ? payload.items : [];

  if (!orderId || lines.length === 0) {
    return NextResponse.json({ error: "Invalid order payload" }, { status: 400 });
  }

  await db.transaction(async (tx) => {
    const existing = await tx
      .select()
      .from(joeStoreSyncedOrders)
      .where(eq(joeStoreSyncedOrders.joeOrderId, orderId))
      .limit(1);

    if (eventType === "order_created" && existing[0]) return;
    if (eventType === "order_cancelled" && existing[0]?.orderStatus === "cancelled") return;

    for (const line of lines) {
      const prodId = String(line.productId || line.product?.id || "");
      const qty = Math.max(0, Number(line.quantity || 0));
      const price = Number(line.price || line.product?.price || 0);
      if (!prodId || qty <= 0) continue;

      const itRows = await tx.select().from(items).where(eq(items.joeStoreProductId, prodId)).limit(1);
      const it = itRows[0];
      if (!it) continue;

      const wsRows = await tx
        .select()
        .from(warehouseStock)
        .where(sql`${warehouseStock.warehouseId} = 'wh-main' AND ${warehouseStock.itemId} = ${it.id}`)
        .limit(1);

      const curQty = Number(wsRows[0]?.quantity ?? 0);
      const isCancel = eventType === "order_cancelled";
      const nextQty = isCancel ? curQty + qty : Math.max(0, curQty - qty);

      if (wsRows[0]) {
        await tx
          .update(warehouseStock)
          .set({ quantity: String(nextQty), updatedAt: new Date() })
          .where(eq(warehouseStock.id, wsRows[0].id));
      }

      const avgCost = Number(it.weightedAvgCost || 0);
      const totalSell = Math.round(qty * price * 100) / 100;
      const totalCost = Math.round(qty * avgCost * 100) / 100;

      await tx.insert(stockLedger).values({
        id: `led-whk-${crypto.randomUUID().slice(0, 14)}`,
        itemId: it.id,
        warehouseId: "wh-main",
        movementType: isCancel ? "online_return" : "online_sale",
        refType: "joe_webhook",
        refId: orderId,
        refNumber: orderNumber,
        qtyIn: isCancel ? String(qty) : "0",
        qtyOut: isCancel ? "0" : String(qty),
        balanceAfter: String(nextQty),
        unitSellPrice: String(price),
        totalSell: String(totalSell),
        unitCost: String(avgCost),
        totalCost: String(isCancel ? totalCost : -totalCost),
        profit: String(isCancel ? 0 : Math.round((totalSell - totalCost) * 100) / 100),
        notes: isCancel ? `إلغاء أونلاين Webhook #${orderNumber}` : `طلب أونلاين Webhook #${orderNumber}`,
      });
    }

    await tx
      .insert(joeStoreSyncedOrders)
      .values({
        joeOrderId: orderId,
        orderNumber,
        orderStatus: eventType === "order_cancelled" ? "cancelled" : "confirmed",
      })
      .onConflictDoUpdate({
        target: joeStoreSyncedOrders.joeOrderId,
        set: { orderStatus: eventType === "order_cancelled" ? "cancelled" : "confirmed", syncedAt: new Date() },
      });
  });

  await bumpCatalogEpoch();
  return NextResponse.json({ ok: true });
}
