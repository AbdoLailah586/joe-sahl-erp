import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq, gte, lte } from "drizzle-orm";
import { db } from "@/db";
import {
  invoices,
  invoiceItems,
  items,
  categories,
  warehouses,
  warehouseStock,
  treasuries,
  treasuryTransactions,
  vouchers,
  expenseCategories,
  accounts,
  users,
  stockLedger,
  stockBatches,
  stocktakes,
  stockAdjustments,
} from "@/db/schema";
import { getAuthContext } from "@/lib/auth";
import {
  canAccessPage,
  canViewCosts,
  forbiddenResponse,
  isTreasuryAllowed,
  isWarehouseAllowed,
  unauthorizedResponse,
} from "@/lib/rbac";
import { round2 } from "@/lib/accounting";

export async function GET(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return unauthorizedResponse();
  if (!canAccessPage(ctx, "reports") && !canAccessPage(ctx, "dashboard") && !canAccessPage(ctx, "items") && !canAccessPage(ctx, "accounts") && !canAccessPage(ctx, "stocktake")) {
    return forbiddenResponse();
  }

  const report = req.nextUrl.searchParams.get("report") || "daily"; // daily | sales_analysis | purchase_analysis | tax | inventory_value | pnl | cashflow_cogs | warehouse_movement | credit_invoices | checks_installments
  const fromParam = req.nextUrl.searchParams.get("from");
  const toParam = req.nextUrl.searchParams.get("to");
  const warehouseId = req.nextUrl.searchParams.get("warehouseId") || "all";
  const treasuryId = req.nextUrl.searchParams.get("treasuryId") || "all";
  const itemIdFilter = req.nextUrl.searchParams.get("itemId") || "all";
  const movementTypeFilter = req.nextUrl.searchParams.get("movementType") || "all";
  const groupBy = req.nextUrl.searchParams.get("groupBy") || "item"; // warehouse | item | category | account | sales_rep | cashier | payment_mode
  const valuationBasis = req.nextUrl.searchParams.get("basis") || "weighted_avg"; // weighted_avg | last_purchase
  const asOfDateParam = req.nextUrl.searchParams.get("asOfDate");

  const now = new Date();
  const defaultFrom =
    report === "daily"
      ? new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0)
      : new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0);
  const startDate = fromParam ? new Date(`${fromParam}T00:00:00`) : defaultFrom;
  const endDate = toParam ? new Date(`${toParam}T23:59:59`) : new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59);
  const showCosts = canViewCosts(ctx);

  // 0. Warehouse Stock Movement Report ("تقرير حركة مخزن")
  if (report === "warehouse_movement") {
    const [ledgerRows, allItems, allWhs, allUsers] = await Promise.all([
      db
        .select()
        .from(stockLedger)
        .where(and(gte(stockLedger.movementDate, startDate), lte(stockLedger.movementDate, endDate)))
        .orderBy(desc(stockLedger.movementDate))
        .limit(500),
      db.select({ id: items.id, nameAr: items.nameAr, barcode: items.barcode, itemNumber: items.itemNumber }).from(items),
      db.select().from(warehouses),
      db.select({ id: users.id, displayName: users.displayName }).from(users),
    ]);
    const itemMap = new Map(allItems.map((i) => [i.id, i]));
    const whMap = new Map(allWhs.map((w) => [w.id, w.name]));
    const userMap = new Map(allUsers.map((u) => [u.id, u.displayName]));

    const movements = ledgerRows
      .filter((l) => {
        if (!isWarehouseAllowed(ctx, l.warehouseId)) return false;
        if (warehouseId !== "all" && l.warehouseId !== warehouseId) return false;
        if (itemIdFilter !== "all" && l.itemId !== itemIdFilter) return false;
        if (movementTypeFilter !== "all" && l.movementType !== movementTypeFilter) return false;
        return true;
      })
      .map((l) => {
        const it = itemMap.get(l.itemId);
        return {
          id: l.id,
          movementDate: l.movementDate,
          movementType: l.movementType,
          itemId: l.itemId,
          itemNumber: it?.itemNumber ?? "",
          itemName: it?.nameAr || l.itemId,
          barcode: it?.barcode || "",
          warehouseName: whMap.get(l.warehouseId) || l.warehouseId,
          qtyIn: Number(l.qtyIn),
          qtyOut: Number(l.qtyOut),
          balanceAfter: Number(l.balanceAfter),
          unitCost: showCosts ? Number(l.unitCost) : undefined,
          notes: l.notes || "",
          userName: l.createdBy ? userMap.get(l.createdBy) || "—" : "—",
        };
      });

    const totalIn = round2(movements.reduce((s, m) => s + m.qtyIn, 0));
    const totalOut = round2(movements.reduce((s, m) => s + m.qtyOut, 0));
    return NextResponse.json({ movements, summary: { totalIn, totalOut, net: round2(totalIn - totalOut), count: movements.length } });
  }

  // 0b. System-wide Credit Invoices & Checks/Installments Follow-up ("متابعة سداد الفواتير الآجلة" / "الشيكات والأقساط")
  if (report === "credit_invoices" || report === "checks_installments") {
    const [allInvs, allAccs] = await Promise.all([
      db.select().from(invoices).orderBy(desc(invoices.invoiceDate)).limit(500),
      db.select({ id: accounts.id, name: accounts.name, phone: accounts.phone, accountType: accounts.accountType }).from(accounts),
    ]);
    const accMap = new Map(allAccs.map((a) => [a.id, a]));
    const rows = allInvs
      .filter((inv) => {
        if (inv.invoiceType === "quote") return false;
        const rem = Math.max(0, round2(Number(inv.total) - Number(inv.paidAmount ?? 0)));
        if (report === "credit_invoices") {
          return inv.paymentMode !== "cash" || rem > 0;
        }
        // checks_installments: look for partial/credit or notes referencing قسط/شيك
        return inv.paymentMode === "partial" || inv.paymentMode === "credit" || /قسط|شيك|install|check/i.test(inv.notes || "");
      })
      .map((inv) => {
        const acc = inv.accountId ? accMap.get(inv.accountId) : null;
        const total = Number(inv.total);
        const paid = Number(inv.paidAmount ?? 0);
        const rem = Math.max(0, round2(total - paid));
        return {
          id: inv.id,
          invoiceNumber: inv.invoiceNumber,
          invoiceType: inv.invoiceType,
          invoiceDate: inv.invoiceDate,
          accountId: inv.accountId,
          accountName: acc?.name || "نقدي / غير محدد",
          accountPhone: acc?.phone || "",
          paymentMode: inv.paymentMode,
          total,
          paidAmount: paid,
          remainingAmount: rem,
          notes: inv.notes || "",
        };
      });

    const totalRemaining = round2(rows.reduce((s, r) => s + r.remainingAmount, 0));
    const totalAmount = round2(rows.reduce((s, r) => s + r.total, 0));
    const totalPaid = round2(rows.reduce((s, r) => s + r.paidAmount, 0));
    return NextResponse.json({ rows, summary: { totalAmount, totalPaid, totalRemaining, count: rows.length } });
  }

  // 1. Warehouse Stock Valuation (Videos 1 & 13)
  if (report === "inventory_value") {
    const [allItems, allStocks, allCats, allWhs, ledgerRows] = await Promise.all([
      db.select().from(items).where(eq(items.isActive, true)),
      db.select().from(warehouseStock),
      db.select().from(categories),
      db.select().from(warehouses),
      asOfDateParam
        ? db.select().from(stockLedger).where(lte(stockLedger.movementDate, new Date(`${asOfDateParam}T23:59:59`)))
        : Promise.resolve([]),
    ]);

    const catMap = new Map(allCats.map((c) => [c.id, c.nameAr]));
    const qtyMap = new Map<string, number>();

    if (asOfDateParam) {
      for (const l of ledgerRows) {
        if (!isWarehouseAllowed(ctx, l.warehouseId)) continue;
        if (warehouseId !== "all" && l.warehouseId !== warehouseId) continue;
        qtyMap.set(l.itemId, (qtyMap.get(l.itemId) ?? 0) + Number(l.qtyIn) - Number(l.qtyOut));
      }
    } else {
      for (const s of allStocks) {
        if (!isWarehouseAllowed(ctx, s.warehouseId)) continue;
        if (warehouseId !== "all" && s.warehouseId !== warehouseId) continue;
        qtyMap.set(s.itemId, (qtyMap.get(s.itemId) ?? 0) + Number(s.quantity));
      }
    }

    let grandTotalBuy = 0;
    let grandTotalSell = 0;
    let grandTotalQty = 0;

    const rows = allItems
      .map((it) => {
        const qty = Math.max(0, qtyMap.get(it.id) ?? 0);
        const unitBuy =
          valuationBasis === "last_purchase" ? Number(it.lastPurchasePrice) : Number(it.weightedAvgCost);
        const unitSell = Number(it.defaultSellPrice);
        const totalBuy = round2(qty * unitBuy);
        const totalSell = round2(qty * unitSell);
        const expectedProfit = round2(totalSell - totalBuy);
        grandTotalQty += qty;
        grandTotalBuy = round2(grandTotalBuy + totalBuy);
        grandTotalSell = round2(grandTotalSell + totalSell);

        return {
          id: it.id,
          itemNumber: it.itemNumber,
          barcode: it.barcode,
          nameAr: it.nameAr,
          categoryName: it.categoryId ? catMap.get(it.categoryId) || "عام" : "عام",
          quantity: qty,
          unitSellPrice: unitSell,
          totalSell,
          unitBuyPrice: showCosts ? unitBuy : undefined,
          totalBuy: showCosts ? totalBuy : undefined,
          expectedProfit: showCosts ? expectedProfit : undefined,
        };
      })
      .filter((r) => r.quantity > 0);

    return NextResponse.json({
      rows,
      totals: {
        totalQty: grandTotalQty,
        totalSell: grandTotalSell,
        totalBuy: showCosts ? grandTotalBuy : undefined,
        expectedProfit: showCosts ? round2(grandTotalSell - grandTotalBuy) : undefined,
      },
      warehouses: allWhs.filter((w) => isWarehouseAllowed(ctx, w.id)),
    });
  }

  // Load period invoices + lines + treasuries + vouchers
  const [invRows, lineRows, itemRows, catRows, whRows, accRows, userRows, trRows, ttRows, voucherRows, expCats] =
    await Promise.all([
      db
        .select()
        .from(invoices)
        .where(and(gte(invoices.invoiceDate, startDate), lte(invoices.invoiceDate, endDate)))
        .orderBy(desc(invoices.invoiceDate)),
      db.select().from(invoiceItems),
      db.select().from(items),
      db.select().from(categories),
      db.select().from(warehouses),
      db.select({ id: accounts.id, name: accounts.name }).from(accounts),
      db.select({ id: users.id, displayName: users.displayName }).from(users),
      db.select().from(treasuries),
      db.select().from(treasuryTransactions),
      db
        .select()
        .from(vouchers)
        .where(and(gte(vouchers.voucherDate, startDate), lte(vouchers.voucherDate, endDate))),
      db.select().from(expenseCategories),
    ]);

  const itemMap = new Map(itemRows.map((i) => [i.id, i]));
  const catMap = new Map(catRows.map((c) => [c.id, c.nameAr]));
  const whMap = new Map(whRows.map((w) => [w.id, w.name]));
  const accMap = new Map(accRows.map((a) => [a.id, a.name]));
  const userMap = new Map(userRows.map((u) => [u.id, u.displayName]));
  const expCatMap = new Map(expCats.map((c) => [c.id, c]));

  const scopedInvoices = invRows.filter((inv) => {
    if (!isWarehouseAllowed(ctx, inv.warehouseId)) return false;
    if (warehouseId !== "all" && inv.warehouseId !== warehouseId) return false;
    if (treasuryId !== "all" && inv.treasuryId !== treasuryId) return false;
    if (inv.treasuryId && !isTreasuryAllowed(ctx, inv.treasuryId)) return false;
    return true;
  });

  const invMap = new Map(scopedInvoices.map((i) => [i.id, i]));
  const scopedLines = lineRows.filter((l) => invMap.has(l.invoiceId));

  // 2. Daily Movement Report (Video 7)
  if (report === "daily") {
    const types = ["sale", "sale_return", "purchase", "purchase_return"] as const;
    const summaryByType: Record<
      string,
      { count: number; total: number; cashTotal: number; creditTotal: number }
    > = {};
    for (const t of types) summaryByType[t] = { count: 0, total: 0, cashTotal: 0, creditTotal: 0 };

    for (const inv of scopedInvoices) {
      const bucket = summaryByType[inv.invoiceType];
      if (!bucket) continue;
      bucket.count++;
      bucket.total = round2(bucket.total + Number(inv.total));
      bucket.cashTotal = round2(bucket.cashTotal + Number(inv.paidAmount));
      bucket.creditTotal = round2(bucket.creditTotal + Math.max(0, Number(inv.total) - Number(inv.paidAmount)));
    }

    const allowedTrIds = new Set(
      trRows
        .filter((t) => isTreasuryAllowed(ctx, t.id) && (treasuryId === "all" || t.id === treasuryId))
        .map((t) => t.id)
    );

    let previousTreasuryBalance = trRows
      .filter((t) => allowedTrIds.has(t.id))
      .reduce((s, t) => s + Number(t.openingBalance), 0);
    let treasuryIn = 0;
    let treasuryOut = 0;

    for (const tx of ttRows) {
      if (!allowedTrIds.has(tx.treasuryId)) continue;
      const dt = new Date(tx.txDate);
      if (dt < startDate) {
        previousTreasuryBalance = round2(previousTreasuryBalance + Number(tx.amountIn) - Number(tx.amountOut));
      } else if (dt <= endDate) {
        treasuryIn = round2(treasuryIn + Number(tx.amountIn));
        treasuryOut = round2(treasuryOut + Number(tx.amountOut));
      }
    }

    const [stCount, adjCount] = await Promise.all([
      db.select().from(stocktakes).where(and(gte(stocktakes.stocktakeDate, startDate), lte(stocktakes.stocktakeDate, endDate))),
      db.select().from(stockAdjustments).where(and(gte(stockAdjustments.adjustmentDate, startDate), lte(stockAdjustments.adjustmentDate, endDate))),
    ]);

    const itemDetails = scopedLines.map((l) => {
      const inv = invMap.get(l.invoiceId)!;
      const it = itemMap.get(l.itemId);
      return {
        id: l.id,
        invoiceId: inv.id,
        invoiceDate: inv.invoiceDate,
        invoiceType: inv.invoiceType,
        invoiceNumber: inv.invoiceNumber,
        referenceNo: inv.referenceNo,
        warehouseName: whMap.get(inv.warehouseId) || "",
        itemName: it?.nameAr || l.itemId,
        quantity: Number(l.quantity),
        unitPrice: Number(l.unitPrice),
        allocatedDiscount: round2(Number(l.itemDiscountAmount) + Number(l.allocatedInvoiceDiscount)),
        allocatedExtra: Number(l.allocatedInvoiceExtra),
        lineSubtotal: Number(l.lineSubtotal),
        lineFinal: Number(l.lineFinal),
        lineTotalCost: showCosts ? Number(l.lineTotalCost) : undefined,
        lineProfit: showCosts ? Number(l.lineProfit) : undefined,
      };
    });

    return NextResponse.json({
      summaryByType,
      stocktakesCount: stCount.length,
      adjustmentsCount: adjCount.length,
      treasurySummary: {
        previousBalance: round2(previousTreasuryBalance),
        totalIn: treasuryIn,
        totalOut: treasuryOut,
        netDay: round2(treasuryIn - treasuryOut),
        finalBalance: round2(previousTreasuryBalance + treasuryIn - treasuryOut),
      },
      itemDetails,
    });
  }

  // 3. Sales & Purchase Analysis Reports (Screenshot 5 + Video 4)
  if (report === "sales_analysis" || report === "purchase_analysis") {
    const isPurchase = report === "purchase_analysis";
    const mainType = isPurchase ? "purchase" : "sale";
    const retType = isPurchase ? "purchase_return" : "sale_return";
    const groups = new Map<
      string,
      {
        key: string;
        label: string;
        invoiceIds: Set<string>;
        qtySold: number;
        qtyReturned: number;
        discountTotal: number;
        salesTotal: number;
        returnsTotal: number;
        costTotal: number;
        profitTotal: number;
      }
    >();

    for (const l of scopedLines) {
      const inv = invMap.get(l.invoiceId)!;
      if (inv.invoiceType !== mainType && inv.invoiceType !== retType) continue;
      const it = itemMap.get(l.itemId);

      let key = "";
      let label = "";
      if (groupBy === "warehouse") {
        key = inv.warehouseId;
        label = whMap.get(inv.warehouseId) || inv.warehouseId;
      } else if (groupBy === "category") {
        key = it?.categoryId || "uncat";
        label = it?.categoryId ? catMap.get(it.categoryId) || "عام" : "عام";
      } else if (groupBy === "account") {
        key = inv.accountId || "cash";
        label = inv.accountId ? accMap.get(inv.accountId) || (isPurchase ? "مورد" : "عميل") : "نقدي مباشر";
      } else if (groupBy === "sales_rep") {
        key = inv.salesRepId || "none";
        label = inv.salesRepId ? userMap.get(inv.salesRepId) || inv.salesRepId : "مباشر";
      } else if (groupBy === "cashier") {
        key = inv.cashierUserId || "none";
        label = inv.cashierUserId ? userMap.get(inv.cashierUserId) || inv.cashierUserId : "—";
      } else if (groupBy === "payment_mode") {
        key = inv.paymentMode;
        label = inv.paymentMode === "cash" ? "نقدي" : inv.paymentMode === "credit" ? "آجل" : "دفع جزئي";
      } else {
        key = l.itemId;
        label = it?.nameAr || l.itemId;
      }

      const g = groups.get(key) ?? {
        key,
        label,
        invoiceIds: new Set<string>(),
        qtySold: 0,
        qtyReturned: 0,
        discountTotal: 0,
        salesTotal: 0,
        returnsTotal: 0,
        costTotal: 0,
        profitTotal: 0,
      };
      g.invoiceIds.add(inv.id);

      const q = Number(l.quantity);
      const disc = Number(l.itemDiscountAmount) + Number(l.allocatedInvoiceDiscount);
      const fin = Number(l.lineFinal);
      const cost = Number(l.lineTotalCost);
      const prof = Number(l.lineProfit);

      if (inv.invoiceType === mainType) {
        g.qtySold += q;
        g.discountTotal = round2(g.discountTotal + disc);
        g.salesTotal = round2(g.salesTotal + fin);
        g.costTotal = round2(g.costTotal + cost);
        g.profitTotal = round2(g.profitTotal + prof);
      } else {
        g.qtyReturned += q;
        g.returnsTotal = round2(g.returnsTotal + fin);
        g.costTotal = round2(g.costTotal - cost);
        g.profitTotal = round2(g.profitTotal + prof);
      }
      groups.set(key, g);
    }

    const rows = Array.from(groups.values()).map((g) => ({
      key: g.key,
      label: g.label,
      invoiceCount: g.invoiceIds.size,
      qtySold: g.qtySold,
      qtyReturned: g.qtyReturned,
      netQty: g.qtySold - g.qtyReturned,
      discountTotal: g.discountTotal,
      salesTotal: g.salesTotal,
      returnsTotal: g.returnsTotal,
      netSales: round2(g.salesTotal - g.returnsTotal),
      costTotal: showCosts ? g.costTotal : undefined,
      profitTotal: showCosts && !isPurchase ? g.profitTotal : undefined,
    }));

    return NextResponse.json({ rows });
  }

  // 3b. Tax Report (Screenshot 5: تقرير الضريبة)
  if (report === "tax") {
    let outputSalesTax = 0;
    let outputReturnTax = 0;
    let inputPurchaseTax = 0;
    let inputReturnTax = 0;
    const taxRows = [];
    for (const inv of scopedInvoices) {
      const tx = Number(inv.taxAmount || 0);
      if (inv.invoiceType === "sale") outputSalesTax = round2(outputSalesTax + tx);
      else if (inv.invoiceType === "sale_return") outputReturnTax = round2(outputReturnTax + tx);
      else if (inv.invoiceType === "purchase") inputPurchaseTax = round2(inputPurchaseTax + tx);
      else if (inv.invoiceType === "purchase_return") inputReturnTax = round2(inputReturnTax + tx);

      if (tx > 0) {
        taxRows.push({
          id: inv.id,
          invoiceNumber: inv.invoiceNumber,
          invoiceType: inv.invoiceType,
          invoiceDate: inv.invoiceDate,
          accountName: inv.accountId ? accMap.get(inv.accountId) || "نقدي" : "نقدي",
          subtotal: Number(inv.subtotal),
          taxAmount: tx,
          total: Number(inv.total),
        });
      }
    }
    const netOutputTax = round2(outputSalesTax - outputReturnTax);
    const netInputTax = round2(inputPurchaseTax - inputReturnTax);
    return NextResponse.json({
      taxSummary: {
        outputSalesTax,
        outputReturnTax,
        netOutputTax,
        inputPurchaseTax,
        inputReturnTax,
        netInputTax,
        netPayableTax: round2(netOutputTax - netInputTax),
      },
      taxRows,
    });
  }

  // 4. Profit & Loss Report (Video 8) + Cash Flow & Monthly COGS Incline Chart (Voice 1)
  if (report === "pnl" || report === "cashflow_cogs" || report === "overview") {
    if (!showCosts && report !== "overview") {
      return forbiddenResponse("تقارير الأرباح والتكاليف متاحة لأصحاب صلاحية التكاليف فقط");
    }

    let grossSales = 0;
    let salesReturns = 0;
    let salesCost = 0;
    let returnsCost = 0;

    for (const inv of scopedInvoices) {
      if (inv.invoiceType === "sale") {
        grossSales = round2(grossSales + Number(inv.total));
        salesCost = round2(salesCost + Number(inv.totalCost));
      } else if (inv.invoiceType === "sale_return") {
        salesReturns = round2(salesReturns + Number(inv.total));
        returnsCost = round2(returnsCost + Number(inv.totalCost));
      }
    }

    const netSales = round2(grossSales - salesReturns);
    const netCogs = round2(salesCost - returnsCost);
    const grossProfit = round2(netSales - netCogs);

    let otherRevenue = 0;
    let operatingExpenses = 0;
    let shippingExpenses = 0;
    let sponsorExpenses = 0;
    let adminExpenses = 0;
    const expenseBreakdown: Record<string, { name: string; costGroup: string; amount: number }> = {};

    for (const v of voucherRows) {
      if (v.targetKind !== "category" || !v.categoryId) continue;
      const cat = expCatMap.get(v.categoryId);
      const amt = Number(v.amount);
      if (v.voucherType === "receipt") {
        otherRevenue = round2(otherRevenue + amt);
      } else {
        const grp = cat?.costGroup || "operating";
        if (grp === "shipping") shippingExpenses = round2(shippingExpenses + amt);
        else if (grp === "sponsor") sponsorExpenses = round2(sponsorExpenses + amt);
        else if (grp === "admin") adminExpenses = round2(adminExpenses + amt);
        else operatingExpenses = round2(operatingExpenses + amt);

        const cur = expenseBreakdown[v.categoryId] ?? { name: cat?.name || "مصروف", costGroup: grp, amount: 0 };
        cur.amount = round2(cur.amount + amt);
        expenseBreakdown[v.categoryId] = cur;
      }
    }

    const totalExpenses = round2(operatingExpenses + shippingExpenses + sponsorExpenses + adminExpenses);
    const netProfit = round2(grossProfit + otherRevenue - totalExpenses);

    // Monthly COGS comparison over last 6 months (Voice 1: Incline Chart + Table)
    const sixMonthsAgo = new Date(now.getFullYear(), now.getMonth() - 5, 1);
    const [histInvoices, histVouchers, activeBatches] = await Promise.all([
      db.select().from(invoices).where(gte(invoices.invoiceDate, sixMonthsAgo)),
      db.select().from(vouchers).where(gte(vouchers.voucherDate, sixMonthsAgo)),
      db.select().from(stockBatches).orderBy(desc(stockBatches.receivedAt)).limit(200),
    ]);

    const monthlyMap = new Map<
      string,
      { month: string; directCogs: number; shippingAndSponsor: number; operatingExpenses: number; loadedCogs: number; salesRevenue: number }
    >();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      monthlyMap.set(k, { month: k, directCogs: 0, shippingAndSponsor: 0, operatingExpenses: 0, loadedCogs: 0, salesRevenue: 0 });
    }

    for (const inv of histInvoices) {
      const d = new Date(inv.invoiceDate);
      const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      const row = monthlyMap.get(k);
      if (!row) continue;
      if (inv.invoiceType === "sale") {
        row.directCogs = round2(row.directCogs + Number(inv.totalCost));
        row.salesRevenue = round2(row.salesRevenue + Number(inv.total));
      } else if (inv.invoiceType === "sale_return") {
        row.directCogs = round2(row.directCogs - Number(inv.totalCost));
        row.salesRevenue = round2(row.salesRevenue - Number(inv.total));
      }
    }

    for (const v of histVouchers) {
      if (v.voucherType !== "payment" || v.targetKind !== "category" || !v.categoryId) continue;
      const d = new Date(v.voucherDate);
      const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      const row = monthlyMap.get(k);
      if (!row) continue;
      const cat = expCatMap.get(v.categoryId);
      const amt = Number(v.amount);
      if (cat?.costGroup === "shipping" || cat?.costGroup === "sponsor") {
        row.shippingAndSponsor = round2(row.shippingAndSponsor + amt);
      } else {
        row.operatingExpenses = round2(row.operatingExpenses + amt);
      }
    }

    for (const row of monthlyMap.values()) {
      row.loadedCogs = round2(row.directCogs + row.shippingAndSponsor + row.operatingExpenses);
    }

    const batchesWithAging = activeBatches.map((b) => {
      const it = itemMap.get(b.itemId);
      const agingDays = Math.max(0, Math.floor((now.getTime() - new Date(b.receivedAt).getTime()) / 86400_000));
      const totalCost = Number(b.totalCost);
      const rev = Number(b.revenueCollected);
      const recoveryPct = totalCost > 0 ? Math.min(100, Math.round((rev / totalCost) * 1000) / 10) : 100;
      return {
        id: b.id,
        itemId: b.itemId,
        itemName: it?.nameAr || b.itemId,
        barcode: it?.barcode || "",
        regularSellPrice: Number(it?.defaultSellPrice || 0),
        sourceType: b.sourceType,
        receivedAt: b.receivedAt,
        agingDays,
        initialQty: Number(b.initialQty),
        remainingQty: Number(b.remainingQty),
        soldQty: Number(b.soldQty),
        unitCost: Number(b.unitCost),
        totalCost,
        revenueCollected: rev,
        recoveryPct,
        isBreakEvenReached: rev >= totalCost,
        breakEvenReachedAt: b.breakEvenReachedAt,
      };
    });

    return NextResponse.json({
      pnl: {
        grossSales,
        salesReturns,
        netSales,
        salesCost,
        returnsCost,
        netCogs,
        grossProfit,
        otherRevenue,
        operatingExpenses,
        shippingExpenses,
        sponsorExpenses,
        adminExpenses,
        totalExpenses,
        netProfit,
        expenseBreakdown: Object.values(expenseBreakdown),
      },
      monthlyCogs: Array.from(monthlyMap.values()),
      batches: batchesWithAging,
    });
  }

  return NextResponse.json({ error: "نوع التقرير غير معروف" }, { status: 400 });
}
