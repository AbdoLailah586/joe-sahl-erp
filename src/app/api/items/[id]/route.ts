import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq, gte, lt, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  items,
  itemPrices,
  warehouseStock,
  stockLedger,
  stockBatches,
  itemPriceHistory,
  itemDamageComplaints,
  categories,
  units,
  accounts,
} from "@/db/schema";
import { getAuthContext } from "@/lib/auth";
import {
  canAccessPage,
  canViewCosts,
  forbiddenResponse,
  stripRestrictedColumns,
  unauthorizedResponse,
} from "@/lib/rbac";

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const ctx = await getAuthContext();
  if (!ctx) return unauthorizedResponse();
  if (!canAccessPage(ctx, "item_intel") && !canAccessPage(ctx, "items")) {
    return forbiddenResponse();
  }

  const { id } = await context.params;
  const period = req.nextUrl.searchParams.get("period") || "all"; // month | all | custom
  const fromParam = req.nextUrl.searchParams.get("from");
  const toParam = req.nextUrl.searchParams.get("to");

  const itemRows = await db.select().from(items).where(eq(items.id, id)).limit(1);
  const item = itemRows[0];
  if (!item) return NextResponse.json({ error: "الصنف غير موجود" }, { status: 404 });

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

  const [catRow, unitRow, prices, stocks, allMovements, batches, priceHist, damageRows, allAccounts] =
    await Promise.all([
      item.categoryId ? db.select().from(categories).where(eq(categories.id, item.categoryId)).limit(1) : Promise.resolve([]),
      item.unitId ? db.select().from(units).where(eq(units.id, item.unitId)).limit(1) : Promise.resolve([]),
      db.select().from(itemPrices).where(eq(itemPrices.itemId, id)),
      db.select().from(warehouseStock).where(eq(warehouseStock.itemId, id)),
      db.select().from(stockLedger).where(eq(stockLedger.itemId, id)).orderBy(stockLedger.movementDate, stockLedger.createdAt),
      db.select().from(stockBatches).where(eq(stockBatches.itemId, id)).orderBy(desc(stockBatches.receivedAt)),
      db.select().from(itemPriceHistory).where(eq(itemPriceHistory.itemId, id)).orderBy(desc(itemPriceHistory.createdAt)),
      db.select().from(itemDamageComplaints).where(eq(itemDamageComplaints.itemId, id)).orderBy(desc(itemDamageComplaints.createdAt)),
      db.select({ id: accounts.id, name: accounts.name }).from(accounts),
    ]);

  const accMap = new Map(allAccounts.map((a) => [a.id, a.name]));
  const showCosts = canViewCosts(ctx);

  // Prior balance before fromDate (Sahl Video 3 "رصيد سابق")
  let priorQty = 0;
  const filteredMovements = [];
  for (const m of allMovements) {
    const dt = new Date(m.movementDate);
    if (fromDate && dt < fromDate) {
      priorQty += Number(m.qtyIn) - Number(m.qtyOut);
      continue;
    }
    if (toDate && dt > toDate) continue;
    filteredMovements.push({
      id: m.id,
      movementType: m.movementType,
      refType: m.refType,
      refId: m.refId,
      refNumber: m.refNumber,
      accountName: m.accountId ? accMap.get(m.accountId) || "" : "",
      qtyIn: Number(m.qtyIn),
      qtyOut: Number(m.qtyOut),
      balanceAfter: Number(m.balanceAfter),
      unitSellPrice: Number(m.unitSellPrice),
      totalSell: Number(m.totalSell),
      unitCost: showCosts ? Number(m.unitCost) : undefined,
      totalCost: showCosts ? Number(m.totalCost) : undefined,
      profit: showCosts ? Number(m.profit) : undefined,
      notes: m.notes,
      movementDate: m.movementDate,
    });
  }

  // Product Decision Intelligence calculations (Voice 1 & Voice 2)
  const totalQty = stocks.reduce((s, w) => s + Number(w.quantity || 0), 0);
  const totalReserved = stocks.reduce((s, w) => s + Number(w.reservedQuantity || 0), 0);

  const thirtyDaysAgo = new Date(now.getTime() - 30 * 86400_000);
  let soldLast30 = 0;
  let totalSoldAllTime = 0;
  let totalReturnedAllTime = 0;
  let totalRevenueAllTime = 0;
  let totalProfitAllTime = 0;

  for (const m of allMovements) {
    if (m.movementType === "sale" || m.movementType === "online_sale") {
      const q = Number(m.qtyOut);
      totalSoldAllTime += q;
      totalRevenueAllTime += Number(m.totalSell);
      totalProfitAllTime += Number(m.profit);
      if (new Date(m.movementDate) >= thirtyDaysAgo) soldLast30 += q;
    } else if (m.movementType === "sale_return" || m.movementType === "online_return") {
      totalReturnedAllTime += Number(m.qtyIn);
    }
  }

  const totalDamagedQty = damageRows
    .filter((d) => d.entryType === "damage")
    .reduce((s, d) => s + Number(d.quantity), 0);
  const complaintsCount = damageRows.filter((d) => d.entryType === "complaint").length;
  const totalDamageLoss = damageRows.reduce((s, d) => s + Number(d.costLoss || 0), 0);

  const dailyVelocity = soldLast30 / 30;
  const daysOfStockLeft = dailyVelocity > 0 ? Math.round(totalQty / dailyVelocity) : null;
  const returnRatePct = totalSoldAllTime > 0 ? Math.round((totalReturnedAllTime / totalSoldAllTime) * 1000) / 10 : 0;
  const damageRatePct =
    totalSoldAllTime + totalQty > 0
      ? Math.round((totalDamagedQty / (totalSoldAllTime + totalQty)) * 1000) / 10
      : 0;

  const totalInvestedCost = batches.reduce((s, b) => s + Number(b.totalCost), 0);
  const totalBatchRevenue = batches.reduce((s, b) => s + Number(b.revenueCollected), 0);
  const capitalRecoveryPct =
    totalInvestedCost > 0 ? Math.round(Math.min(100, (totalBatchRevenue / totalInvestedCost) * 100) * 10) / 10 : 100;

  const oldestActiveBatch = [...batches].reverse().find((b) => Number(b.remainingQty) > 0);
  const agingDays = oldestActiveBatch
    ? Math.max(0, Math.floor((now.getTime() - new Date(oldestActiveBatch.receivedAt).getTime()) / 86400_000))
    : 0;

  // Smart Decision Recommendation
  const recommendations: { level: "success" | "warning" | "danger" | "info"; title: string; detail: string }[] = [];
  if (totalQty <= Number(item.reorderPoint)) {
    recommendations.push({
      level: "danger",
      title: "إعادة طلب عاجلة (تحت حد الأمان)",
      detail: `الرصيد الحالي (${totalQty}) وصل أو أقل من حد الطلب (${item.reorderPoint}). يُنصح بإصدار فاتورة شراء فوراً.`,
    });
  }
  if (capitalRecoveryPct >= 100 && totalQty > 0) {
    recommendations.push({
      level: "success",
      title: "رأس المال مسترد بالكامل (100%)",
      detail: `المبيعات غطت التكلفة بالكامل، والـ ${totalQty} قطعة المتبقية تمثل ربحاً صافياً — يمكنك عمل عرض خصم قوي عليها بأمان.`,
    });
  }
  if (agingDays > 45 && totalQty > 0) {
    recommendations.push({
      level: "warning",
      title: `مخزون بطيء الحركة (${agingDays} يوم في المخزن)`,
      detail: "مرت مدة طويلة على أقدم دفعة متبقية؛ استخدم محاكي العروض لتسريع تسييل رأس المال.",
    });
  }
  if (returnRatePct >= 10 || damageRatePct >= 5) {
    recommendations.push({
      level: "warning",
      title: "معدل مرتجع أو إهلاك مرتفع",
      detail: `نسبة المرتجعات ${returnRatePct}% ونسبة الإهلاك ${damageRatePct}% — يُنصح بمراجعة جودة المورد أو طريقة التخزين.`,
    });
  }
  if (recommendations.length === 0) {
    recommendations.push({
      level: "info",
      title: "أداء مستقر ومتوازن",
      detail: "الصنف يتحرك بشكل طبيعي دون مخاطر تلف أو تكدس.",
    });
  }

  const itemSummary: Record<string, unknown> = {
    id: item.id,
    itemNumber: item.itemNumber,
    code: item.code,
    barcode: item.barcode,
    nameAr: item.nameAr,
    nameEn: item.nameEn,
    categoryName: catRow[0]?.nameAr || "عام",
    unitName: unitRow[0]?.nameAr || "قطعة",
    brand: item.brand,
    specsText: item.specsText,
    imageUrl: item.imageUrl,
    joeStoreProductId: item.joeStoreProductId,
    defaultSellPrice: Number(item.defaultSellPrice),
    minSellPrice: Number(item.minSellPrice),
    defaultDiscountPct: Number(item.defaultDiscountPct),
    reorderPoint: Number(item.reorderPoint),
    totalQty,
    totalReserved,
    tierPrices: Object.fromEntries(prices.map((p) => [p.tierId, Number(p.price)])),
  };

  if (showCosts) {
    itemSummary.weightedAvgCost = Number(item.weightedAvgCost);
    itemSummary.lastPurchasePrice = Number(item.lastPurchasePrice);
    itemSummary.lastPurchaseNetPrice = Number(item.lastPurchaseNetPrice);
    itemSummary.lastPurchaseAt = item.lastPurchaseAt;
  }

  return NextResponse.json({
    item: itemSummary,
    priorQty,
    movements: filteredMovements,
    batches: showCosts
      ? batches.map((b) => ({
          id: b.id,
          sourceType: b.sourceType,
          receivedAt: b.receivedAt,
          initialQty: Number(b.initialQty),
          remainingQty: Number(b.remainingQty),
          soldQty: Number(b.soldQty),
          unitCost: Number(b.unitCost),
          totalCost: Number(b.totalCost),
          revenueCollected: Number(b.revenueCollected),
          breakEvenReachedAt: b.breakEvenReachedAt,
        }))
      : [],
    priceHistory: showCosts ? priceHist : priceHist.filter((h) => h.fieldChanged === "sell_price"),
    damageAndComplaints: damageRows,
    intelligence: {
      soldLast30,
      dailyVelocity: Math.round(dailyVelocity * 100) / 100,
      daysOfStockLeft,
      totalSoldAllTime,
      totalReturnedAllTime,
      returnRatePct,
      totalDamagedQty,
      damageRatePct,
      complaintsCount,
      agingDays,
      totalRevenueAllTime,
      totalProfitAllTime: showCosts ? totalProfitAllTime : undefined,
      totalDamageLoss: showCosts ? totalDamageLoss : undefined,
      totalInvestedCost: showCosts ? totalInvestedCost : undefined,
      totalBatchRevenue: showCosts ? totalBatchRevenue : undefined,
      capitalRecoveryPct: showCosts ? capitalRecoveryPct : undefined,
      recommendations,
    },
  });
}
