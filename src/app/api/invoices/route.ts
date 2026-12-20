import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  invoices,
  invoiceItems,
  items,
  warehouseStock,
  stockBatches,
  stockLedger,
  accounts,
  accountLedger,
  treasuries,
  treasuryTransactions,
  vouchers,
  shifts,
  appSettings,
  itemPriceHistory,
  auditLogs,
} from "@/db/schema";
import { bumpCatalogEpoch, getAuthContext, isFeatureEnabled } from "@/lib/auth";
import { buildTextVocabContext, smartErpTextMatches } from "@/lib/nlp-search";
import {
  canPerformAction,
  canViewCosts,
  forbiddenResponse,
  getMaxDiscountPct,
  isTreasuryAllowed,
  isWarehouseAllowed,
  stripRestrictedColumns,
  unauthorizedResponse,
} from "@/lib/rbac";
import { computeInvoiceTotals, computeWeightedAvgCost, round2 } from "@/lib/accounting";
import { enqueueItemsSync } from "@/lib/joe-store-sync";

export async function GET(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return unauthorizedResponse();

  const invoiceType = req.nextUrl.searchParams.get("type"); // sale | sale_return | purchase | purchase_return | quote | all
  const from = req.nextUrl.searchParams.get("from");
  const to = req.nextUrl.searchParams.get("to");
  const accountId = req.nextUrl.searchParams.get("accountId");
  const treasuryId = req.nextUrl.searchParams.get("treasuryId");
  const paymentMode = req.nextUrl.searchParams.get("paymentMode");
  const viewMode = req.nextUrl.searchParams.get("view") || "invoices"; // invoices | items
  const search = (req.nextUrl.searchParams.get("q") || "").trim().toLowerCase();

  const conditions = [];
  if (invoiceType && invoiceType !== "all") conditions.push(eq(invoices.invoiceType, invoiceType));
  if (accountId && accountId !== "all") conditions.push(eq(invoices.accountId, accountId));
  if (treasuryId && treasuryId !== "all") conditions.push(eq(invoices.treasuryId, treasuryId));
  if (paymentMode && paymentMode !== "all") conditions.push(eq(invoices.paymentMode, paymentMode));

  // Enforce Layer 5 Data Scope: today_invoices_only / own_shift_only
  if (!ctx.effectiveUser.isFullAdmin && ctx.permissions.dataScope.today_invoices_only) {
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    conditions.push(gte(invoices.invoiceDate, startOfToday));
  } else {
    if (from) conditions.push(gte(invoices.invoiceDate, new Date(from)));
    if (to) conditions.push(lte(invoices.invoiceDate, new Date(to + "T23:59:59")));
  }

  const invRows = await db
    .select()
    .from(invoices)
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(desc(invoices.invoiceDate), desc(invoices.invoiceNumber))
    .limit(400);

  const invVocabCtx = search
    ? buildTextVocabContext(invRows.map((inv) => `${inv.invoiceNumber} ${inv.referenceNo} ${inv.notes}`))
    : undefined;

  const allowedInvoices = invRows.filter((inv) => {
    if (!isWarehouseAllowed(ctx, inv.warehouseId)) return false;
    if (inv.treasuryId && !isTreasuryAllowed(ctx, inv.treasuryId)) return false;
    if (!ctx.effectiveUser.isFullAdmin && ctx.permissions.dataScope.own_shift_only) {
      if (inv.cashierUserId && inv.cashierUserId !== ctx.effectiveUser.id) return false;
    }
    if (search) {
      const hay = `${inv.invoiceNumber} ${inv.referenceNo} ${inv.notes}`;
      if (!smartErpTextMatches(search, hay, invVocabCtx)) return false;
    }
    return true;
  });

  const invIds = allowedInvoices.map((i) => i.id);
  const [lineRows, accRows, trRows, itemRows] = await Promise.all([
    invIds.length ? db.select().from(invoiceItems).where(inArray(invoiceItems.invoiceId, invIds)) : Promise.resolve([]),
    db.select({ id: accounts.id, name: accounts.name }).from(accounts),
    db.select({ id: treasuries.id, name: treasuries.name }).from(treasuries),
    db.select({ id: items.id, nameAr: items.nameAr, barcode: items.barcode, itemNumber: items.itemNumber }).from(items),
  ]);

  const accMap = new Map(accRows.map((a) => [a.id, a.name]));
  const trMap = new Map(trRows.map((t) => [t.id, t.name]));
  const itemMap = new Map(itemRows.map((i) => [i.id, i]));
  const showCosts = canViewCosts(ctx);

  const linesByInv = new Map<string, Record<string, unknown>[]>();
  const flatItems: Record<string, unknown>[] = [];
  const invById = new Map(allowedInvoices.map((i) => [i.id, i]));

  for (const l of lineRows) {
    const it = itemMap.get(l.itemId);
    const parent = invById.get(l.invoiceId);
    const lineObj: Record<string, unknown> = {
      id: l.id,
      invoiceId: l.invoiceId,
      invoiceNumber: parent?.invoiceNumber,
      invoiceDate: parent?.invoiceDate,
      invoiceType: parent?.invoiceType,
      itemId: l.itemId,
      itemNumber: it?.itemNumber,
      barcode: it?.barcode,
      itemName: it?.nameAr || l.itemId,
      quantity: Number(l.quantity),
      unitPrice: Number(l.unitPrice),
      itemDiscountAmount: Number(l.itemDiscountAmount),
      allocatedInvoiceDiscount: Number(l.allocatedInvoiceDiscount),
      allocatedInvoiceExtra: Number(l.allocatedInvoiceExtra),
      lineSubtotal: Number(l.lineSubtotal),
      lineFinal: Number(l.lineFinal),
      returnedQty: Number(l.returnedQty),
      availableToReturn: Math.max(0, Number(l.quantity) - Number(l.returnedQty)),
    };
    if (showCosts) {
      lineObj.unitCostSnapshot = Number(l.unitCostSnapshot);
      lineObj.lineTotalCost = Number(l.lineTotalCost);
      lineObj.lineProfit = Number(l.lineProfit);
    }
    const arr = linesByInv.get(l.invoiceId) ?? [];
    arr.push(lineObj);
    linesByInv.set(l.invoiceId, arr);
    flatItems.push(lineObj);
  }

  if (viewMode === "items") {
    return NextResponse.json({
      items: stripRestrictedColumns(ctx, "invoices", flatItems),
    });
  }

  const formattedInvoices = allowedInvoices.map((inv) => {
    const obj: Record<string, unknown> = {
      id: inv.id,
      invoiceType: inv.invoiceType,
      invoiceNumber: inv.invoiceNumber,
      referenceNo: inv.referenceNo,
      originalInvoiceId: inv.originalInvoiceId,
      warehouseId: inv.warehouseId,
      treasuryId: inv.treasuryId,
      treasuryName: inv.treasuryId ? trMap.get(inv.treasuryId) || "" : "آجل",
      accountId: inv.accountId,
      accountName: inv.accountId ? accMap.get(inv.accountId) || "" : "نقدي مباشر",
      paymentMode: inv.paymentMode,
      paidAmount: Number(inv.paidAmount),
      subtotal: Number(inv.subtotal),
      discountAmount: Number(inv.discountAmount) + Number(inv.roundingDiscount),
      extraChargeName: inv.extraChargeName,
      extraChargeAmount: Number(inv.extraChargeAmount),
      taxAmount: Number(inv.taxAmount),
      total: Number(inv.total),
      isReserved: inv.isReserved,
      notes: inv.notes,
      invoiceDate: inv.invoiceDate,
      lines: linesByInv.get(inv.id) ?? [],
    };
    if (showCosts) {
      obj.totalCost = Number(inv.totalCost);
      obj.grossProfit = Number(inv.grossProfit);
    }
    return obj;
  });

  return NextResponse.json({
    invoices: stripRestrictedColumns(ctx, "invoices", formattedInvoices),
  });
}

