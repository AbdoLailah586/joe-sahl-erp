import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { missingItemsLog, users } from "@/db/schema";
import { getAuthContext } from "@/lib/auth";
import { canAccessPage, canPerformAction, forbiddenResponse, unauthorizedResponse } from "@/lib/rbac";

export async function GET(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return unauthorizedResponse();
  if (!canAccessPage(ctx, "missing_items")) return forbiddenResponse();

  const status = req.nextUrl.searchParams.get("status") || "all";
  const [rows, userRows] = await Promise.all([
    db.select().from(missingItemsLog).orderBy(desc(missingItemsLog.requestCount), desc(missingItemsLog.loggedAt)),
    db.select({ id: users.id, displayName: users.displayName }).from(users),
  ]);
  const userMap = new Map(userRows.map((u) => [u.id, u.displayName]));

  const filtered = rows
    .filter((r) => status === "all" || r.status === status)
    .map((r) => ({
      ...r,
      expectedPrice: r.expectedPrice != null ? Number(r.expectedPrice) : null,
      loggedByName: r.loggedBy ? userMap.get(r.loggedBy) || "" : "",
    }));

  return NextResponse.json({ items: filtered });
}

export async function POST(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return unauthorizedResponse();
  if (!canPerformAction(ctx, "missing.create_export")) return forbiddenResponse();

  const body = await req.json();
  const itemName = String(body.itemName || "").trim();
  if (!itemName) return NextResponse.json({ error: "اسم الصنف الناقص مطلوب" }, { status: 400 });

  // If an open item with the exact same name exists and incrementIfExists !== false, bump requestCount
  if (body.incrementIfExists !== false) {
    const existing = await db
      .select()
      .from(missingItemsLog)
      .where(sql`LOWER(${missingItemsLog.itemName}) = LOWER(${itemName}) AND ${missingItemsLog.status} = 'open'`)
      .limit(1);
    if (existing[0]) {
      const nextNotes = body.customerPhone
        ? `${existing[0].notes ? existing[0].notes + " | " : ""}طلب إضافي (${body.customerPhone})`
        : existing[0].notes;
      await db
        .update(missingItemsLog)
        .set({
          requestCount: existing[0].requestCount + 1,
          notes: nextNotes,
          updatedAt: new Date(),
        })
        .where(eq(missingItemsLog.id, existing[0].id));
      return NextResponse.json({ ok: true, id: existing[0].id, incremented: true });
    }
  }

  const id = `mis-${crypto.randomUUID().slice(0, 12)}`;
  await db.insert(missingItemsLog).values({
    id,
    itemName,
    categoryName: String(body.categoryName || "").trim(),
    modelInfo: String(body.modelInfo || "").trim(),
    customerPhone: String(body.customerPhone || "").trim(),
    expectedPrice: body.expectedPrice != null && body.expectedPrice !== "" ? String(Number(body.expectedPrice)) : null,
    requestCount: 1,
    status: "open",
    notes: String(body.notes || "").trim(),
    loggedBy: ctx.effectiveUser.id,
  });

  return NextResponse.json({ ok: true, id, incremented: false });
}

export async function PATCH(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return unauthorizedResponse();
  if (!canPerformAction(ctx, "missing.create_export")) return forbiddenResponse();

  const body = await req.json();
  const id = String(body.id || "");
  if (!id) return NextResponse.json({ error: "معرف السجل مطلوب" }, { status: 400 });

  const updates: Record<string, unknown> = { updatedAt: new Date() };
  if (body.status) updates.status = String(body.status);
  if (body.requestCount !== undefined) updates.requestCount = Math.max(1, Number(body.requestCount));
  if (body.notes !== undefined) updates.notes = String(body.notes);

  await db.update(missingItemsLog).set(updates).where(eq(missingItemsLog.id, id));
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return unauthorizedResponse();
  if (!canPerformAction(ctx, "missing.create_export")) return forbiddenResponse();

  const id = req.nextUrl.searchParams.get("id");
  if (!id) return NextResponse.json({ error: "المعرف مطلوب" }, { status: 400 });
  await db.delete(missingItemsLog).where(eq(missingItemsLog.id, id));
  return NextResponse.json({ ok: true });
}
