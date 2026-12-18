import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { inArray } from "drizzle-orm";
import { db } from "@/db";
import { items, backupSnapshots } from "@/db/schema";
import { bumpCatalogEpoch, getAuthContext, isFeatureEnabled } from "@/lib/auth";
import { canEditAnyItemField, forbiddenResponse, unauthorizedResponse } from "@/lib/rbac";
import { enqueueItemsSync } from "@/lib/joe-store-sync";
import { applyItemFieldEdits, ItemPermissionError, type ItemPatchInput } from "@/lib/item-edits";

export async function POST(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return unauthorizedResponse();
  if (!canEditAnyItemField(ctx)) return forbiddenResponse();

  const inlineFlag = await isFeatureEnabled("items_quick_inline_edit");
  if (!inlineFlag && !ctx.effectiveUser.isFullAdmin) {
    return forbiddenResponse("ميزة التعديل السريع للمنتجات معطلة من الإعدادات حالياً");
  }

  const body = await req.json();
  const edits: ItemPatchInput[] = Array.isArray(body.edits) ? body.edits : [];
  if (edits.length === 0) {
    return NextResponse.json({ error: "لا توجد تعديلات لحفظها" }, { status: 400 });
  }

  const itemIds = Array.from(new Set(edits.map((e) => String(e.id || "")).filter(Boolean)));
  const existingRows = await db.select().from(items).where(inArray(items.id, itemIds));
  const existingMap = new Map(existingRows.map((r) => [r.id, r]));

  if (body.takeBackupFirst && edits.length > 5) {
    await db.insert(backupSnapshots).values({
      id: `bkp-${crypto.randomUUID().slice(0, 12)}`,
      triggerReason: "before_bulk_item_edit",
      fileName: `pre-item-edit-${new Date().toISOString().slice(0, 19).replace(/:/g, "-")}.json`,
      createdBy: ctx.effectiveUser.id,
    });
  }

  const changedIds: string[] = [];
  let anyPrice = false;
  let anyName = false;
  let anyBarcode = false;

  try {
    await db.transaction(async (tx) => {
      for (const patch of edits) {
        const existing = existingMap.get(String(patch.id || ""));
        if (!existing) continue;
        const r = await applyItemFieldEdits(tx, ctx, existing, patch, "تعديل سريع من جدول البضاعة");
        if (r.changed) {
          changedIds.push(existing.id);
          if (r.syncPrice) anyPrice = true;
          if (r.syncName) anyName = true;
          if (r.syncBarcode) anyBarcode = true;
        }
      }
    });
  } catch (err) {
    if (err instanceof ItemPermissionError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "فشل حفظ التعديلات" },
      { status: 400 }
    );
  }

  let syncResult = { queued: 0, synced: 0, failed: 0 };
  if (changedIds.length > 0) {
    await bumpCatalogEpoch();
    syncResult = await enqueueItemsSync(changedIds, "items_bulk_edit", {
      syncPrice: anyPrice,
      syncName: anyName,
      syncBarcode: anyBarcode,
    });
  }

  return NextResponse.json({
    ok: true,
    updatedCount: changedIds.length,
    sync: syncResult,
  });
}
