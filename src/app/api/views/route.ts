import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { and, eq, isNull, or } from "drizzle-orm";
import { db } from "@/db";
import { savedViews } from "@/db/schema";
import { getAuthContext } from "@/lib/auth";
import { unauthorizedResponse } from "@/lib/rbac";

export async function GET(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return unauthorizedResponse();

  const screenKey = req.nextUrl.searchParams.get("screenKey");
  const rows = screenKey
    ? await db
        .select()
        .from(savedViews)
        .where(
          and(
            eq(savedViews.screenKey, screenKey),
            or(eq(savedViews.userId, ctx.effectiveUser.id), isNull(savedViews.userId))
          )
        )
    : await db
        .select()
        .from(savedViews)
        .where(or(eq(savedViews.userId, ctx.effectiveUser.id), isNull(savedViews.userId)));

  return NextResponse.json({ views: rows });
}

export async function POST(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return unauthorizedResponse();

  const body = await req.json();
  const id = body.id || `view-${crypto.randomUUID().slice(0, 12)}`;
  const isShared = Boolean(body.shared && ctx.effectiveUser.isFullAdmin);

  if (body.isDefault) {
    await db
      .update(savedViews)
      .set({ isDefault: false })
      .where(
        and(
          eq(savedViews.screenKey, String(body.screenKey)),
          isShared ? isNull(savedViews.userId) : eq(savedViews.userId, ctx.effectiveUser.id)
        )
      );
  }

  await db
    .insert(savedViews)
    .values({
      id,
      userId: isShared ? null : ctx.effectiveUser.id,
      screenKey: String(body.screenKey),
      name: String(body.name || "عرض مخصص"),
      viewMode: String(body.viewMode || "compact_table"),
      visibleColumns: Array.isArray(body.visibleColumns) ? body.visibleColumns : [],
      columnOrder: Array.isArray(body.columnOrder) ? body.columnOrder : [],
      columnWidths: body.columnWidths || {},
      hiddenWidgets: Array.isArray(body.hiddenWidgets) ? body.hiddenWidgets : [],
      filters: body.filters || {},
      isDefault: Boolean(body.isDefault),
    })
    .onConflictDoUpdate({
      target: savedViews.id,
      set: {
        name: String(body.name || "عرض مخصص"),
        viewMode: String(body.viewMode || "compact_table"),
        visibleColumns: Array.isArray(body.visibleColumns) ? body.visibleColumns : [],
        columnOrder: Array.isArray(body.columnOrder) ? body.columnOrder : [],
        columnWidths: body.columnWidths || {},
        hiddenWidgets: Array.isArray(body.hiddenWidgets) ? body.hiddenWidgets : [],
        filters: body.filters || {},
        isDefault: Boolean(body.isDefault),
      },
    });

  return NextResponse.json({ ok: true, id });
}

export async function DELETE(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return unauthorizedResponse();

  const id = req.nextUrl.searchParams.get("id");
  if (!id) return NextResponse.json({ error: "معرف العرض مطلوب" }, { status: 400 });

  await db.delete(savedViews).where(eq(savedViews.id, id));
  return NextResponse.json({ ok: true });
}
