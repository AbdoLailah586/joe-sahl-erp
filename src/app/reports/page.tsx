"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AppShell } from "@/components/AppShell";
import { useErp } from "@/context/ErpContext";
import { TrendingUp, Download } from "lucide-react";

export default function ReportsPage() {
  const { bootstrap, canAction, canTab, fmtCurrency, fmtQty, fmtDate, fmtDateTime } = useErp();
  const warehouses = bootstrap?.warehouses || [];
  const showCosts = canAction("items.view_cost");

  const [tab, setTab] = useState<"daily" | "sales_analysis" | "inventory_value" | "pnl" | "cashflow_cogs">("daily");
  const [fromDate, setFromDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [toDate, setToDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [warehouseId, setWarehouseId] = useState("all");
  const [groupBy, setGroupBy] = useState("item");
  const [basis, setBasis] = useState<"weighted_avg" | "last_purchase">("weighted_avg");
  const [asOfDate, setAsOfDate] = useState("");
  const [data, setData] = useState<Record<string, unknown> | null>(null);

  const loadReport = useCallback(async () => {
    const qs = new URLSearchParams({
      report: tab,
      from: fromDate,
      to: toDate,
      warehouseId,
      groupBy,
      basis,
    });
    if (asOfDate) qs.set("asOfDate", asOfDate);
    const res = await fetch(`/api/reports?${qs.toString()}`, { cache: "no-store" });
    if (res.ok) setData(await res.json());
  }, [tab, fromDate, toDate, warehouseId, groupBy, basis, asOfDate]);

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  const pnl = (data?.pnl as Record<string, unknown>) || null;
  const monthlyCogs = (data?.monthlyCogs as Array<{ month: string; directCogs: number; shippingAndSponsor: number; operatingExpenses: number; loadedCogs: number; salesRevenue: number }>) || [];
  const batches = (data?.batches as Array<Record<string, unknown>>) || [];
  const maxChartVal = Math.max(1, ...monthlyCogs.map((m) => Math.max(m.loadedCogs, m.salesRevenue)));

  return (
    <AppShell pageKey="reports" title="التقارير المحاسبية والمالية و COGS">
      <div className="space-y-4 text-xs">
        <div className="flex flex-wrap gap-2">
          {canTab("reports", "daily") && (
            <button onClick={() => setTab("daily")} className={`px-3.5 py-2 rounded-xl font-bold ${tab === "daily" ? "bg-blue-700 text-white" : "bg-white border"}`}>
              تقرير الحركة اليومية
            </button>
          )}
          {canTab("reports", "sales_analysis") && (
            <button onClick={() => setTab("sales_analysis")} className={`px-3.5 py-2 rounded-xl font-bold ${tab === "sales_analysis" ? "bg-blue-700 text-white" : "bg-white border"}`}>
              تحليل المبيعات
            </button>
          )}
          {canTab("reports", "inventory_value") && (
            <button onClick={() => setTab("inventory_value")} className={`px-3.5 py-2 rounded-xl font-bold ${tab === "inventory_value" ? "bg-blue-700 text-white" : "bg-white border"}`}>
              بضاعة المخزن (المتوسط / آخر شراء)
            </button>
          )}
          {showCosts && canTab("reports", "pnl") && (
            <button onClick={() => setTab("pnl")} className={`px-3.5 py-2 rounded-xl font-bold ${tab === "pnl" ? "bg-emerald-700 text-white" : "bg-white border"}`}>
              الأرباح والخسائر (P&L)
            </button>
          )}
          {showCosts && canTab("reports", "cashflow_cogs") && (
            <button onClick={() => setTab("cashflow_cogs")} className={`px-3.5 py-2 rounded-xl font-bold ${tab === "cashflow_cogs" ? "bg-purple-700 text-white" : "bg-white border"}`}>
              الكاش فلو ونقطة التعادل ومخطط COGS
            </button>
          )}
        </div>

        {/* Filter Bar */}
        <div className="bg-white p-3 rounded-2xl border border-slate-200 flex flex-wrap gap-2 items-end">
          {tab !== "inventory_value" ? (
            <>
              <div>
                <label className="block font-bold mb-1">من</label>
                <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="rounded-xl border px-2.5 py-1.5" />
              </div>
              <div>
                <label className="block font-bold mb-1">إلى</label>
                <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="rounded-xl border px-2.5 py-1.5" />
              </div>
            </>
          ) : (
            <>
              <div>
                <label className="block font-bold mb-1">تقييم بسعر</label>
                <select value={basis} onChange={(e) => setBasis(e.target.value as "weighted_avg" | "last_purchase")} className="rounded-xl border px-2.5 py-1.5 font-bold">
                  <option value="weighted_avg">متوسط سعر الشراء (الأدق)</option>
                  <option value="last_purchase">آخر سعر شراء (بسعر السوق)</option>
                </select>
              </div>
              <div>
                <label className="block font-bold mb-1">تقييم بتاريخ تاريخي (اختياري)</label>
                <input type="date" value={asOfDate} onChange={(e) => setAsOfDate(e.target.value)} className="rounded-xl border px-2.5 py-1.5" />
              </div>
            </>
          )}
          <div>
            <label className="block font-bold mb-1">المخزن</label>
            <select value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)} className="rounded-xl border px-2.5 py-1.5">
              <option value="all">كل المخازن</option>
              {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
          </div>
          {tab === "sales_analysis" && (
            <div>
              <label className="block font-bold mb-1">تحليل حسب</label>
              <select value={groupBy} onChange={(e) => setGroupBy(e.target.value)} className="rounded-xl border px-2.5 py-1.5 font-bold">
                <option value="item">الصنف</option>
                <option value="category">التصنيف</option>
                <option value="warehouse">المخزن</option>
                <option value="account">العميل</option>
                <option value="sales_rep">مندوب البيع / البائع</option>
                <option value="cashier">المستخدم / الكاشير</option>
                <option value="payment_mode">طريقة السداد</option>
              </select>
            </div>
          )}
          <button onClick={() => void loadReport()} className="px-4 py-1.5 rounded-xl bg-blue-700 text-white font-bold">
            عرض التقرير
          </button>
        </div>

        {/* 1. Daily Movement Report (Video 7) */}
        {tab === "daily" && data && Boolean(data.summaryByType) && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
              {[
                { key: "sale", label: "المبيعات" },
                { key: "sale_return", label: "مرتجع البيع" },
                { key: "purchase", label: "المشتريات" },
                { key: "purchase_return", label: "مرتجع الشراء" },
              ].map((b) => {
                const s = (data.summaryByType as Record<string, { count: number; total: number; cashTotal: number; creditTotal: number }>)[b.key];
                return (
                  <div key={b.key} className="bg-white p-3.5 rounded-2xl border border-slate-200 space-y-1">
                    <div className="font-extrabold text-slate-800">{b.label} ({s?.count || 0})</div>
                    <div className="text-base font-extrabold text-blue-800">{fmtCurrency(s?.total || 0)}</div>
                    <div className="text-[11px] text-slate-500">نقدي: {fmtCurrency(s?.cashTotal || 0)} | آجل: {fmtCurrency(s?.creditTotal || 0)}</div>
                  </div>
                );
              })}
              {Boolean(data.treasurySummary) && (
                <div className="bg-cyan-50 p-3.5 rounded-2xl border border-cyan-200 space-y-1">
                  <div className="font-extrabold text-cyan-950">صافي الخزينة النهائي</div>
                  <div className="text-base font-extrabold text-cyan-800">
                    {fmtCurrency(Number((data.treasurySummary as Record<string, number>).finalBalance))}
                  </div>
                  <div className="text-[11px] text-cyan-700">
                    صافي اليوم: {fmtCurrency(Number((data.treasurySummary as Record<string, number>).netDay))}
                  </div>
                </div>
              )}
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
              <table className="w-full text-right">
                <thead className="bg-slate-50 border-b font-bold">
                  <tr>
                    <th className="p-2">التاريخ</th>
                    <th className="p-2">النوع</th>
                    <th className="p-2">الفاتورة</th>
                    <th className="p-2">الصنف</th>
                    <th className="p-2">الكمية</th>
                    <th className="p-2">النهائي</th>
                    {showCosts && <th className="p-2">الربح</th>}
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {((data.itemDetails as Array<Record<string, unknown>>) || []).map((l) => (
                    <tr key={String(l.id)}>
                      <td className="p-2">{fmtDateTime(String(l.invoiceDate))}</td>
                      <td className="p-2">{String(l.invoiceType)}</td>
                      <td className="p-2 font-bold">#{String(l.invoiceNumber)}</td>
                      <td className="p-2 font-bold">{String(l.itemName)}</td>
                      <td className="p-2">{fmtQty(Number(l.quantity))}</td>
                      <td className="p-2 font-bold">{fmtCurrency(Number(l.lineFinal))}</td>
                      {showCosts && <td className="p-2 text-emerald-700 font-bold">{fmtCurrency(Number(l.lineProfit))}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 2. Sales Analysis (Video 4) */}
        {tab === "sales_analysis" && data && Boolean(data.rows) && (
          <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-right">
              <thead className="bg-slate-50 border-b font-bold">
                <tr>
                  <th className="p-2.5">البند</th>
                  <th className="p-2.5">الفواتير</th>
                  <th className="p-2.5">الكمية المباعة</th>
                  <th className="p-2.5">المرتجع</th>
                  <th className="p-2.5">الخصم</th>
                  <th className="p-2.5">صافي المبيعات</th>
                  {showCosts && <th className="p-2.5">التكلفة</th>}
                  {showCosts && <th className="p-2.5">الربح</th>}
                </tr>
              </thead>
              <tbody className="divide-y">
                {((data.rows as Array<Record<string, unknown>>) || []).map((r) => (
                  <tr key={String(r.key)} className="hover:bg-slate-50">
                    <td className="p-2.5 font-bold">{String(r.label)}</td>
                    <td className="p-2.5">{String(r.invoiceCount)}</td>
                    <td className="p-2.5">{fmtQty(Number(r.qtySold))}</td>
                    <td className="p-2.5 text-rose-600">{fmtQty(Number(r.qtyReturned))}</td>
                    <td className="p-2.5">{fmtCurrency(Number(r.discountTotal))}</td>
                    <td className="p-2.5 font-extrabold text-blue-800">{fmtCurrency(Number(r.netSales))}</td>
                    {showCosts && <td className="p-2.5">{fmtCurrency(Number(r.costTotal))}</td>}
                    {showCosts && <td className="p-2.5 font-extrabold text-emerald-700">{fmtCurrency(Number(r.profitTotal))}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* 3. Warehouse Stock Valuation (Video 1 & 13) */}
        {tab === "inventory_value" && data && Boolean(data.rows) && (
          <div className="space-y-3">
            {Boolean(data.totals) && (
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div className="bg-white p-3.5 rounded-2xl border">
                  <span className="text-slate-500">إجمالي الوحدات</span>
                  <div className="text-lg font-extrabold">{fmtQty(Number((data.totals as Record<string, number>).totalQty))}</div>
                </div>
                {showCosts && (
                  <div className="bg-white p-3.5 rounded-2xl border">
                    <span className="text-slate-500">إجمالي بسعر الشراء</span>
                    <div className="text-lg font-extrabold text-slate-900">{fmtCurrency(Number((data.totals as Record<string, number>).totalBuy))}</div>
                  </div>
                )}
                <div className="bg-white p-3.5 rounded-2xl border">
                  <span className="text-slate-500">إجمالي بسعر البيع</span>
                  <div className="text-lg font-extrabold text-blue-800">{fmtCurrency(Number((data.totals as Record<string, number>).totalSell))}</div>
                </div>
                {showCosts && (
                  <div className="bg-emerald-50 p-3.5 rounded-2xl border border-emerald-200">
                    <span className="text-emerald-800">الربح التوقعي للمخزون</span>
                    <div className="text-lg font-extrabold text-emerald-700">{fmtCurrency(Number((data.totals as Record<string, number>).expectedProfit))}</div>
                  </div>
                )}
              </div>
            )}

            <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto max-h-[60vh]">
              <table className="w-full text-right">
                <thead className="bg-slate-50 border-b font-bold sticky top-0">
                  <tr>
                    <th className="p-2">الصنف</th>
                    <th className="p-2">التصنيف</th>
                    <th className="p-2">الكمية</th>
                    {showCosts && <th className="p-2">سعر الشراء</th>}
                    {showCosts && <th className="p-2">إجمالي الشراء</th>}
                    <th className="p-2">سعر البيع</th>
                    <th className="p-2">إجمالي البيع</th>
                    {showCosts && <th className="p-2">الربح التوقعي</th>}
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {((data.rows as Array<Record<string, unknown>>) || []).slice(0, 200).map((r) => (
                    <tr key={String(r.id)}>
                      <td className="p-2 font-bold">{String(r.nameAr)}</td>
                      <td className="p-2">{String(r.categoryName)}</td>
                      <td className="p-2 font-bold">{fmtQty(Number(r.quantity))}</td>
                      {showCosts && <td className="p-2">{fmtCurrency(Number(r.unitBuyPrice))}</td>}
                      {showCosts && <td className="p-2">{fmtCurrency(Number(r.totalBuy))}</td>}
                      <td className="p-2">{fmtCurrency(Number(r.unitSellPrice))}</td>
                      <td className="p-2 font-bold text-blue-800">{fmtCurrency(Number(r.totalSell))}</td>
                      {showCosts && <td className="p-2 font-bold text-emerald-700">{fmtCurrency(Number(r.expectedProfit))}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 4. P&L Report (Video 8) */}
        {tab === "pnl" && pnl && (
          <div className="bg-white p-5 rounded-2xl border border-slate-200 max-w-2xl space-y-3">
            <div className="flex justify-between items-center border-b pb-2">
              <h3 className="font-extrabold text-base">تقرير الأرباح والخسائر التفصيلي</h3>
              <Link href="/invoices" className="px-3 py-1 rounded-lg bg-blue-50 text-blue-700 font-bold">
                تقرير تفصيلي (الفواتير)
              </Link>
            </div>
            <div className="space-y-2">
              <div className="flex justify-between"><span>إجمالي المبيعات:</span><strong>{fmtCurrency(Number(pnl.grossSales))}</strong></div>
              <div className="flex justify-between text-rose-600"><span>(-) مرتجعات المبيعات:</span><strong>{fmtCurrency(Number(pnl.salesReturns))}</strong></div>
              <div className="flex justify-between bg-slate-50 px-3 py-1.5 rounded-lg font-extrabold"><span>صافي المبيعات:</span><span>{fmtCurrency(Number(pnl.netSales))}</span></div>
              <div className="flex justify-between text-slate-600"><span>(-) صافي تكلفة المبيعات (COGS المباشر):</span><strong>{fmtCurrency(Number(pnl.netCogs))}</strong></div>
              <div className="flex justify-between bg-blue-50 px-3 py-2 rounded-lg font-extrabold text-blue-900">
                <span>مجمل ربح المتاجرة:</span>
                <span>{fmtCurrency(Number(pnl.grossProfit))}</span>
              </div>
              <div className="flex justify-between text-emerald-700"><span>(+) إيرادات البنود الأخرى (صيانة/خدمات):</span><strong>{fmtCurrency(Number(pnl.otherRevenue))}</strong></div>
              <div className="flex justify-between text-rose-700"><span>(-) مصاريف التشغيل الثابتة:</span><strong>{fmtCurrency(Number(pnl.operatingExpenses))}</strong></div>
              <div className="flex justify-between text-rose-700"><span>(-) مصاريف شحن البضاعة:</span><strong>{fmtCurrency(Number(pnl.shippingExpenses))}</strong></div>
              <div className="flex justify-between text-rose-700"><span>(-) مصاريف الدعاية والـ Sponsor:</span><strong>{fmtCurrency(Number(pnl.sponsorExpenses))}</strong></div>
              <div className="flex justify-between text-rose-700"><span>(-) مصاريف إدارية:</span><strong>{fmtCurrency(Number(pnl.adminExpenses))}</strong></div>
              <div className={`flex justify-between px-4 py-3 rounded-xl text-base font-extrabold ${Number(pnl.netProfit) >= 0 ? "bg-emerald-600 text-white" : "bg-red-600 text-white"}`}>
                <span>صافي الربح النهائي:</span>
                <span>{fmtCurrency(Number(pnl.netProfit))}</span>
              </div>
            </div>
          </div>
        )}

        {/* 5. Cash Flow, Break-Even & Monthly COGS Incline Chart (Voice 1) */}
        {tab === "cashflow_cogs" && (
          <div className="space-y-4">
            {/* Monthly COGS Incline Chart + Table */}
            <div className="bg-white p-4 rounded-2xl border border-slate-200 space-y-3">
              <h3 className="font-extrabold text-sm flex items-center gap-1.5">
                <TrendingUp className="w-4 h-4 text-purple-700" />
                <span>تطور تكلفة البضاعة المباعة (COGS) والمصاريف المحملة — آخر 6 شهور</span>
              </h3>
              <div className="grid grid-cols-6 gap-2 items-end h-44 bg-slate-50 p-3 rounded-xl border">
                {monthlyCogs.map((m) => {
                  const directH = Math.round((m.directCogs / maxChartVal) * 100);
                  const loadedH = Math.round((m.loadedCogs / maxChartVal) * 100);
                  return (
                    <div key={m.month} className="flex flex-col items-center gap-1 h-full justify-end">
                      <div className="flex items-end gap-1 w-full justify-center h-32">
                        <div style={{ height: `${Math.max(4, directH)}%` }} className="w-5 bg-blue-600 rounded-t" title={`COGS مباشر: ${fmtCurrency(m.directCogs)}`} />
                        <div style={{ height: `${Math.max(4, loadedH)}%` }} className="w-5 bg-purple-600 rounded-t" title={`COGS محمّل: ${fmtCurrency(m.loadedCogs)}`} />
                      </div>
                      <span className="text-[10px] font-bold text-slate-600">{m.month}</span>
                    </div>
                  );
                })}
              </div>
              <table className="w-full text-right">
                <thead className="bg-slate-50 border-b font-bold">
                  <tr>
                    <th className="p-2">الشهر</th>
                    <th className="p-2">إيراد المبيعات</th>
                    <th className="p-2">COGS مباشر</th>
                    <th className="p-2">شحن + سبونسر</th>
                    <th className="p-2">تشغيلية ثابتة</th>
                    <th className="p-2">إجمالي COGS المحمّل</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {monthlyCogs.map((m) => (
                    <tr key={m.month}>
                      <td className="p-2 font-bold">{m.month}</td>
                      <td className="p-2 font-bold text-emerald-700">{fmtCurrency(m.salesRevenue)}</td>
                      <td className="p-2 text-blue-800">{fmtCurrency(m.directCogs)}</td>
                      <td className="p-2 text-amber-700">{fmtCurrency(m.shippingAndSponsor)}</td>
                      <td className="p-2">{fmtCurrency(m.operatingExpenses)}</td>
                      <td className="p-2 font-extrabold text-purple-800">{fmtCurrency(m.loadedCogs)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Inventory Capital Cycle & Break-Even Batches */}
            <div className="bg-white p-4 rounded-2xl border border-slate-200 space-y-2 overflow-x-auto">
              <h3 className="font-extrabold text-sm">دورة رأس المال ونقطة التعادل لكل دفعة بضاعة</h3>
              <table className="w-full text-right">
                <thead className="bg-slate-50 border-b font-bold">
                  <tr>
                    <th className="p-2">الصنف</th>
                    <th className="p-2">تاريخ الدخول</th>
                    <th className="p-2">عمر البضاعة</th>
                    <th className="p-2">الداخل / المتبقي</th>
                    <th className="p-2">التكلفة الكلية</th>
                    <th className="p-2">العائد المحصّل</th>
                    <th className="p-2">تغطية رأس المال</th>
                    <th className="p-2">محاكي العرض</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {batches.slice(0, 60).map((b) => (
                    <tr key={String(b.id)}>
                      <td className="p-2 font-bold">{String(b.itemName)}</td>
                      <td className="p-2">{fmtDate(String(b.receivedAt))}</td>
                      <td className="p-2">{String(b.agingDays)} يوم</td>
                      <td className="p-2">{fmtQty(Number(b.initialQty))} / <strong>{fmtQty(Number(b.remainingQty))}</strong></td>
                      <td className="p-2">{fmtCurrency(Number(b.totalCost))}</td>
                      <td className="p-2 font-bold text-blue-800">{fmtCurrency(Number(b.revenueCollected))}</td>
                      <td className="p-2">
                        <span className={`px-2 py-0.5 rounded-full font-bold ${b.isBreakEvenReached ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`}>
                          {String(b.recoveryPct)}% {b.isBreakEvenReached ? "(مغطاة)" : ""}
                        </span>
                      </td>
                      <td className="p-2">
                        <Link href={`/items/${b.itemId}`} className="text-indigo-700 font-bold hover:underline">
                          اقتراح عرض
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
