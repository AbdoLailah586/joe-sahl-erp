import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { bumpCatalogEpoch } from "@/lib/auth";
import {
  applyJoeStoreOrderEvent,
  applyJoeStoreProductsSync,
  type IncomingJoeStoreProductSync,
} from "@/lib/joe-store-sync";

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
  const eventType = String(payload.event || "order_created");

  if (eventType === "products_sync" || eventType === "product_updated") {
    const rawProds = Array.isArray(payload.products) ? payload.products : payload.product ? [payload.product] : [];
    const mapped: IncomingJoeStoreProductSync[] = rawProds.map((p: Record<string, unknown>) => ({
      id: String(p.id || ""),
      nameAr: p.nameAr != null ? String(p.nameAr) : p.name_ar != null ? String(p.name_ar) : undefined,
      nameEn: p.nameEn != null ? String(p.nameEn) : p.name_en != null ? String(p.name_en) : undefined,
      category: p.category != null ? String(p.category) : undefined,
      brand: p.brand != null ? String(p.brand) : undefined,
      price: p.price != null ? Number(p.price) : undefined,
      costPrice: p.costPrice != null ? Number(p.costPrice) : p.cost_price != null ? Number(p.cost_price) : undefined,
      stockQuantity: p.stockQuantity != null ? Number(p.stockQuantity) : p.stock_quantity != null ? Number(p.stock_quantity) : undefined,
      isActive: p.isActive !== undefined ? Boolean(p.isActive) : p.is_active !== undefined ? Boolean(p.is_active) : undefined,
      barcode: p.barcode != null ? String(p.barcode) : undefined,
      code: p.code != null ? String(p.code) : undefined,
      imageUrl: p.imageUrl != null ? String(p.imageUrl) : undefined,
    }));
    const res = await applyJoeStoreProductsSync(mapped);
    await bumpCatalogEpoch();
    return NextResponse.json({ ok: true, ...res });
  }

  const orderId = String(payload.orderId || "");
  const orderNumber = String(payload.orderNumber || orderId);
  const lines = Array.isArray(payload.items) ? payload.items : [];

  if (!orderId || lines.length === 0) {
    return NextResponse.json({ error: "Invalid order payload" }, { status: 400 });
  }

  const normalizedLines = lines.map((line: Record<string, unknown>) => {
    const pObj = (line.product as Record<string, unknown>) || {};
    return {
      productId: String(line.productId || line.product_id || pObj.id || ""),
      quantity: Math.max(0, Number(line.quantity || 0)),
      price: Number(line.price || pObj.price || 0),
    };
  });

  const res = await applyJoeStoreOrderEvent({
    eventType: eventType === "order_cancelled" ? "order_cancelled" : "order_created",
    orderId,
    orderNumber,
    orderDate: payload.createdAt ? new Date(String(payload.createdAt)) : new Date(),
    customerName: payload.customerName ? String(payload.customerName) : undefined,
    customerPhone: payload.customerPhone ? String(payload.customerPhone) : undefined,
    sourceTag: "joe_webhook",
    items: normalizedLines,
  });

  await bumpCatalogEpoch();
  return NextResponse.json({ ok: true, ...res });
}
