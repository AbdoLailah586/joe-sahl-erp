import { NextRequest, NextResponse } from "next/server";
import { desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { storeSyncOutbox, joeStoreSyncedOrders, items, warehouseStock } from "@/db/schema";
import { bumpCatalogEpoch, getAuthContext } from "@/lib/auth";
import { canAccessPage, canPerformAction, forbiddenResponse, unauthorizedResponse } from "@/lib/rbac";
import {
  flushStoreSyncOutbox,
  getJoeStorePool,
  importProductsFromJoeStoreLive,
  pullOrdersFromJoeStore,
  enqueueItemsSync,
} from "@/lib/joe-store-sync";

export async function GET() {
  const ctx = await getAuthContext();
  if (!ctx) return unauthorizedResponse();
  if (!canAccessPage(ctx, "sync")) return forbiddenResponse();

  const [outboxRows, syncedOrders, counts] = await Promise.all([
    db.select().from(storeSyncOutbox).orderBy(desc(storeSyncOutbox.createdAt)).limit(80),
    db.select().from(joeStoreSyncedOrders).orderBy(desc(joeStoreSyncedOrders.syncedAt)).limit(50),
    db
      .select({
        total: sql<number>`count(*)::int`,
        linked: sql<number>`count(*) FILTER (WHERE ${items.joeStoreProductId} IS NOT NULL)::int`,
      })
      .from(items),
  ]);

  const itemNames = await db.select({ id: items.id, nameAr: items.nameAr }).from(items);
  const nameMap = new Map(itemNames.map((i) => [i.id, i.nameAr]));

  return NextResponse.json({
    joeStoreConnected: Boolean(getJoeStorePool()),
    stats: counts[0] || { total: 0, linked: 0 },
    outbox: outboxRows.map((o) => ({ ...o, itemName: nameMap.get(o.itemId) || o.itemId })),
    syncedOrders,
  });
}

export async function POST(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return unauthorizedResponse();
  if (!canPerformAction(ctx, "sync.manage")) return forbiddenResponse();

  const body = await req.json();
  const action = String(body.action || "flush"); // flush | import | pull_orders | push_all

  if (action === "import") {
    const res = await importProductsFromJoeStoreLive();
    await bumpCatalogEpoch();
    return NextResponse.json(res);
  }

  if (action === "pull_orders") {
    const res = await pullOrdersFromJoeStore();
    await bumpCatalogEpoch();
    return NextResponse.json(res);
  }

  if (action === "push_all") {
    const linked = await db
      .select({ id: items.id })
      .from(items)
      .where(sql`${items.joeStoreProductId} IS NOT NULL`);
    const res = await enqueueItemsSync(
      linked.map((r) => r.id),
      "manual_push_all"
    );
    return NextResponse.json({ ok: true, ...res });
  }

  const res = await flushStoreSyncOutbox();
  return NextResponse.json({ ok: true, ...res });
}
