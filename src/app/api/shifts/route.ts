import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq, gte } from "drizzle-orm";
import { db } from "@/db";
import { shifts, invoices, treasuries, users } from "@/db/schema";
import { getAuthContext } from "@/lib/auth";
import { canAccessPage, canPerformAction, forbiddenResponse, unauthorizedResponse } from "@/lib/rbac";
import { round2 } from "@/lib/accounting";

export async function GET() {
  const ctx = await getAuthContext();
  if (!ctx) return unauthorizedResponse();
  if (!canAccessPage(ctx, "sales_scan") && !canAccessPage(ctx, "pos")) return forbiddenResponse();

  const [shiftRows, trRows, userRows] = await Promise.all([
    db.select().from(shifts).orderBy(desc(shifts.openedAt)).limit(50),
    db.select().from(treasuries),
    db.select({ id: users.id, displayName: users.displayName }).from(users),
  ]);

  const trMap = new Map(trRows.map((t) => [t.id, t.name]));
  const userMap = new Map(userRows.map((u) => [u.id, u.displayName]));

  const visibleShifts = ctx.effectiveUser.isFullAdmin
    ? shiftRows
    : shiftRows.filter((s) => !ctx.permissions.dataScope.own_shift_only || s.userId === ctx.effectiveUser.id);

  // Enrich active/recent shift with live sales summary ("شيفتك بكذا")
  const enriched = await Promise.all(
    visibleShifts.map(async (s) => {
      const invRows = await db.select().from(invoices).where(eq(invoices.shiftId, s.id));
      let cashSales = 0;
      let creditSales = 0;
      let returnsCash = 0;
      let invoiceCount = 0;
      for (const inv of invRows) {
        if (inv.invoiceType === "sale") {
          invoiceCount++;
          cashSales += Number(inv.paidAmount);
          creditSales += Math.max(0, Number(inv.total) - Number(inv.paidAmount));
        } else if (inv.invoiceType === "sale_return" && inv.paymentMode === "cash") {
          returnsCash += Number(inv.total);
        }
      }
      const computedExpected = round2(Number(s.openingCash) + cashSales - returnsCash);
      return {
        ...s,
        userName: userMap.get(s.userId) || s.userId,
        treasuryName: trMap.get(s.treasuryId) || s.treasuryId,
        openingCash: Number(s.openingCash),
        expectedCash: s.status === "open" ? computedExpected : Number(s.expectedCash),
        actualCash: s.actualCash != null ? Number(s.actualCash) : null,
        cashDiff: s.cashDiff != null ? Number(s.cashDiff) : null,
        cashSales: round2(cashSales),
        creditSales: round2(creditSales),
        returnsCash: round2(returnsCash),
        invoiceCount,
      };
    })
  );

  return NextResponse.json({ shifts: enriched });
}

export async function POST(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return unauthorizedResponse();
  if (!canPerformAction(ctx, "shifts.manage")) return forbiddenResponse();

  const body = await req.json();
  const action = String(body.action || "open"); // open | close

  if (action === "open") {
    const existingOpen = await db
      .select()
      .from(shifts)
      .where(and(eq(shifts.userId, ctx.effectiveUser.id), eq(shifts.status, "open")))
      .limit(1);
    if (existingOpen[0]) {
      return NextResponse.json({ error: "لديك وردية (شيفت) مفتوحة بالفعل" }, { status: 409 });
    }

    const id = `sh-${crypto.randomUUID().slice(0, 12)}`;
    const openingCash = Math.max(0, Number(body.openingCash || 0));
    await db.insert(shifts).values({
      id,
      userId: ctx.effectiveUser.id,
      treasuryId: String(body.treasuryId || "tr-cash"),
      openingCash: String(openingCash),
      expectedCash: String(openingCash),
      status: "open",
      notes: String(body.notes || ""),
    });
    return NextResponse.json({ ok: true, id });
  }

  if (action === "close") {
    const shiftId = String(body.shiftId || "");
    const shRows = await db.select().from(shifts).where(eq(shifts.id, shiftId)).limit(1);
    const sh = shRows[0];
    if (!sh || sh.status !== "open") return NextResponse.json({ error: "الوردية غير مفتوحة" }, { status: 400 });

    const invRows = await db.select().from(invoices).where(eq(invoices.shiftId, shiftId));
    let cashSales = 0;
    let returnsCash = 0;
    for (const inv of invRows) {
      if (inv.invoiceType === "sale") cashSales += Number(inv.paidAmount);
      else if (inv.invoiceType === "sale_return" && inv.paymentMode === "cash") returnsCash += Number(inv.total);
    }

    const expectedCash = round2(Number(sh.openingCash) + cashSales - returnsCash);
    const actualCash = Math.max(0, Number(body.actualCash ?? expectedCash));
    const cashDiff = round2(actualCash - expectedCash);

    await db
      .update(shifts)
      .set({
        closedAt: new Date(),
        expectedCash: String(expectedCash),
        actualCash: String(actualCash),
        cashDiff: String(cashDiff),
        status: "closed",
        notes: String(body.notes || sh.notes || ""),
      })
      .where(eq(shifts.id, shiftId));

    return NextResponse.json({ ok: true, expectedCash, actualCash, cashDiff });
  }

  return NextResponse.json({ error: "إجراء غير مدعوم" }, { status: 400 });
}
