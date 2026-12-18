import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq, gte, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  salesmanScans,
  items,
  users,
  warehouseStock,
  stockLedger,
  stockBatches,
  treasuries,
  treasuryTransactions,
  invoices,
  invoiceItems,
} from "@/db/schema";
import { bumpCatalogEpoch, getAuthContext } from "@/lib/auth";
import { canAccessPage, canPerformAction, forbiddenResponse, unauthorizedResponse } from "@/lib/rbac";
import { round2 } from "@/lib/accounting";
import { enqueueItemsSync } from "@/lib/joe-store-sync";

export async function GET(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return unauthorizedResponse();
  if (!canAccessPage(ctx, "sales_scan")) return forbiddenResponse();

  const month = req.nextUrl.searchParams.get("month"); // YYYY-MM
  const userFilter = req.nextUrl.searchParams.get("userId");

  const conditions = [];
  if (month) {
    const [y, m] = month.split("-").map(Number);
    if (y && m) {
      conditions.push(gte(salesmanScans.scannedAt, new Date(y, m - 1, 1)));
      conditions.push(lte(salesmanScans.scannedAt, new Date(y, m, 0, 23, 59, 59)));
    }
  }
  if (!ctx.effectiveUser.isFullAdmin && ctx.permissions.dataScope.scan_only_mode) {
    conditions.push(eq(salesmanScans.salesmanUserId, ctx.effectiveUser.id));
  } else if (userFilter && userFilter !== "all") {
    conditions.push(eq(salesmanScans.salesmanUserId, userFilter));
  }

  const [scanRows, userRows, itemRows] = await Promise.all([
    db
      .select()
      .from(salesmanScans)
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(desc(salesmanScans.scannedAt))
      .limit(300),
    db.select().from(users),
    db.select({ id: items.id, nameAr: items.nameAr, barcode: items.barcode }).from(items),
  ]);

  const userMap = new Map(userRows.map((u) => [u.id, u]));
  const itemMap = new Map(itemRows.map((i) => [i.id, i]));

  // Summarize monthly commission per salesman
  const summaryMap = new Map<
    string,
    {
      userId: string;
      displayName: string;
      commissionType: string;
      commissionRate: number;
      scansCount: number;
      totalQty: number;
      totalSales: number;
      totalCommission: number;
    }
  >();

  for (const s of scanRows) {
    if (s.status === "cancelled") continue;
    const u = userMap.get(s.salesmanUserId);
    const cur = summaryMap.get(s.salesmanUserId) ?? {
      userId: s.salesmanUserId,
      displayName: u?.displayName || s.salesmanUserId,
      commissionType: u?.commissionType || "percentage_sales",
      commissionRate: Number(u?.commissionRate || 0),
      scansCount: 0,
      totalQty: 0,
      totalSales: 0,
      totalCommission: 0,
    };
    const q = Number(s.quantity);
    cur.scansCount++;
    cur.totalQty += q;
    cur.totalSales = round2(cur.totalSales + q * Number(s.unitPrice));
    cur.totalCommission = round2(cur.totalCommission + Number(s.commissionAmount));
    summaryMap.set(s.salesmanUserId, cur);
  }

  return NextResponse.json({
    scans: scanRows.map((s) => ({
      ...s,
      salesmanName: userMap.get(s.salesmanUserId)?.displayName || s.salesmanUserId,
      itemName: itemMap.get(s.itemId)?.nameAr || s.itemId,
      quantity: Number(s.quantity),
      unitPrice: Number(s.unitPrice),
      commissionAmount: Number(s.commissionAmount),
    })),
    summary: Array.from(summaryMap.values()),
  });
}

