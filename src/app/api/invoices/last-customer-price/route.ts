import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { invoices, invoiceItems } from "@/db/schema";
import { getAuthContext } from "@/lib/auth";
import { unauthorizedResponse } from "@/lib/rbac";

// Video 19: When doing a free return (without invoice #) and selecting the customer first,
// automatically fetch the last unit price sold to this customer for that item.
export async function GET(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return unauthorizedResponse();

  const accountId = req.nextUrl.searchParams.get("accountId");
  const itemId = req.nextUrl.searchParams.get("itemId");
  if (!accountId || !itemId) {
    return NextResponse.json({ unitPrice: null });
  }

  const rows = await db
    .select({
      unitPrice: invoiceItems.unitPrice,
      invoiceDate: invoices.invoiceDate,
    })
    .from(invoiceItems)
    .innerJoin(invoices, eq(invoiceItems.invoiceId, invoices.id))
    .where(
      and(
        eq(invoices.accountId, accountId),
        eq(invoices.invoiceType, "sale"),
        eq(invoiceItems.itemId, itemId)
      )
    )
    .orderBy(desc(invoices.invoiceDate))
    .limit(1);

  return NextResponse.json({
    unitPrice: rows[0] ? Number(rows[0].unitPrice) : null,
  });
}
