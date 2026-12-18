import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import {
  items,
  itemPrices,
  itemPriceHistory,
  backupSnapshots,
  auditLogs,
} from "@/db/schema";
import { bumpCatalogEpoch, getAuthContext } from "@/lib/auth";
import { canPerformAction, forbiddenResponse, unauthorizedResponse } from "@/lib/rbac";
import { enqueueItemsSync } from "@/lib/joe-store-sync";

export async function POST(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return unauthorizedResponse();
  if (!canPerformAction(ctx, "items.batch_price") || !canPerformAction(ctx, "items.edit_price")) {
    return forbiddenResponse("تعديل الأسعار مخصص للأدمن أو لأصحاب صلاحية تعديل السعر والتسعير الجماعي");
  }

  const body = await req.json();
  const mode = String(body.mode || "formula"); // manual | formula

  // Take safety snapshot log before batch price update (Video 9 recommendation!)
  if (body.takeBackupFirst !== false) {
    await db.insert(backupSnapshots).values({
      id: `bkp-${crypto.randomUUID().slice(0, 12)}`,
      triggerReason: "before_batch_price_edit",
      fileName: `pre-price-edit-${new Date().toISOString().slice(0, 19).replace(/:/g, "-")}.json`,
      createdBy: ctx.effectiveUser.id,
    });
  }

  const touchedItemIds: string[] = [];

  if (mode === "manual") {
    const edits = Array.isArray(body.edits) ? body.edits : [];
    await db.transaction(async (tx) => {
      for (const ed of edits) {
        const itemId = String(ed.itemId);
        const existingRows = await tx.select().from(items).where(eq(items.id, itemId)).limit(1);
        const existing = existingRows[0];
        if (!existing) continue;

        const updates: Record<string, unknown> = { updatedAt: new Date() };
        if (ed.defaultSellPrice !== undefined) {
          const val = Math.max(0, Number(ed.defaultSellPrice));
          updates.defaultSellPrice = String(val);
          if (val !== Number(existing.defaultSellPrice)) {
            await tx.insert(itemPriceHistory).values({
              id: `ph-${crypto.randomUUID().slice(0, 14)}`,
              itemId,
              fieldChanged: "sell_price",
              oldValue: existing.defaultSellPrice,
              newValue: String(val),
              reason: "تعديل جماعي يدوي",
              changedBy: ctx.effectiveUser.id,
            });
          }
          await tx
            .insert(itemPrices)
            .values({ id: `ip-${itemId}-tier-retail`.slice(0, 95), itemId, tierId: "tier-retail", price: String(val) })
            .onConflictDoUpdate({ target: [itemPrices.itemId, itemPrices.tierId], set: { price: String(val) } });
        }
        if (ed.minSellPrice !== undefined) updates.minSellPrice = String(Math.max(0, Number(ed.minSellPrice)));
        if (ed.defaultDiscountPct !== undefined) {
          updates.defaultDiscountPct = String(Math.max(0, Math.min(100, Number(ed.defaultDiscountPct))));
        }

        await tx.update(items).set(updates).where(eq(items.id, itemId));
        touchedItemIds.push(itemId);
      }
    });
  } else {
    // Formula mode (Video 9)
    const calcType = String(body.calcType || "percent"); // percent | fixed
    const sourceField = String(body.sourceField || "sell_price"); // sell_price | weighted_avg_cost | last_purchase_price | last_purchase_net_price
    const targetField = String(body.targetField || "sell_price"); // sell_price | min_sell_price | discount_pct
    const tierId = String(body.tierId || "tier-retail");
    const deltaValue = Number(body.value || 0);
    const roundToInt = Boolean(body.roundToInt);
    const ignoreZero = body.ignoreZero !== false;
    const categoryId = body.categoryId && body.categoryId !== "all" ? String(body.categoryId) : null;
    const selectedIds: string[] = Array.isArray(body.selectedIds) ? body.selectedIds : [];

    const allItems = selectedIds.length
      ? await db.select().from(items).where(inArray(items.id, selectedIds))
      : categoryId
        ? await db.select().from(items).where(eq(items.categoryId, categoryId))
        : await db.select().from(items);

    const tierRows = await db.select().from(itemPrices).where(eq(itemPrices.tierId, tierId));
    const tierMap = new Map(tierRows.map((t) => [t.itemId, Number(t.price)]));

    await db.transaction(async (tx) => {
      for (const it of allItems) {
        if (targetField === "discount_pct") {
          const pct = Math.max(0, Math.min(100, deltaValue));
          await tx.update(items).set({ defaultDiscountPct: String(pct), updatedAt: new Date() }).where(eq(items.id, it.id));
          touchedItemIds.push(it.id);
          continue;
        }

        let base = 0;
        if (sourceField === "weighted_avg_cost") base = Number(it.weightedAvgCost);
        else if (sourceField === "last_purchase_price") base = Number(it.lastPurchasePrice);
        else if (sourceField === "last_purchase_net_price") base = Number(it.lastPurchaseNetPrice);
        else base = tierId === "tier-retail" ? Number(it.defaultSellPrice) : (tierMap.get(it.id) ?? Number(it.defaultSellPrice));

        let next = calcType === "percent" ? base + (base * deltaValue) / 100 : base + deltaValue;
        if (roundToInt) next = Math.round(next);
        else next = Math.round((next + Number.EPSILON) * 100) / 100;

        if (next <= 0) {
          if (ignoreZero) continue;
          next = 0;
        }

        if (targetField === "min_sell_price") {
          await tx.update(items).set({ minSellPrice: String(next), updatedAt: new Date() }).where(eq(items.id, it.id));
        } else {
          if (tierId === "tier-retail") {
            await tx.update(items).set({ defaultSellPrice: String(next), updatedAt: new Date() }).where(eq(items.id, it.id));
          }
          await tx
            .insert(itemPrices)
            .values({ id: `ip-${it.id}-${tierId}`.slice(0, 95), itemId: it.id, tierId, price: String(next) })
            .onConflictDoUpdate({ target: [itemPrices.itemId, itemPrices.tierId], set: { price: String(next) } });

          await tx.insert(itemPriceHistory).values({
            id: `ph-${crypto.randomUUID().slice(0, 14)}`,
            itemId: it.id,
            fieldChanged: "sell_price",
            oldValue: String(base),
            newValue: String(next),
            reason: `تعديل جماعي (${calcType === "percent" ? `${deltaValue}%` : deltaValue})`,
            changedBy: ctx.effectiveUser.id,
          });
        }
        touchedItemIds.push(it.id);
      }
    });
  }

  await db.insert(auditLogs).values({
    id: `aud-${crypto.randomUUID().slice(0, 16)}`,
    actorUserId: ctx.effectiveUser.id,
    actorName: ctx.effectiveUser.displayName,
    action: "batch_price_update",
    entityType: "items",
    afterJson: { count: touchedItemIds.length, mode },
    ipAddress: ctx.clientIp,
  });

  await bumpCatalogEpoch();
  await enqueueItemsSync(touchedItemIds, "batch_price", { syncPrice: true });

  return NextResponse.json({ ok: true, updatedCount: touchedItemIds.length });
}
