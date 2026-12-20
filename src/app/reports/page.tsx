"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AppShell } from "@/components/AppShell";
import { SahlPageHeader } from "@/components/SahlPageHeader";
import { useErp } from "@/context/ErpContext";
import { FileText, ArrowRight, Search } from "lucide-react";

type ReportTab =
  | "daily"
  | "sales_analysis"
  | "purchase_analysis"
  | "tax"
  | "inventory_value"
  | "pnl"
  | "cashflow_cogs";

export default function ReportsPage() {
  const { bootstrap, appSettings, canAction, canTab, fmtCurrency, fmtQty, fmtDate, fmtDateTime } = useErp();
  const warehouses = bootstrap?.warehouses || [];
  const showCosts = canAction("items.view_cost");

  const [showDirectory, setShowDirectory] = useState(true);
  const [tab, setTab] = useState<ReportTab>("daily");
  const [fromDate, setFromDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [toDate, setToDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [warehouseId, setWarehouseId] = useState("all");
  const [groupBy, setGroupBy] = useState("item");
  const [basis, setBasis] = useState<"weighted_avg" | "last_purchase">("weighted_avg");
  const [asOfDate, setAsOfDate] = useState("");
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  // Support deep links like /reports?tab=inventory_value or /reports?tab=sales
  useEffect(() => {
    if (typeof window === "undefined") return;
    const sp = new URLSearchParams(window.location.search);
    const raw = sp.get("tab");
    const mapped = raw === "sales" ? "sales_analysis" : raw === "purchases" ? "purchase_analysis" : raw;
    const t = mapped as ReportTab | null;
    if (t && ["daily", "sales_analysis", "purchase_analysis", "tax", "inventory_value", "pnl", "cashflow_cogs"].includes(t)) {
      setTab(t);
      setShowDirectory(false);
    }
  }, []);

  const loadReport = useCallback(async () => {
    setRefreshing(true);
    try {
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
    } finally {
      setRefreshing(false);
    }
  }, [tab, fromDate, toDate, warehouseId, groupBy, basis, asOfDate]);

  useEffect(() => {
    if (!showDirectory) {
      void loadReport();
    }
  }, [loadReport, showDirectory]);

  const pnl = (data?.pnl as Record<string, unknown>) || null;
  const taxSummary = (data?.taxSummary as Record<string, number>) || null;
  const taxRows = (data?.taxRows as Array<Record<string, unknown>>) || [];
  const monthlyCogs =
    (data?.monthlyCogs as Array<{
      month: string;
      directCogs: number;
      shippingAndSponsor: number;
      operatingExpenses: number;
      loadedCogs: number;
      salesRevenue: number;
    }>) || [];
  const batches = (data?.batches as Array<Record<string, unknown>>) || [];
  const maxChartVal = Math.max(1, ...monthlyCogs.map((m) => Math.max(m.loadedCogs, m.salesRevenue)));

  const allDirectoryItems: { key: ReportTab; title: string; desc: string; visible: boolean; highlight?: boolean; disabled?: boolean; extra?: boolean }[] = [
    {
      key: "daily",
      title: "تقرير الحركة اليومية",
      desc: "يعرض جميع الفواتير والسندات التي تم تسجيلها خلال يوم أو أي فترة",
      visible: canTab("reports", "daily"),
      highlight: true,
    },
    {
      key: "sales_analysis",
      title: "تقرير تحليل المبيعات",
      desc: "يتيح لك هذا التقرير إمكانية تحليل المبيعات حسب المخزن أو العميل أو المندوب ... وأدوات متعددة أخرى لتحليل المبيعات والمرتجعات كمية وقيمة",
      visible: canTab("reports", "sales_analysis"),
    },
    {
      key: "purchase_analysis",
      title: "تقرير تحليل المشتريات",
      desc: "يتيح لك هذا التقرير إمكانية تحليل المشتريات حسب المخزن أو المورد أو الصنف ... وأدوات متعددة أخرى لتحليل المشتريات والمرتجعات كمية وقيمة",
      visible: canTab("reports", "sales_analysis"),
    },
    {
      key: "tax",
      title: "تقرير الضريبة",
      desc: "يعرض صافى الضريبة المستحقة وتفاصيل ضريبة المخرجات والمدخلات خلال فترة",
      visible: true,
      disabled: !appSettings?.taxEnabled,
    },
    {
      key: "pnl",
      title: "الأرباح والخسائر",
      desc: "يعرض التقرير تحليل للإيرادات خلال فترة ، إجماليات المبيعات وتكاليفها وأرباحها ، وتحليل للمصروفات ، ثم صافى الأرباح والخسائر",
      visible: showCosts && canTab("reports", "pnl"),
    },
    {
      key: "inventory_value",
      title: "تقرير بضاعة المخزن",
      desc: "يعرض تقييم البضاعة المتاحة في المخازن بسعر متوسط الشراء أو آخر شراء، مع الربح المتوقع",
      visible: canTab("reports", "inventory_value"),
      extra: true,
    },
    {
      key: "cashflow_cogs",
      title: "الكاش فلو ونقطة التعادل ومخطط COGS",
      desc: "تحليل دورة رأس المال، نقطة التعادل للدفعات، ومقارنة COGS المباشر والمحمّل بالمصاريف شهرياً",
      visible: showCosts && canTab("reports", "cashflow_cogs"),
      extra: true,
    },
  ];
  const directoryItems = allDirectoryItems.filter((x) => x.visible);

  return (
    <AppShell pageKey="reports" title="تقارير">
      <div className="space-y-3 text-xs">
        <SahlPageHeader
          title="تقارير"
          refreshing={refreshing}
          onRefresh={showDirectory ? undefined : () => void loadReport()}
          leftActions={
            !showDirectory ? (
              <button
                type="button"
                onClick={() => setShowDirectory(true)}
                className="sahl-btn-yellow px-3 py-1.5 flex items-center gap-1"
              >
                <ArrowRight className="w-3.5 h-3.5" />
                <span>رجوع لقائمة التقارير</span>
              </button>
            ) : null
          }
        />

        {/* SCREENSHOT 5 DIRECTORY VIEW */}
        {showDirectory ? (
          <div className="bg-white border border-[#D4D8DF] rounded-[3px] p-3 space-y-2">
            <div className="divide-y divide-slate-100">
              {directoryItems.filter((x) => !x.extra).map((item) => (
                <button
                  key={item.key}
                  type="button"
                  disabled={item.disabled}
                  onClick={() => {
                    if (item.disabled) return;
                    setTab(item.key);
                    setShowDirectory(false);
                  }}
                  className={`w-full py-3 px-2 flex items-center gap-4 text-right transition group ${item.disabled ? "opacity-45 cursor-not-allowed" : "hover:bg-[#F5F8FA]"}`}
                >
                  <div
                    className={`w-16 h-14 rounded-[2px] border flex items-center justify-center shrink-0 transition ${
                      item.highlight
                        ? "bg-[#F3C832] border-[#DBB01E]"
                        : "bg-[#EAECEF] border-[#D4D8DF] group-hover:bg-[#F3C832] group-hover:border-[#DBB01E]"
                    }`}
                  >
                    <FileText className="w-7 h-7 text-slate-800" />
                  </div>
                  <div className="flex-1 min-w-0 space-y-1">
                    <div className={`text-base font-extrabold ${item.disabled ? "text-slate-400" : "text-[#26A9E0] group-hover:underline"}`}>
                      {item.title}
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">{item.desc}</p>
                  </div>
                </button>
              ))}
            </div>
            {directoryItems.some((x) => x.extra) && (
              <div className="pt-2 border-t border-slate-200 flex flex-wrap gap-2">
                {directoryItems.filter((x) => x.extra).map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => {
                      setTab(item.key);
                      setShowDirectory(false);
                    }}
                    className="sahl-tile px-3 py-1.5 text-xs text-[#26A9E0]"
                  >
                    {item.title}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {/* Compact Tab Ribbon */}
            <div className="no-print flex flex-wrap gap-1 border-b border-[#D4D8DF] pb-2">
              {directoryItems.map((d) => (
                <button
                  key={d.key}
                  onClick={() => setTab(d.key)}
                  className={`px-3 py-1.5 rounded-[2px] border font-bold ${
                    tab === d.key ? "bg-[#19B250] border-[#138C3E] text-white" : "sahl-tile"
                  }`}
                >
                  {d.title}
                </button>
              ))}
            </div>

            {/* Filter Strip */}
            <div className="no-print sahl-panel p-2.5 bg-white flex flex-wrap gap-2 items-end">
              {tab !== "inventory_value" ? (
                <>
                  <div>
                    <label className="block font-bold mb-1">من</label>
                    <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="sahl-input px-2.5 py-1.5" />
                  </div>
                  <div>
                    <label className="block font-bold mb-1">إلى</label>
                    <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="sahl-input px-2.5 py-1.5" />
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <label className="block font-bold mb-1">تقييم بسعر</label>
                    <select value={basis} onChange={(e) => setBasis(e.target.value as "weighted_avg" | "last_purchase")} className="sahl-input px-2.5 py-1.5 font-bold">
                      <option value="weighted_avg">متوسط سعر الشراء (الأدق)</option>
                      <option value="last_purchase">آخر سعر شراء (بسعر السوق)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-bold mb-1">تقييم بتاريخ سابق (اختياري)</label>
                    <input type="date" value={asOfDate} onChange={(e) => setAsOfDate(e.target.value)} className="sahl-input px-2.5 py-1.5" />
                  </div>
                </>
              )}
              <div>
                <label className="block font-bold mb-1">المخزن</label>
                <select value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)} className="sahl-input px-2.5 py-1.5">
                  <option value="all">كل المخازن</option>
                  {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                </select>
              </div>
              {(tab === "sales_analysis" || tab === "purchase_analysis") && (
                <div>
                  <label className="block font-bold mb-1">تحليل حسب</label>
                  <select value={groupBy} onChange={(e) => setGroupBy(e.target.value)} className="sahl-input px-2.5 py-1.5 font-bold">
                    <option value="item">الصنف</option>
                    <option value="category">التصنيف</option>
                    <option value="warehouse">المخزن</option>
                    <option value="account">{tab === "purchase_analysis" ? "المورد" : "العميل"}</option>
                    <option value="sales_rep">المندوب</option>
                    <option value="cashier">المستخدم / الكاشير</option>
                    <option value="payment_mode">طريقة السداد</option>
                  </select>
                </div>
              )}
              <button onClick={() => void loadReport()} className="sahl-btn-yellow px-4 py-1.5 flex items-center gap-1">
                <Search className="w-3.5 h-3.5" />
                <span>عرض التقرير</span>
              </button>
            </div>

            {/* Loading state while report calculates */}
            {refreshing && !data && (
              <div className="sahl-panel bg-white p-8 text-center font-extrabold text-slate-600">
                جاري إعداد التقرير وعرض البيانات...
              </div>
            )}

            {/* 1. Daily Movement Report (matching 44_report_daily_real.png side-by-side summary tables!) */}
            {tab === "daily" && data && Boolean(data.summaryByType) && (
              <div className="space-y-3">
                <div className="border-t-2 border-[#00A8E8] pt-2">
                  <span className="inline-block bg-[#00A8E8] text-white font-black px-5 py-1 rounded-t-[2px] mb-2">
                    ملخص الحركة اليومية والخزينة
                  </span>
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
                    {/* Right Table: Summary By Doc Type (عدد الفواتير | الإجمالى | نقدى | آجل) */}
                    <div className="lg:col-span-7 sahl-panel bg-white overflow-x-auto">
                      <table className="sahl-grid">
                        <thead>
                          <tr>
                            <th className="bg-[#1AB353]! text-white!">نوع الحركة</th>
                            <th className="bg-[#1AB353]! text-white! text-center">عدد الفواتير</th>
                            <th className="bg-[#1AB353]! text-white!">الإجمالى</th>
                            <th className="bg-[#1AB353]! text-white!">نقدى</th>
                            <th className="bg-[#1AB353]! text-white!">آجل</th>
                          </tr>
                        </thead>
                        <tbody>
                          {[
                            { key: "sale", label: "بيع" },
                            { key: "sale_return", label: "مرتجع بيع" },
                            { key: "purchase", label: "شراء" },
                            { key: "purchase_return", label: "مرتجع شراء" },
                          ].map((row) => {
                            const s = (data.summaryByType as Record<string, { count: number; total: number; cashTotal: number; creditTotal: number }>)[row.key];
                            return (
                              <tr key={row.key} className="h-8">
                                <td className="font-black text-slate-900">{row.label}</td>
                                <td className="text-center font-bold">{s?.count || 0}</td>
                                <td className="font-black text-[#169F47]">{fmtCurrency(s?.total || 0)}</td>
                                <td className="font-bold">{fmtCurrency(s?.cashTotal || 0)}</td>
                                <td className="font-bold text-amber-700">{fmtCurrency(s?.creditTotal || 0)}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    {/* Left Table: ملخص حركة الخزينة */}
                    {Boolean(data.treasurySummary) && (
                      <div className="lg:col-span-5 sahl-panel bg-white overflow-hidden">
                        <table className="sahl-grid">
                          <thead>
                            <tr>
                              <th colSpan={2} className="bg-[#1AB353]! text-white! text-center">
                                ملخص حركة الخزينة
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            <tr className="h-8">
                              <td className="font-bold">صافى حركة الخزينة اليوم</td>
                              <td className="font-black text-[#169F47] text-left">
                                {fmtCurrency(Number((data.treasurySummary as Record<string, number>).netDay))}
                              </td>
                            </tr>
                            <tr className="h-8 bg-[#F5D23B]/65">
                              <td className="font-black text-slate-950">الرصيد النهائى للخزينة</td>
                              <td className="font-black text-slate-950 text-left text-sm">
                                {fmtCurrency(Number((data.treasurySummary as Record<string, number>).finalBalance))}
                              </td>
                            </tr>
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>

                <div className="sahl-panel overflow-x-auto bg-white">
                  <table className="sahl-grid">
                    <thead>
                      <tr>
                        <th>التاريخ</th>
                        <th>النوع</th>
                        <th>الفاتورة</th>
                        <th>الصنف</th>
                        <th>الكمية</th>
                        <th>النهائي</th>
                        {showCosts && <th>الربح</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {((data.itemDetails as Array<Record<string, unknown>>) || []).map((l) => (
                        <tr key={String(l.id)} className="h-7">
                          <td>{fmtDateTime(String(l.invoiceDate))}</td>
                          <td>{String(l.invoiceType)}</td>
                          <td className="font-bold font-mono">#{String(l.invoiceNumber)}</td>
                          <td className="font-bold">{String(l.itemName)}</td>
                          <td>{fmtQty(Number(l.quantity))}</td>
                          <td className="font-bold">{fmtCurrency(Number(l.lineFinal))}</td>
                          {showCosts && <td className="text-[#169F47] font-bold">{fmtCurrency(Number(l.lineProfit))}</td>}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* 2 & 3. Sales / Purchase Analysis (45_report_sales_real.png: Horizontal Dimension Tabs!) */}
            {(tab === "sales_analysis" || tab === "purchase_analysis") && (
              <div className="space-y-2">
                <div className="bg-[#F5D23B] text-slate-950 px-3 py-1.5 rounded-[2px] text-center font-extrabold">
                  حدد بُعد التحليل ثم استعرض النتائج الفورية (المخزن / الحساب / الصنف / المندوب / الكاشير / الدفع)
                </div>
                <div className="no-print flex flex-wrap gap-1 border-b-2 border-[#1AB353] pb-1">
                  {[
                    { id: "warehouse", label: "المخزن" },
                    { id: "account", label: tab === "purchase_analysis" ? "المورد" : "الحساب" },
                    { id: "item", label: "الصنف" },
                    { id: "category", label: "تصنيف الصنف" },
                    { id: "sales_rep", label: "مندوب البيع" },
                    { id: "cashier", label: "المستخدم" },
                    { id: "payment_mode", label: "طريقة السداد" },
                  ].map((dim) => (
                    <button
                      key={dim.id}
                      type="button"
                      onClick={() => setGroupBy(dim.id)}
                      className={`px-3.5 py-1.5 rounded-t-[2px] font-extrabold transition ${
                        groupBy === dim.id
                          ? "bg-[#1AB353] text-white"
                          : "bg-[#EAECEF] text-slate-700 hover:bg-slate-200"
                      }`}
                    >
                      {dim.label}
                    </button>
                  ))}
                </div>
                {data && Boolean(data.rows) && (
                  <div className="sahl-panel overflow-x-auto bg-white">
                    <table className="sahl-grid">
                      <thead>
                        <tr>
                          <th>البند</th>
                          <th>فواتير</th>
                          <th>{tab === "purchase_analysis" ? "الكمية المشتراة" : "الكمية"}</th>
                          <th>المرتجع</th>
                          <th>الخصم</th>
                          <th>{tab === "purchase_analysis" ? "صافي المشتريات" : "الإجمالي الصافي"}</th>
                          {showCosts && <th>التكلفة</th>}
                          {showCosts && tab === "sales_analysis" && <th>الربح</th>}
                        </tr>
                      </thead>
                      <tbody>
                        {((data.rows as Array<Record<string, unknown>>) || []).map((r) => (
                          <tr key={String(r.key)} className="h-7">
                            <td className="font-bold">{String(r.label)}</td>
                            <td>{String(r.invoiceCount)}</td>
                            <td>{fmtQty(Number(r.qtySold))}</td>
                            <td className="text-rose-700">{fmtQty(Number(r.qtyReturned))}</td>
                            <td>{fmtCurrency(Number(r.discountTotal))}</td>
                            <td className="font-black text-[#169F47]">{fmtCurrency(Number(r.netSales))}</td>
                            {showCosts && <td>{fmtCurrency(Number(r.costTotal))}</td>}
                            {showCosts && tab === "sales_analysis" && <td className="font-black text-[#15803D]">{fmtCurrency(Number(r.profitTotal))}</td>}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* 4. Tax Report */}
            {tab === "tax" && taxSummary && (
              <div className="space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                  <div className="sahl-panel p-3 bg-white">
                    <div className="font-bold text-slate-600">صافي ضريبة المخرجات (المبيعات)</div>
                    <div className="text-lg font-black text-slate-900">{fmtCurrency(taxSummary.netOutputTax)}</div>
                  </div>
                  <div className="sahl-panel p-3 bg-white">
                    <div className="font-bold text-slate-600">صافي ضريبة المدخلات (المشتريات)</div>
                    <div className="text-lg font-black text-slate-900">{fmtCurrency(taxSummary.netInputTax)}</div>
                  </div>
                  <div className="bg-[#19B250] text-white border border-[#138C3E] rounded-[3px] p-3">
                    <div className="font-bold">صافي الضريبة المستحقة للفترة</div>
                    <div className="text-lg font-black">{fmtCurrency(taxSummary.netPayableTax)}</div>
                  </div>
                </div>
                <div className="sahl-panel overflow-x-auto bg-white">
                  <table className="sahl-grid">
                    <thead>
                      <tr>
                        <th>رقم الفاتورة</th>
                        <th>النوع</th>
                        <th>التاريخ</th>
                        <th>الحساب</th>
                        <th>قبل الضريبة</th>
                        <th>قيمة الضريبة</th>
                        <th>الإجمالي</th>
                      </tr>
                    </thead>
                    <tbody>
                      {taxRows.map((r) => (
                        <tr key={String(r.id)} className="h-7">
                          <td className="font-mono font-bold">#{String(r.invoiceNumber)}</td>
                          <td>{String(r.invoiceType)}</td>
                          <td>{fmtDateTime(String(r.invoiceDate))}</td>
                          <td>{String(r.accountName)}</td>
                          <td>{fmtCurrency(Number(r.subtotal))}</td>
                          <td className="font-bold text-rose-700">{fmtCurrency(Number(r.taxAmount))}</td>
                          <td className="font-black">{fmtCurrency(Number(r.total))}</td>
                        </tr>
                      ))}
                      {taxRows.length === 0 && (
                        <tr><td colSpan={7} className="p-6 text-center text-slate-400">لا توجد فواتير خاضعة للضريبة في الفترة المحددة.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* 5. Warehouse Stock Valuation */}
            {tab === "inventory_value" && data && Boolean(data.rows) && (
              <div className="space-y-3">
                {Boolean(data.totals) && (
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
                    <div className="sahl-panel p-3 bg-white">
                      <span className="text-slate-500">إجمالي الوحدات</span>
                      <div className="text-lg font-black">{fmtQty(Number((data.totals as Record<string, number>).totalQty))}</div>
                    </div>
                    {showCosts && (
                      <div className="sahl-panel p-3 bg-white">
                        <span className="text-slate-500">إجمالي بسعر الشراء</span>
                        <div className="text-lg font-black">{fmtCurrency(Number((data.totals as Record<string, number>).totalBuy))}</div>
                      </div>
                    )}
                    <div className="bg-[#F3C832] border border-[#DBB01E] rounded-[3px] p-3">
                      <span className="font-bold text-slate-800">إجمالي بسعر البيع</span>
                      <div className="text-lg font-black text-slate-950">{fmtCurrency(Number((data.totals as Record<string, number>).totalSell))}</div>
                    </div>
                    {showCosts && (
                      <div className="bg-[#19B250] text-white border border-[#138C3E] rounded-[3px] p-3">
                        <span className="font-bold">الربح التوقعي للمخزون</span>
                        <div className="text-lg font-black">{fmtCurrency(Number((data.totals as Record<string, number>).expectedProfit))}</div>
                      </div>
                    )}
                  </div>
                )}

                <div className="sahl-panel overflow-x-auto max-h-[60vh] bg-white">
                  <table className="sahl-grid">
                    <thead className="sticky top-0 z-10">
                      <tr>
                        <th>الصنف</th>
                        <th>التصنيف</th>
                        <th>الكمية</th>
                        {showCosts && <th>سعر الشراء</th>}
                        {showCosts && <th>إجمالي الشراء</th>}
                        <th>سعر البيع</th>
                        <th>إجمالي البيع</th>
                        {showCosts && <th>الربح التوقعي</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {((data.rows as Array<Record<string, unknown>>) || []).slice(0, 200).map((r) => (
                        <tr key={String(r.id)} className="h-7">
                          <td className="font-bold">{String(r.nameAr)}</td>
                          <td>{String(r.categoryName)}</td>
                          <td className="font-bold">{fmtQty(Number(r.quantity))}</td>
                          {showCosts && <td>{fmtCurrency(Number(r.unitBuyPrice))}</td>}
                          {showCosts && <td>{fmtCurrency(Number(r.totalBuy))}</td>}
                          <td>{fmtCurrency(Number(r.unitSellPrice))}</td>
                          <td className="font-bold">{fmtCurrency(Number(r.totalSell))}</td>
                          {showCosts && <td className="font-black text-[#169F47]">{fmtCurrency(Number(r.expectedProfit))}</td>}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* 6. P&L */}
            {tab === "pnl" && pnl && (
              <div className="sahl-panel p-4 max-w-2xl space-y-2.5 bg-white">
                <div className="flex justify-between items-center border-b pb-2">
                  <h3 className="font-extrabold text-sm">تقرير الأرباح والخسائر التفصيلي</h3>
                  <Link href="/invoices" className="sahl-tile px-3 py-1">تقرير تفصيلي (الفواتير)</Link>
                </div>
                <div className="space-y-1.5">
                  <div className="flex justify-between"><span>إجمالي المبيعات:</span><strong>{fmtCurrency(Number(pnl.grossSales))}</strong></div>
                  <div className="flex justify-between text-rose-700"><span>(-) مرتجعات المبيعات:</span><strong>{fmtCurrency(Number(pnl.salesReturns))}</strong></div>
                  <div className="flex justify-between bg-[#F4F5F7] px-3 py-1.5 font-extrabold"><span>صافي المبيعات:</span><span>{fmtCurrency(Number(pnl.netSales))}</span></div>
                  <div className="flex justify-between text-slate-600"><span>(-) صافي تكلفة المبيعات (COGS المباشر):</span><strong>{fmtCurrency(Number(pnl.netCogs))}</strong></div>
                  <div className="flex justify-between bg-[#E8FAEE] px-3 py-2 font-black text-[#0E6D31]">
                    <span>مجمل ربح المتاجرة:</span>
                    <span>{fmtCurrency(Number(pnl.grossProfit))}</span>
                  </div>
                  <div className="flex justify-between text-[#169F47]"><span>(+) إيرادات البنود الأخرى (صيانة/خدمات):</span><strong>{fmtCurrency(Number(pnl.otherRevenue))}</strong></div>
                  <div className="flex justify-between text-rose-700"><span>(-) مصاريف التشغيل الثابتة:</span><strong>{fmtCurrency(Number(pnl.operatingExpenses))}</strong></div>
                  <div className="flex justify-between text-rose-700"><span>(-) مصاريف شحن البضاعة:</span><strong>{fmtCurrency(Number(pnl.shippingExpenses))}</strong></div>
                  <div className="flex justify-between text-rose-700"><span>(-) مصاريف الدعاية والـ Sponsor:</span><strong>{fmtCurrency(Number(pnl.sponsorExpenses))}</strong></div>
                  <div className="flex justify-between text-rose-700"><span>(-) مصاريف إدارية:</span><strong>{fmtCurrency(Number(pnl.adminExpenses))}</strong></div>
                  <div className={`flex justify-between px-4 py-3 rounded-[2px] text-sm font-black ${Number(pnl.netProfit) >= 0 ? "bg-[#19B250] text-white" : "bg-red-600 text-white"}`}>
                    <span>صافي الربح النهائي:</span>
                    <span>{fmtCurrency(Number(pnl.netProfit))}</span>
                  </div>
                </div>
              </div>
            )}

            {/* 7. Cash Flow, Break-Even & Monthly COGS Incline Chart */}
            {tab === "cashflow_cogs" && (
              <div className="space-y-3">
                <div className="sahl-panel p-4 space-y-3 bg-white">
                  <h3 className="font-extrabold text-sm">
                    تطور تكلفة البضاعة المباعة (COGS) والمصاريف المحملة — آخر 6 شهور
                  </h3>
                  <div className="grid grid-cols-6 gap-2 items-end h-44 bg-[#F5F6F8] p-3 rounded-[2px] border border-[#D4D8DF]">
                    {monthlyCogs.map((m) => {
                      const directH = Math.round((m.directCogs / maxChartVal) * 100);
                      const loadedH = Math.round((m.loadedCogs / maxChartVal) * 100);
                      return (
                        <div key={m.month} className="flex flex-col items-center gap-1 h-full justify-end">
                          <div className="flex items-end gap-1 w-full justify-center h-32">
                            <div style={{ height: `${Math.max(4, directH)}%` }} className="w-5 bg-[#26A9E0] rounded-t-[2px]" title={`COGS مباشر: ${fmtCurrency(m.directCogs)}`} />
                            <div style={{ height: `${Math.max(4, loadedH)}%` }} className="w-5 bg-[#19B250] rounded-t-[2px]" title={`COGS محمّل: ${fmtCurrency(m.loadedCogs)}`} />
                          </div>
                          <span className="text-[10px] font-bold text-slate-600">{m.month}</span>
                        </div>
                      );
                    })}
                  </div>
                  <table className="sahl-grid">
                    <thead>
                      <tr>
                        <th>الشهر</th>
                        <th>إيراد المبيعات</th>
                        <th>COGS مباشر</th>
                        <th>شحن + سبونسر</th>
                        <th>مصاريف ثابتة</th>
                        <th>COGS المحمّل الكلي</th>
                      </tr>
                    </thead>
                    <tbody>
                      {monthlyCogs.map((m) => (
                        <tr key={m.month} className="h-7">
                          <td className="font-mono font-bold">{m.month}</td>
                          <td className="font-bold">{fmtCurrency(m.salesRevenue)}</td>
                          <td>{fmtCurrency(m.directCogs)}</td>
                          <td className="text-amber-700">{fmtCurrency(m.shippingAndSponsor)}</td>
                          <td className="text-rose-700">{fmtCurrency(m.operatingExpenses)}</td>
                          <td className="font-black text-[#169F47]">{fmtCurrency(m.loadedCogs)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="sahl-panel p-4 space-y-2.5 bg-white">
                  <h3 className="font-extrabold text-sm">متابعة الكاش فلو ونقطة التعادل لدفعات المخزون</h3>
                  <div className="overflow-x-auto">
                    <table className="sahl-grid">
                      <thead>
                        <tr>
                          <th>الصنف</th>
                          <th>تاريخ الشراء</th>
                          <th>العمر (أيام)</th>
                          <th>المتبقي / الأصلي</th>
                          <th>التكلفة الكلية</th>
                          <th>المحصّل حتى الآن</th>
                          <th>نسبة التغطية</th>
                        </tr>
                      </thead>
                      <tbody>
                        {batches.map((b) => (
                          <tr key={String(b.id)} className="h-7">
                            <td>
                              <Link href={`/items/${b.itemId}`} className="font-bold text-[#26A9E0] hover:underline">
                                {String(b.itemName)}
                              </Link>
                            </td>
                            <td>{fmtDate(String(b.receivedAt))}</td>
                            <td className="font-extrabold">{String(b.agingDays)} يوم</td>
                            <td>{fmtQty(Number(b.remainingQty))} / {fmtQty(Number(b.initialQty))}</td>
                            <td>{fmtCurrency(Number(b.totalCost))}</td>
                            <td className="font-bold text-[#169F47]">{fmtCurrency(Number(b.revenueCollected))}</td>
                            <td>
                              <div className="flex items-center gap-2">
                                <div className="w-20 h-2 bg-slate-200 rounded-full overflow-hidden">
                                  <div
                                    style={{ width: `${Number(b.recoveryPct)}%` }}
                                    className={`h-full ${b.isBreakEvenReached ? "bg-[#19B250]" : "bg-[#F3C832]"}`}
                                  />
                                </div>
                                <span className="font-extrabold">{String(b.recoveryPct)}%</span>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </AppShell>
  );
}