export async function POST(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return unauthorizedResponse();

  const body = await req.json();
  const invoiceType = String(body.invoiceType || "sale"); // sale | sale_return | purchase | purchase_return | quote

  // Action permission enforcement
  if (invoiceType === "sale" && !canPerformAction(ctx, "pos.create")) return forbiddenResponse();
  if ((invoiceType === "sale_return" || invoiceType === "purchase_return") && !canPerformAction(ctx, "returns.create")) {
    return forbiddenResponse();
  }
  if (invoiceType === "purchase" && !canPerformAction(ctx, "purchases.create")) return forbiddenResponse();
  if (invoiceType === "quote" && !canPerformAction(ctx, "quotes.create")) return forbiddenResponse();

  const warehouseId = String(body.warehouseId || "wh-main");
  if (!isWarehouseAllowed(ctx, warehouseId)) return forbiddenResponse("المخزن غير مسموح لهذا المستخدم");

  const paymentMode = String(body.paymentMode || "cash"); // cash | credit | partial
  const treasuryId = paymentMode === "credit" ? null : String(body.treasuryId || "tr-cash");
  if (treasuryId && !isTreasuryAllowed(ctx, treasuryId)) {
    return forbiddenResponse("الخزينة المختارة غير مسموحة لهذا المستخدم");
  }

  if (invoiceType === "sale" && paymentMode !== "cash" && !canPerformAction(ctx, "pos.allow_credit")) {
    return forbiddenResponse("البيع الآجل غير مسموح لهذا المستخدم");
  }

  const accountId = body.accountId ? String(body.accountId) : null;
  if ((paymentMode === "credit" || paymentMode === "partial") && !accountId && invoiceType !== "quote") {
    return NextResponse.json({ error: "يجب اختيار حساب العميل أو المورد للفاتورة الآجلة" }, { status: 400 });
  }

  const rawLines = Array.isArray(body.lines) ? body.lines : [];
  if (rawLines.length === 0) {
    return NextResponse.json({ error: "الفاتورة لا تحتوي على أي أصناف" }, { status: 400 });
  }

  const settingsRows = await db.select().from(appSettings).where(eq(appSettings.id, "main")).limit(1);
  const settings = settingsRows[0];
  const taxRate = settings?.taxEnabled && body.applyTax !== false ? Number(settings.defaultTaxRate || 0) : 0;
  const allowNegStock =
    (await isFeatureEnabled("allow_negative_stock")) && canPerformAction(ctx, "pos.allow_negative_stock");

  const maxDiscPct = getMaxDiscountPct(ctx);
  if (invoiceType === "sale" && body.discountType === "percent" && Number(body.discountValue || 0) > maxDiscPct) {
    return forbiddenResponse(`الحد الأقصى للخصم المسموح لك هو ${maxDiscPct}%`);
  }

  const invoiceId = `inv-${crypto.randomUUID().slice(0, 14)}`;
  const rawDate = body.offlineCreatedAt || body.invoiceDate;
  const parsedDate = rawDate ? new Date(rawDate) : new Date();
  const invDate = Number.isNaN(parsedDate.getTime()) ? new Date() : parsedDate;
  const clientOpId = body.clientOpId ? String(body.clientOpId).trim().slice(0, 75) : null;
  const touchedItemIds: string[] = [];

  try {
    const result = await db.transaction(async (tx) => {
      if (clientOpId) {
        const dup = await tx
          .select({ id: invoices.id, invoiceNumber: invoices.invoiceNumber, total: invoices.total })
          .from(invoices)
          .where(eq(invoices.clientOpId, clientOpId))
          .limit(1);
        if (dup[0]) {
          return { id: dup[0].id, invoiceNumber: dup[0].invoiceNumber, deduplicated: true };
        }
      }

      // Sequential invoice number per type
      const maxRes = await tx
        .select({ maxNo: sql<number>`COALESCE(MAX(${invoices.invoiceNumber}), 0)::int` })
        .from(invoices)
        .where(eq(invoices.invoiceType, invoiceType));
      const invoiceNumber = (maxRes[0]?.maxNo ?? 0) + 1;

      // Resolve items & cost snapshots inside transaction with FOR UPDATE locks on stock
      const preparedLines = [];
      for (const l of rawLines) {
        const itemId = String(l.itemId);
        const qty = Number(l.quantity || 0);
        if (qty <= 0) throw new Error("الكمية يجب أن تكون أكبر من صفر");

        const itRows = await tx.select().from(items).where(eq(items.id, itemId)).limit(1);
        const it = itRows[0];
        if (!it) throw new Error(`الصنف غير موجود: ${itemId}`);

        if (invoiceType === "sale" && !canPerformAction(ctx, "pos.change_price") && Number(l.unitPrice) !== Number(it.defaultSellPrice) && Number(l.unitPrice) < Number(it.minSellPrice)) {
          throw new Error(`سعر البيع أقل من الحد الأدنى المسموح للصنف: ${it.nameAr}`);
        }

        const unitCostSnap =
          invoiceType === "purchase" || invoiceType === "purchase_return"
            ? Number(l.unitPrice)
            : Number(it.weightedAvgCost || 0);

        preparedLines.push({
          itemId,
          itemName: it.nameAr,
          quantity: qty,
          unitPrice: Number(l.unitPrice),
          itemDiscountType: (l.itemDiscountType === "percent" ? "percent" : "fixed") as "fixed" | "percent",
          itemDiscountValue: Number(l.itemDiscountValue || 0),
          unitCostSnapshot: unitCostSnap,
          sourceInvoiceItemId: l.sourceInvoiceItemId ? String(l.sourceInvoiceItemId) : null,
        });
        touchedItemIds.push(itemId);
      }

      const totals = computeInvoiceTotals({
        lines: preparedLines,
        discountType: body.discountType === "percent" ? "percent" : "fixed",
        discountValue: Number(body.discountValue || 0),
        roundingDiscount: Number(body.roundingDiscount || 0),
        extraChargeType: body.extraChargeType === "percent" ? "percent" : "fixed",
        extraChargeValue: Number(body.extraChargeValue || 0),
        taxRatePct: taxRate,
      });

      // Validate max fixed discount percentage on sale
      if (invoiceType === "sale" && totals.subtotal > 0) {
        const effectiveDiscPct = ((totals.discountAmount + totals.roundingDiscount) / totals.subtotal) * 100;
        if (effectiveDiscPct > maxDiscPct + 0.01) {
          throw new Error(`نسبة الخصم الإجمالية (${effectiveDiscPct.toFixed(1)}%) تتجاوز الحد المسموح لك (${maxDiscPct}%)`);
        }
      }

      // Active open shift for cashier
      const openShiftRows = await tx
        .select({ id: shifts.id })
        .from(shifts)
        .where(and(eq(shifts.userId, ctx.effectiveUser.id), eq(shifts.status, "open")))
        .limit(1);
      const shiftId = openShiftRows[0]?.id || null;

      const paidAmount =
        paymentMode === "cash"
          ? totals.total
          : paymentMode === "partial"
            ? Math.max(0, Number(body.paidAmount || 0))
            : 0;

      // Insert invoice header
      await tx.insert(invoices).values({
        id: invoiceId,
        invoiceType,
        invoiceNumber,
        referenceNo: String(body.referenceNo || ""),
        originalInvoiceId: body.originalInvoiceId ? String(body.originalInvoiceId) : null,
        warehouseId,
        treasuryId,
        accountId,
        salesRepId: body.salesRepId ? String(body.salesRepId) : null,
        cashierUserId: ctx.effectiveUser.id,
        shiftId,
        priceTierId: body.priceTierId ? String(body.priceTierId) : "tier-retail",
        paymentMode,
        paidAmount: String(paidAmount),
        subtotal: String(totals.subtotal),
        discountType: body.discountType === "percent" ? "percent" : "fixed",
        discountValue: String(Number(body.discountValue || 0)),
        discountAmount: String(totals.discountAmount),
        roundingDiscount: String(totals.roundingDiscount),
        extraChargeName: String(body.extraChargeName || ""),
        extraChargeType: body.extraChargeType === "percent" ? "percent" : "fixed",
        extraChargeValue: String(Number(body.extraChargeValue || 0)),
        extraChargeAmount: String(totals.extraChargeAmount),
        taxAmount: String(totals.taxAmount),
        total: String(totals.total),
        totalCost: String(totals.totalCost),
        grossProfit: String(totals.grossProfit),
        isReserved: invoiceType === "quote" ? Boolean(body.isReserved) : false,
        clientOpId,
        notes: String(body.notes || ""),
        invoiceDate: invDate,
      });

      // Process lines & stock movements
      for (let i = 0; i < totals.lines.length; i++) {
        const line = totals.lines[i];
        const origMeta = preparedLines[i];
        const lineId = `il-${crypto.randomUUID().slice(0, 14)}`;

        // For returns linked to original invoice, verify returnable quantity (Video 14)
        if (invoiceType === "sale_return" && origMeta.sourceInvoiceItemId) {
          const srcRows = await tx
            .select()
            .from(invoiceItems)
            .where(eq(invoiceItems.id, origMeta.sourceInvoiceItemId))
            .limit(1);
          const src = srcRows[0];
          if (!src) throw new Error("بند الفاتورة الأصلية غير موجود");
          const availReturn = Number(src.quantity) - Number(src.returnedQty);
          if (line.quantity > availReturn + 0.0001) {
            throw new Error(`الكمية المرتجعة (${line.quantity}) أكبر من المتاح للارتجاع (${availReturn})`);
          }
          await tx
            .update(invoiceItems)
            .set({ returnedQty: String(Number(src.returnedQty) + line.quantity) })
            .where(eq(invoiceItems.id, src.id));
        }

        // Compute purchase net unit cost after invoice discount & extra shipping (Video 13)
        const netLineUnitCost =
          line.quantity > 0 ? round2(line.lineFinal / line.quantity) : line.unitPrice;

        await tx.insert(invoiceItems).values({
          id: lineId,
          invoiceId,
          itemId: line.itemId,
          lineOrder: line.lineOrder,
          quantity: String(line.quantity),
          unitPrice: String(line.unitPrice),
          itemDiscountType: line.itemDiscountType,
          itemDiscountValue: String(line.itemDiscountValue),
          itemDiscountAmount: String(line.itemDiscountAmount),
          allocatedInvoiceDiscount: String(line.allocatedInvoiceDiscount),
          allocatedInvoiceExtra: String(line.allocatedInvoiceExtra),
          lineSubtotal: String(line.lineSubtotal),
          lineFinal: String(line.lineFinal),
          unitCostSnapshot: String(
            invoiceType === "purchase" ? netLineUnitCost : line.unitCostSnapshot
          ),
          lineTotalCost: String(
            invoiceType === "purchase" ? line.lineFinal : line.lineTotalCost
          ),
          lineProfit: String(invoiceType === "sale" ? line.lineProfit : invoiceType === "sale_return" ? -line.lineProfit : 0),
        });

        // Lock warehouse_stock row
        const wsRes = await tx.execute<{ id: string; quantity: string; reserved_quantity: string }>(
          sql`SELECT id, quantity, reserved_quantity FROM warehouse_stock WHERE warehouse_id = ${warehouseId} AND item_id = ${line.itemId} FOR UPDATE`
        );
        let wsId = wsRes.rows[0]?.id;
        let curStock = Number(wsRes.rows[0]?.quantity ?? 0);
        const curReserved = Number(wsRes.rows[0]?.reserved_quantity ?? 0);

        if (!wsId) {
          wsId = `ws-${warehouseId}-${line.itemId}`.slice(0, 115);
          await tx.insert(warehouseStock).values({
            id: wsId,
            warehouseId,
            itemId: line.itemId,
            quantity: "0",
            reservedQuantity: "0",
          });
        }

        if (invoiceType === "quote") {
          if (body.isReserved) {
            await tx
              .update(warehouseStock)
              .set({ reservedQuantity: String(curReserved + line.quantity), updatedAt: new Date() })
              .where(eq(warehouseStock.id, wsId));
          }
          continue;
        }

        let qtyIn = 0;
        let qtyOut = 0;
        if (invoiceType === "sale" || invoiceType === "purchase_return") {
          qtyOut = line.quantity;
          if (!allowNegStock && curStock - qtyOut < -0.0001) {
            throw new Error(`الرصيد المتاح لا يكفي للصنف (${origMeta.itemName}): المتاح ${curStock}`);
          }
          curStock = curStock - qtyOut;
        } else {
          // purchase | sale_return
          qtyIn = line.quantity;
          curStock = curStock + qtyIn;
        }

        await tx
          .update(warehouseStock)
          .set({ quantity: String(curStock), updatedAt: new Date() })
          .where(eq(warehouseStock.id, wsId));

        // Update weighted average cost on purchase (Video 13)
        if (invoiceType === "purchase") {
          const itemCurRows = await tx.select().from(items).where(eq(items.id, line.itemId)).limit(1);
          const itemCur = itemCurRows[0]!;
          const oldQtyBeforeAdd = curStock - qtyIn;
          const newAvg = computeWeightedAvgCost({
            currentQty: oldQtyBeforeAdd,
            currentAvgCost: Number(itemCur.weightedAvgCost),
            addedQty: qtyIn,
            addedNetUnitCost: netLineUnitCost,
          });

          await tx
            .update(items)
            .set({
              weightedAvgCost: String(newAvg),
              lastPurchasePrice: String(line.unitPrice),
              lastPurchaseNetPrice: String(netLineUnitCost),
              lastPurchaseAt: invDate,
              updatedAt: new Date(),
            })
            .where(eq(items.id, line.itemId));

          if (newAvg !== Number(itemCur.weightedAvgCost)) {
            await tx.insert(itemPriceHistory).values({
              id: `ph-${crypto.randomUUID().slice(0, 14)}`,
              itemId: line.itemId,
              fieldChanged: "avg_cost",
              oldValue: itemCur.weightedAvgCost,
              newValue: String(newAvg),
              reason: `فاتورة شراء #${invoiceNumber}`,
              changedBy: ctx.effectiveUser.id,
            });
          }

          await tx.insert(stockBatches).values({
            id: `bat-${crypto.randomUUID().slice(0, 14)}`,
            itemId: line.itemId,
            warehouseId,
            sourceType: "purchase",
            sourceId: invoiceId,
            receivedAt: invDate,
            initialQty: String(qtyIn),
            remainingQty: String(qtyIn),
            soldQty: "0",
            unitCost: String(netLineUnitCost),
            totalCost: String(line.lineFinal),
            revenueCollected: "0",
            notes: `فاتورة شراء #${invoiceNumber}`,
          });
        }

        // Allocate sales revenue across stockBatches (FIFO) for Cash Flow & Break-Even (Voice 1)
        if (invoiceType === "sale") {
          let remainingToAllocate = qtyOut;
          const openBatches = await tx
            .select()
            .from(stockBatches)
            .where(and(eq(stockBatches.itemId, line.itemId), sql`${stockBatches.remainingQty}::numeric > 0`))
            .orderBy(stockBatches.receivedAt);

          for (const b of openBatches) {
            if (remainingToAllocate <= 0) break;
            const avail = Number(b.remainingQty);
            const take = Math.min(avail, remainingToAllocate);
            const revShare = qtyOut > 0 ? round2((line.lineFinal * take) / qtyOut) : 0;
            const nextRev = round2(Number(b.revenueCollected) + revShare);
            const reachedNow = !b.breakEvenReachedAt && nextRev >= Number(b.totalCost) ? invDate : b.breakEvenReachedAt;

            await tx
              .update(stockBatches)
              .set({
                remainingQty: String(avail - take),
                soldQty: String(Number(b.soldQty) + take),
                revenueCollected: String(nextRev),
                breakEvenReachedAt: reachedNow,
              })
              .where(eq(stockBatches.id, b.id));
            remainingToAllocate -= take;
          }
        }

        await tx.insert(stockLedger).values({
          id: `led-${crypto.randomUUID().slice(0, 14)}`,
          itemId: line.itemId,
          warehouseId,
          movementType: invoiceType,
          refType: "invoice",
          refId: invoiceId,
          refNumber: String(invoiceNumber),
          accountId,
          qtyIn: String(qtyIn),
          qtyOut: String(qtyOut),
          balanceAfter: String(curStock),
          unitSellPrice: invoiceType === "sale" || invoiceType === "sale_return" ? String(line.unitPrice) : "0",
          totalSell: invoiceType === "sale" || invoiceType === "sale_return" ? String(line.lineFinal) : "0",
          unitCost: String(invoiceType === "purchase" ? netLineUnitCost : line.unitCostSnapshot),
          totalCost: String(
            invoiceType === "sale" || invoiceType === "purchase_return"
              ? -line.lineTotalCost
              : invoiceType === "purchase"
                ? line.lineFinal
                : line.lineTotalCost
          ),
          profit: String(invoiceType === "sale" ? line.lineProfit : invoiceType === "sale_return" ? -line.lineProfit : 0),
          notes: String(body.notes || ""),
          movementDate: invDate,
          createdBy: ctx.effectiveUser.id,
        });
      }

      if (invoiceType !== "quote") {
        // Treasury updates (cash or partial payment)
        if (paidAmount > 0 && treasuryId) {
          const trRes = await tx.execute<{ id: string; current_balance: string }>(
            sql`SELECT id, current_balance FROM treasuries WHERE id = ${treasuryId} FOR UPDATE`
          );
          const tr = trRes.rows[0];
          if (tr) {
            const isIncoming = invoiceType === "sale" || invoiceType === "purchase_return";
            const amountIn = isIncoming ? paidAmount : 0;
            const amountOut = isIncoming ? 0 : paidAmount;
            const nextBal = round2(Number(tr.current_balance) + amountIn - amountOut);
            await tx
              .update(treasuries)
              .set({ currentBalance: String(nextBal) })
              .where(eq(treasuries.id, treasuryId));

            await tx.insert(treasuryTransactions).values({
              id: `tt-${crypto.randomUUID().slice(0, 14)}`,
              treasuryId,
              refType: invoiceType,
              refId: invoiceId,
              refNumber: String(invoiceNumber),
              accountId,
              amountIn: String(amountIn),
              amountOut: String(amountOut),
              balanceAfter: String(nextBal),
              notes: String(body.notes || ""),
              txDate: invDate,
              createdBy: ctx.effectiveUser.id,
            });
          }
        }

        // Account ledger updates (Video 18, 19, 21)
        if (accountId) {
          const accRes = await tx.execute<{ id: string; current_balance: string }>(
            sql`SELECT id, current_balance FROM accounts WHERE id = ${accountId} FOR UPDATE`
          );
          const acc = accRes.rows[0];
          if (acc) {
            let curAccBal = Number(acc.current_balance);
            if (invoiceType === "sale") {
              if (paymentMode === "cash") {
                // Cash sale: shows in account history with zero net balance change (Video 18)
                await tx.insert(accountLedger).values({
                  id: `al-${crypto.randomUUID().slice(0, 14)}`,
                  accountId,
                  refType: "sale_cash",
                  refId: invoiceId,
                  refNumber: String(invoiceNumber),
                  debitAmount: String(totals.total),
                  creditAmount: String(totals.total),
                  balanceAfter: String(curAccBal),
                  notes: `فاتورة بيع نقدي #${invoiceNumber}`,
                  entryDate: invDate,
                });
              } else {
                // Credit or Partial sale
                curAccBal = round2(curAccBal + totals.total);
                await tx.insert(accountLedger).values({
                  id: `al-${crypto.randomUUID().slice(0, 14)}`,
                  accountId,
                  refType: "sale_credit",
                  refId: invoiceId,
                  refNumber: String(invoiceNumber),
                  debitAmount: String(totals.total),
                  creditAmount: "0",
                  balanceAfter: String(curAccBal),
                  notes: `فاتورة بيع آجل #${invoiceNumber}`,
                  entryDate: invDate,
                });

                if (paidAmount > 0 && treasuryId) {
                  const vId = `vch-${crypto.randomUUID().slice(0, 12)}`;
                  await tx.insert(vouchers).values({
                    id: vId,
                    voucherType: "receipt",
                    targetKind: "account",
                    accountId,
                    treasuryId,
                    amount: String(paidAmount),
                    linkedInvoiceId: invoiceId,
                    notes: `دفعة مقدمة على فاتورة بيع #${invoiceNumber}`,
                    voucherDate: invDate,
                    createdBy: ctx.effectiveUser.id,
                  });
                  await tx.update(invoices).set({ linkedVoucherId: vId }).where(eq(invoices.id, invoiceId));

                  curAccBal = round2(curAccBal - paidAmount);
                  await tx.insert(accountLedger).values({
                    id: `al-${crypto.randomUUID().slice(0, 14)}`,
                    accountId,
                    refType: "receipt_voucher",
                    refId: vId,
                    refNumber: String(invoiceNumber),
                    debitAmount: "0",
                    creditAmount: String(paidAmount),
                    balanceAfter: String(curAccBal),
                    notes: `قبض دفعة على فاتورة #${invoiceNumber}`,
                    entryDate: invDate,
                  });
                }
              }
            } else if (invoiceType === "sale_return") {
              if (paymentMode === "cash") {
                await tx.insert(accountLedger).values({
                  id: `al-${crypto.randomUUID().slice(0, 14)}`,
                  accountId,
                  refType: "sale_return_cash",
                  refId: invoiceId,
                  refNumber: String(invoiceNumber),
                  debitAmount: String(totals.total),
                  creditAmount: String(totals.total),
                  balanceAfter: String(curAccBal),
                  notes: `مرتجع بيع نقدي #${invoiceNumber}`,
                  entryDate: invDate,
                });
              } else {
                curAccBal = round2(curAccBal - totals.total);
                await tx.insert(accountLedger).values({
                  id: `al-${crypto.randomUUID().slice(0, 14)}`,
                  accountId,
                  refType: "sale_return_credit",
                  refId: invoiceId,
                  refNumber: String(invoiceNumber),
                  debitAmount: "0",
                  creditAmount: String(totals.total),
                  balanceAfter: String(curAccBal),
                  notes: `مرتجع بيع آجل #${invoiceNumber}`,
                  entryDate: invDate,
                });
              }
            } else if (invoiceType === "purchase") {
              if (paymentMode === "cash") {
                await tx.insert(accountLedger).values({
                  id: `al-${crypto.randomUUID().slice(0, 14)}`,
                  accountId,
                  refType: "purchase_cash",
                  refId: invoiceId,
                  refNumber: String(invoiceNumber),
                  debitAmount: String(totals.total),
                  creditAmount: String(totals.total),
                  balanceAfter: String(curAccBal),
                  notes: `فاتورة شراء نقدي #${invoiceNumber}`,
                  entryDate: invDate,
                });
              } else {
                // Supplier credit increases supplier owed balance (negative = له عندنا)
                curAccBal = round2(curAccBal - totals.total);
                await tx.insert(accountLedger).values({
                  id: `al-${crypto.randomUUID().slice(0, 14)}`,
                  accountId,
                  refType: "purchase_credit",
                  refId: invoiceId,
                  refNumber: String(invoiceNumber),
                  debitAmount: "0",
                  creditAmount: String(totals.total),
                  balanceAfter: String(curAccBal),
                  notes: `فاتورة شراء آجل #${invoiceNumber}`,
                  entryDate: invDate,
                });

                if (paidAmount > 0 && treasuryId) {
                  const vId = `vch-${crypto.randomUUID().slice(0, 12)}`;
                  await tx.insert(vouchers).values({
                    id: vId,
                    voucherType: "payment",
                    targetKind: "account",
                    accountId,
                    treasuryId,
                    amount: String(paidAmount),
                    linkedInvoiceId: invoiceId,
                    notes: `سداد دفعة لفاتورة شراء #${invoiceNumber}`,
                    voucherDate: invDate,
                    createdBy: ctx.effectiveUser.id,
                  });
                  await tx.update(invoices).set({ linkedVoucherId: vId }).where(eq(invoices.id, invoiceId));

                  curAccBal = round2(curAccBal + paidAmount);
                  await tx.insert(accountLedger).values({
                    id: `al-${crypto.randomUUID().slice(0, 14)}`,
                    accountId,
                    refType: "payment_voucher",
                    refId: vId,
                    refNumber: String(invoiceNumber),
                    debitAmount: String(paidAmount),
                    creditAmount: "0",
                    balanceAfter: String(curAccBal),
                    notes: `صرف دفعة على فاتورة شراء #${invoiceNumber}`,
                    entryDate: invDate,
                  });
                }
              }
            } else if (invoiceType === "purchase_return") {
              if (paymentMode !== "cash") {
                curAccBal = round2(curAccBal + totals.total);
                await tx.insert(accountLedger).values({
                  id: `al-${crypto.randomUUID().slice(0, 14)}`,
                  accountId,
                  refType: "purchase_return_credit",
                  refId: invoiceId,
                  refNumber: String(invoiceNumber),
                  debitAmount: String(totals.total),
                  creditAmount: "0",
                  balanceAfter: String(curAccBal),
                  notes: `مرتجع شراء آجل #${invoiceNumber}`,
                  entryDate: invDate,
                });
              }
            }

            await tx
              .update(accounts)
              .set({ currentBalance: String(curAccBal), updatedAt: new Date() })
              .where(eq(accounts.id, accountId));
          }
        }
      }

      await tx.insert(auditLogs).values({
        id: `aud-${crypto.randomUUID().slice(0, 16)}`,
        actorUserId: ctx.effectiveUser.id,
        actorName: ctx.effectiveUser.displayName,
        action: `create_${invoiceType}`,
        entityType: "invoice",
        entityId: invoiceId,
        afterJson: { invoiceNumber, total: totals.total, paymentMode },
        ipAddress: ctx.clientIp,
      });

      return { id: invoiceId, invoiceNumber, totals, deduplicated: false };
    });

    if (!result.deduplicated) {
      await bumpCatalogEpoch();
      if (invoiceType !== "quote" || body.isReserved) {
        await enqueueItemsSync(touchedItemIds, `invoice_${invoiceType}`);
      }
    }

    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "فشل حفظ الفاتورة";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}

export async function PATCH(req: NextRequest) {
  // Cancel quote reservation (Video 11)
  const ctx = await getAuthContext();
  if (!ctx) return unauthorizedResponse();
  const body = await req.json();
  if (body.action === "cancel_reserve" && body.invoiceId) {
    if (!canPerformAction(ctx, "quotes.cancel_reserve")) return forbiddenResponse();
    const invRows = await db.select().from(invoices).where(eq(invoices.id, String(body.invoiceId))).limit(1);
    const inv = invRows[0];
    if (!inv || inv.invoiceType !== "quote" || !inv.isReserved) {
      return NextResponse.json({ error: "عرض السعر غير محجوز" }, { status: 400 });
    }
    const lines = await db.select().from(invoiceItems).where(eq(invoiceItems.invoiceId, inv.id));
    await db.transaction(async (tx) => {
      for (const l of lines) {
        const ws = await tx
          .select()
          .from(warehouseStock)
          .where(and(eq(warehouseStock.warehouseId, inv.warehouseId), eq(warehouseStock.itemId, l.itemId)))
          .limit(1);
        if (ws[0]) {
          const nextRes = Math.max(0, Number(ws[0].reservedQuantity) - Number(l.quantity));
          await tx
            .update(warehouseStock)
            .set({ reservedQuantity: String(nextRes), updatedAt: new Date() })
            .where(eq(warehouseStock.id, ws[0].id));
        }
      }
      await tx.update(invoices).set({ isReserved: false, updatedAt: new Date() }).where(eq(invoices.id, inv.id));
    });
    await bumpCatalogEpoch();
    await enqueueItemsSync(lines.map((l) => l.itemId), "quote_cancel_reserve");
    return NextResponse.json({ ok: true });
  }
  return NextResponse.json({ error: "إجراء غير مدعوم" }, { status: 400 });
}

export async function DELETE(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return unauthorizedResponse();

  const id = req.nextUrl.searchParams.get("id");
  if (!id) return NextResponse.json({ error: "معرف الفاتورة مطلوب" }, { status: 400 });

  const invRows = await db.select().from(invoices).where(eq(invoices.id, id)).limit(1);
  const inv = invRows[0];
  if (!inv) return NextResponse.json({ error: "الفاتورة غير موجودة" }, { status: 404 });

  if (inv.invoiceType === "purchase" && !canPerformAction(ctx, "purchases.delete")) return forbiddenResponse();
  if (inv.invoiceType !== "purchase" && !canPerformAction(ctx, "pos.delete")) return forbiddenResponse();

  const lines = await db.select().from(invoiceItems).where(eq(invoiceItems.invoiceId, id));

  await db.transaction(async (tx) => {
    // 1. Reverse stock or quote reservation
    for (const l of lines) {
      const ws = await tx
        .select()
        .from(warehouseStock)
        .where(and(eq(warehouseStock.warehouseId, inv.warehouseId), eq(warehouseStock.itemId, l.itemId)))
        .limit(1);
      if (!ws[0]) continue;
      if (inv.invoiceType === "quote") {
        if (inv.isReserved) {
          const nextRes = Math.max(0, Number(ws[0].reservedQuantity) - Number(l.quantity));
          await tx.update(warehouseStock).set({ reservedQuantity: String(nextRes) }).where(eq(warehouseStock.id, ws[0].id));
        }
      } else {
        const delta =
          inv.invoiceType === "sale" || inv.invoiceType === "purchase_return"
            ? Number(l.quantity)
            : -Number(l.quantity);
        const nextQty = Math.max(0, Number(ws[0].quantity) + delta);
        await tx.update(warehouseStock).set({ quantity: String(nextQty) }).where(eq(warehouseStock.id, ws[0].id));
      }
    }

    // 2. Delete stock_ledger entries for this invoice
    await tx.delete(stockLedger).where(and(eq(stockLedger.refType, "invoice"), eq(stockLedger.refId, id)));

    // 3. Reverse treasury transactions
    const ttRows = await tx
      .select()
      .from(treasuryTransactions)
      .where(and(eq(treasuryTransactions.refType, inv.invoiceType), eq(treasuryTransactions.refId, id)));
    for (const tt of ttRows) {
      const tr = await tx.select().from(treasuries).where(eq(treasuries.id, tt.treasuryId)).limit(1);
      if (tr[0]) {
        const nextBal = round2(Number(tr[0].currentBalance) - Number(tt.amountIn) + Number(tt.amountOut));
        await tx.update(treasuries).set({ currentBalance: String(nextBal) }).where(eq(treasuries.id, tt.treasuryId));
      }
      await tx.delete(treasuryTransactions).where(eq(treasuryTransactions.id, tt.id));
    }

    // 4. Reverse account ledger & delete linked voucher (Video 21!)
    if (inv.accountId) {
      const accRows = await tx.select().from(accounts).where(eq(accounts.id, inv.accountId)).limit(1);
      const alRows = await tx.select().from(accountLedger).where(eq(accountLedger.refId, id));
      let deltaBal = 0;
      for (const al of alRows) {
        deltaBal += Number(al.creditAmount) - Number(al.debitAmount);
      }
      if (inv.linkedVoucherId) {
        const vAlRows = await tx.select().from(accountLedger).where(eq(accountLedger.refId, inv.linkedVoucherId));
        for (const al of vAlRows) {
          deltaBal += Number(al.creditAmount) - Number(al.debitAmount);
        }
        await tx.delete(accountLedger).where(eq(accountLedger.refId, inv.linkedVoucherId));
        await tx.delete(vouchers).where(eq(vouchers.id, inv.linkedVoucherId));
      }
      await tx.delete(accountLedger).where(eq(accountLedger.refId, id));
      if (accRows[0]) {
        await tx
          .update(accounts)
          .set({ currentBalance: String(round2(Number(accRows[0].currentBalance) + deltaBal)) })
          .where(eq(accounts.id, inv.accountId));
      }
    }

    await tx.delete(invoices).where(eq(invoices.id, id));
    await tx.insert(auditLogs).values({
      id: `aud-${crypto.randomUUID().slice(0, 16)}`,
      actorUserId: ctx.effectiveUser.id,
      actorName: ctx.effectiveUser.displayName,
      action: `delete_${inv.invoiceType}`,
      entityType: "invoice",
      entityId: id,
      beforeJson: { invoiceNumber: inv.invoiceNumber, total: inv.total },
      ipAddress: ctx.clientIp,
    });
  });

  await bumpCatalogEpoch();
  await enqueueItemsSync(lines.map((l) => l.itemId), "invoice_delete");

  return NextResponse.json({ ok: true });
}