export async function POST(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return unauthorizedResponse();
  if (!canPerformAction(ctx, "scans.create")) return forbiddenResponse();

  const body = await req.json();
  const barcodeOrId = String(body.barcodeOrItemId || "").trim();
  const quantity = Math.max(1, Number(body.quantity || 1));
  const warehouseId = String(body.warehouseId || "wh-main");
  const treasuryId = String(body.treasuryId || "tr-cash");
  const immediateCheckout = body.immediateCheckout !== false;

  if (!barcodeOrId) return NextResponse.json({ error: "امسح الباركود أو اختر الصنف" }, { status: 400 });

  const matched = await db
    .select()
    .from(items)
    .where(sql`${items.id} = ${barcodeOrId} OR ${items.barcode} = ${barcodeOrId} OR ${items.code} = ${barcodeOrId}`)
    .limit(1);

  const it = matched[0];
  if (!it) {
    return NextResponse.json({ error: `لم يتم العثور على صنف بالباركود: ${barcodeOrId}` }, { status: 404 });
  }

  const unitPrice = body.unitPrice !== undefined ? Number(body.unitPrice) : Number(it.defaultSellPrice);
  const unitCost = Number(it.weightedAvgCost || 0);
  const totalSell = round2(unitPrice * quantity);
  const totalCost = round2(unitCost * quantity);
  const profit = round2(totalSell - totalCost);

  const u = ctx.effectiveUser;
  const rate = Number(u.commissionRate || 0);
  let commissionAmount = 0;
  if (u.commissionEnabled && rate > 0) {
    if (u.commissionType === "percentage_profit") commissionAmount = round2((Math.max(0, profit) * rate) / 100);
    else if (u.commissionType === "fixed_per_item") commissionAmount = round2(rate * quantity);
    else commissionAmount = round2((totalSell * rate) / 100);
  }

  const scanId = `scn-${crypto.randomUUID().slice(0, 12)}`;
  const clientOpId = body.clientOpId ? String(body.clientOpId).trim().slice(0, 75) : null;
  const rawScanDate = body.offlineCreatedAt ? new Date(body.offlineCreatedAt) : new Date();
  const scanDate = Number.isNaN(rawScanDate.getTime()) ? new Date() : rawScanDate;

  try {
    const txRes = await db.transaction(async (tx) => {
      if (clientOpId) {
        const dup = await tx
          .select()
          .from(salesmanScans)
          .where(eq(salesmanScans.clientOpId, clientOpId))
          .limit(1);
        if (dup[0]) {
          return {
            scanId: dup[0].id,
            deduplicated: true,
            commissionAmount: Number(dup[0].commissionAmount),
          };
        }
      }

      let invoiceId: string | null = null;

      if (immediateCheckout) {
        const wsRes = await tx.execute<{ id: string; quantity: string }>(
          sql`SELECT id, quantity FROM warehouse_stock WHERE warehouse_id = ${warehouseId} AND item_id = ${it.id} FOR UPDATE`
        );
        const curQty = Number(wsRes.rows[0]?.quantity ?? 0);
        if (curQty < quantity) {
          throw new Error(`الرصيد غير كافٍ للصنف ${it.nameAr} (المتاح: ${curQty})`);
        }
        const nextQty = curQty - quantity;
        if (wsRes.rows[0]) {
          await tx
            .update(warehouseStock)
            .set({ quantity: String(nextQty), updatedAt: new Date() })
            .where(eq(warehouseStock.id, wsRes.rows[0].id));
        }

        const maxRes = await tx
          .select({ maxNo: sql<number>`COALESCE(MAX(${invoices.invoiceNumber}), 0)::int` })
          .from(invoices)
          .where(eq(invoices.invoiceType, "sale"));
        const invoiceNumber = (maxRes[0]?.maxNo ?? 0) + 1;
        invoiceId = `inv-${crypto.randomUUID().slice(0, 14)}`;

        await tx.insert(invoices).values({
          id: invoiceId,
          invoiceType: "sale",
          invoiceNumber,
          warehouseId,
          treasuryId,
          salesRepId: u.id,
          cashierUserId: u.id,
          paymentMode: "cash",
          paidAmount: String(totalSell),
          subtotal: String(totalSell),
          total: String(totalSell),
          totalCost: String(totalCost),
          grossProfit: String(profit),
          notes: `بيع بالـ Scan بواسطة ${u.displayName}`,
        });

        await tx.insert(invoiceItems).values({
          id: `il-${crypto.randomUUID().slice(0, 14)}`,
          invoiceId,
          itemId: it.id,
          lineOrder: 1,
          quantity: String(quantity),
          unitPrice: String(unitPrice),
          lineSubtotal: String(totalSell),
          lineFinal: String(totalSell),
          unitCostSnapshot: String(unitCost),
          lineTotalCost: String(totalCost),
          lineProfit: String(profit),
        });

        const trRes = await tx.execute<{ current_balance: string }>(
          sql`SELECT current_balance FROM treasuries WHERE id = ${treasuryId} FOR UPDATE`
        );
        const nextTr = round2(Number(trRes.rows[0]?.current_balance ?? 0) + totalSell);
        await tx.update(treasuries).set({ currentBalance: String(nextTr) }).where(eq(treasuries.id, treasuryId));
        await tx.insert(treasuryTransactions).values({
          id: `tt-${crypto.randomUUID().slice(0, 14)}`,
          treasuryId,
          refType: "sale",
          refId: invoiceId,
          refNumber: String(invoiceNumber),
          amountIn: String(totalSell),
          amountOut: "0",
          balanceAfter: String(nextTr),
          notes: `بيع Scan (${u.displayName}): ${it.nameAr}`,
          createdBy: u.id,
        });

        // Update FIFO batches
        let rem = quantity;
        const openBatches = await tx
          .select()
          .from(stockBatches)
          .where(and(eq(stockBatches.itemId, it.id), sql`${stockBatches.remainingQty}::numeric > 0`))
          .orderBy(stockBatches.receivedAt);
        for (const b of openBatches) {
          if (rem <= 0) break;
          const avail = Number(b.remainingQty);
          const take = Math.min(avail, rem);
          const revShare = round2((totalSell * take) / quantity);
          const nextRev = round2(Number(b.revenueCollected) + revShare);
          await tx
            .update(stockBatches)
            .set({
              remainingQty: String(avail - take),
              soldQty: String(Number(b.soldQty) + take),
              revenueCollected: String(nextRev),
              breakEvenReachedAt: !b.breakEvenReachedAt && nextRev >= Number(b.totalCost) ? new Date() : b.breakEvenReachedAt,
            })
            .where(eq(stockBatches.id, b.id));
          rem -= take;
        }

        await tx.insert(stockLedger).values({
          id: `led-${crypto.randomUUID().slice(0, 14)}`,
          itemId: it.id,
          warehouseId,
          movementType: "sale",
          refType: "invoice",
          refId: invoiceId,
          refNumber: String(invoiceNumber),
          qtyIn: "0",
          qtyOut: String(quantity),
          balanceAfter: String(nextQty),
          unitSellPrice: String(unitPrice),
          totalSell: String(totalSell),
          unitCost: String(unitCost),
          totalCost: String(-totalCost),
          profit: String(profit),
          notes: `بيع بالـ Scan - ${u.displayName}`,
          createdBy: u.id,
        });
      }

      await tx.insert(salesmanScans).values({
        id: scanId,
        salesmanUserId: u.id,
        itemId: it.id,
        barcode: it.barcode || barcodeOrId,
        quantity: String(quantity),
        unitPrice: String(unitPrice),
        unitCost: String(unitCost),
        commissionAmount: String(commissionAmount),
        status: immediateCheckout ? "completed" : "pending_checkout",
        invoiceId,
        clientOpId,
        notes: String(body.notes || ""),
        scannedAt: scanDate,
      });

      return { scanId, deduplicated: false, commissionAmount };
    });

    if (immediateCheckout && !txRes.deduplicated) {
      await bumpCatalogEpoch();
      await enqueueItemsSync([it.id], "salesman_scan");
    }

    return NextResponse.json({
      ok: true,
      scanId: txRes.scanId,
      deduplicated: txRes.deduplicated,
      itemName: it.nameAr,
      totalSell,
      commissionAmount: txRes.commissionAmount,
    });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "فشل تسجيل الـ Scan" }, { status: 400 });
  }
}
