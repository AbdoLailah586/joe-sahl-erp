import { NextRequest, NextResponse } from "next/server";
import { eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { accounts, accountLedger, invoiceItems, items } from "@/db/schema";
import { getAuthContext } from "@/lib/auth";
import { canAccessPage, forbiddenResponse, unauthorizedResponse } from "@/lib/rbac";

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const ctx = await getAuthContext();
  if (!ctx) return unauthorizedResponse();
  if (!canAccessPage(ctx, "accounts")) return forbiddenResponse();

  const { id } = await context.params;
  const period = req.nextUrl.searchParams.get("period") || "all";
  const fromParam = req.nextUrl.searchParams.get("from");
  const toParam = req.nextUrl.searchParams.get("to");

  const accRows = await db.select().from(accounts).where(eq(accounts.id, id)).limit(1);
  if (!accRows[0]) return NextResponse.json({ error: "الحساب غير موجود" }, { status: 404 });

  const now = new Date();
  let fromDate: Date | null = null;
  let toDate: Date | null = null;
  if (period === "month") {
    fromDate = new Date(now.getFullYear(), now.getMonth(), 1);
    toDate = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59);
  } else if (period === "custom" && fromParam) {
    fromDate = new Date(fromParam);
    toDate = toParam ? new Date(toParam + "T23:59:59") : now;
  }

  const allEntries = await db
    .select()
    .from(accountLedger)
    .where(eq(accountLedger.accountId, id))
    .orderBy(accountLedger.entryDate, accountLedger.createdAt);

  let priorBalance = 0;
  const filtered = [];
  const invoiceIds: string[] = [];

  for (const e of allEntries) {
    const dt = new Date(e.entryDate);
    if (fromDate && dt < fromDate) {
      priorBalance += Number(e.debitAmount) - Number(e.creditAmount);
      continue;
    }
    if (toDate && dt > toDate) continue;
    filtered.push({
      id: e.id,
      refType: e.refType,
      refId: e.refId,
      refNumber: e.refNumber,
      debitAmount: Number(e.debitAmount),
      creditAmount: Number(e.creditAmount),
      balanceAfter: Number(e.balanceAfter),
      notes: e.notes,
      entryDate: e.entryDate,
    });
    if (e.refType.startsWith("sale") || e.refType.startsWith("purchase")) {
      invoiceIds.push(e.refId);
    }
  }

  // Load invoice item details for bottom split view (Video 17!)
  const linesMap: Record<string, { itemName: string; quantity: number; unitPrice: number; lineFinal: number }[]> = {};
  if (invoiceIds.length > 0) {
    const lineRows = await db
      .select({
        invoiceId: invoiceItems.invoiceId,
        itemName: items.nameAr,
        quantity: invoiceItems.quantity,
        unitPrice: invoiceItems.unitPrice,
        lineFinal: invoiceItems.lineFinal,
      })
      .from(invoiceItems)
      .innerJoin(items, eq(invoiceItems.itemId, items.id))
      .where(inArray(invoiceItems.invoiceId, Array.from(new Set(invoiceIds))));

    for (const l of lineRows) {
      if (!linesMap[l.invoiceId]) linesMap[l.invoiceId] = [];
      linesMap[l.invoiceId].push({
        itemName: l.itemName,
        quantity: Number(l.quantity),
        unitPrice: Number(l.unitPrice),
        lineFinal: Number(l.lineFinal),
      });
    }
  }

  return NextResponse.json({
    account: {
      ...accRows[0],
      openingBalance: Number(accRows[0].openingBalance),
      currentBalance: Number(accRows[0].currentBalance),
    },
    priorBalance: Math.round(priorBalance * 100) / 100,
    entries: filtered,
    invoiceLinesMap: linesMap,
  });
}
