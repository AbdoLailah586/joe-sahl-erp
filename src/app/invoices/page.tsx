"use client";

import React, { useCallback, useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { SahlPageHeader } from "@/components/SahlPageHeader";
import { useErp } from "@/context/ErpContext";
import { ViewCustomizerBar, type ActiveViewConfig } from "@/components/ViewCustomizerBar";
import { triggerSahlPrint } from "@/lib/sahl-print";
import type { SahlDocTemplateKind } from "@/lib/sahl-config";
import { Trash2, Search, Printer, Share2, Edit3, SlidersHorizontal, X } from "lucide-react";

type DocTab =
  | "sale"
  | "sale_return"
  | "quote"
  | "purchase"
  | "purchase_return"
  | "voucher_receipt"
  | "voucher_payment"
  | "stocktakes"
  | "transfers"
  | "adjustments";

export default function InvoicesCenterPage() {
  const { bootstrap, appSettings, sahlConfig, canAction, hiddenCols, fmtCurrency, fmtQty, fmtDateTime } = useErp();
  const warehouses = bootstrap?.warehouses || [];
  const treasuries = bootstrap?.treasuries || [];
  const accounts = bootstrap?.accounts || [];

  const [docTab, setDocTab] = useState<DocTab>("sale");
  useEffect(() => {
    if (typeof window === "undefined") return;
    const t = new URLSearchParams(window.location.search).get("tab") as DocTab | null;
    if (
      t &&
      ["sale", "sale_return", "quote", "purchase", "purchase_return", "voucher_receipt", "voucher_payment", "stocktakes", "transfers", "adjustments"].includes(t)
    ) {
      setDocTab(t);
    }
  }, []);
  const [searchModeTab, setSearchModeTab] = useState<"general" | "advanced">("general");
  const [displayMode, setDisplayMode] = useState<"invoices" | "items">("invoices");
  const [datePreset, setDatePreset] = useState<"all" | "today" | "week" | "month">("all");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [search, setSearch] = useState("");
  const [accountFilter, setAccountFilter] = useState("all");
  const [treasuryFilter, setTreasuryFilter] = useState("all");
  const [paymentModeFilter, setPaymentModeFilter] = useState("all");
  const [customizerOpen, setCustomizerOpen] = useState(false);

  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [selectedInv, setSelectedInv] = useState<Record<string, unknown> | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const [viewConfig, setViewConfig] = useState<ActiveViewConfig>({
    viewMode: "compact_table",
    visibleColumns: ["invoiceNumber", "invoiceDate", "invoiceType", "accountName", "paymentMode", "subtotal", "discountAmount", "extraChargeAmount", "total", "totalCost", "grossProfit"],
    columnOrder: ["invoiceNumber", "referenceNo", "invoiceDate", "invoiceType", "accountName", "paymentMode", "treasuryName", "subtotal", "discountAmount", "extraChargeAmount", "total", "totalCost", "grossProfit", "cashierName"],
    hiddenWidgets: [],
  });

  function applyPreset(p: "all" | "today" | "week" | "month") {
    setDatePreset(p);
    const now = new Date();
    const f = (d: Date) => d.toISOString().slice(0, 10);
    if (p === "all") {
      setFromDate("");
      setToDate("");
    } else if (p === "today") {
      setFromDate(f(now));
      setToDate(f(now));
    } else if (p === "week") {
      const w = new Date(now);
      w.setDate(w.getDate() - 7);
      setFromDate(f(w));
      setToDate(f(now));
    } else {
      const m = new Date(now.getFullYear(), now.getMonth(), 1);
      setFromDate(f(m));
      setToDate(f(now));
    }
  }

  const loadData = useCallback(
    async (overrideView?: "invoices" | "items") => {
      const targetView = overrideView || displayMode;
      setRefreshing(true);
      try {
        if (docTab === "voucher_receipt" || docTab === "voucher_payment") {
          const res = await fetch("/api/treasury", { cache: "no-store" });
          if (res.ok) {
            const d = await res.json();
            const wantType = docTab === "voucher_receipt" ? "receipt" : "payment";
            const list = (d.vouchers || []).filter((v: Record<string, unknown>) => v.voucherType === wantType);
            setRows(list);
            setSelectedInv(list[0] || null);
          }
          return;
        }
        if (docTab === "stocktakes" || docTab === "transfers" || docTab === "adjustments") {
          const res = await fetch("/api/stocktake", { cache: "no-store" });
          if (res.ok) {
            const d = await res.json();
            const list = docTab === "stocktakes" ? d.stocktakes || [] : docTab === "transfers" ? d.transfers || [] : d.adjustments || [];
            setRows(list);
            setSelectedInv(list[0] || null);
          }
          return;
        }

        const qs = new URLSearchParams({ type: docTab, view: targetView, q: search });
        if (fromDate) qs.set("from", fromDate);
        if (toDate) qs.set("to", toDate);
        if (accountFilter !== "all") qs.set("accountId", accountFilter);
        if (treasuryFilter !== "all") qs.set("treasuryId", treasuryFilter);
        if (paymentModeFilter !== "all") qs.set("paymentMode", paymentModeFilter);

        const res = await fetch(`/api/invoices?${qs.toString()}`, { cache: "no-store" });
        if (res.ok) {
          const d = await res.json();
          const list = targetView === "items" ? d.items || [] : d.invoices || [];
          setRows(list);
          setSelectedInv(list[0] || null);
        }
      } finally {
        setRefreshing(false);
      }
    },
    [docTab, displayMode, fromDate, toDate, search, accountFilter, treasuryFilter, paymentModeFilter]
  );

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const restricted = hiddenCols("invoices");
  const visibleCols = viewConfig.visibleColumns.filter((c) => !restricted.has(c));

  async function exportExcel() {
    const writeXlsxFile = (await import("write-excel-file/browser")).default;
    if (rows.length === 0) return;
    const keys = Object.keys(rows[0]).filter((k) => k !== "lines");
    const header = keys.map((k) => ({ value: k, fontWeight: "bold" as const }));
    const data = rows.map((r) => keys.map((k) => ({ value: r[k] != null ? String(r[k]) : "" })));
    await writeXlsxFile([header, ...data], { rightToLeft: true }, { worker: false }).toFile(`invoices-${docTab}-${displayMode}.xlsx`);
  }

  const isInvoiceTab =
    docTab === "sale" ||
    docTab === "sale_return" ||
    docTab === "quote" ||
    docTab === "purchase" ||
    docTab === "purchase_return";

  const folderTabs: { key: DocTab; label: string }[] = [
    { key: "sale", label: "بيع" },
    { key: "sale_return", label: "مرتجع بيع" },
    { key: "quote", label: "عرض أسعار" },
    { key: "purchase", label: "شراء" },
    { key: "purchase_return", label: "مرتجع شراء" },
    { key: "voucher_receipt", label: "قبض" },
    { key: "voucher_payment", label: "صرف" },
    { key: "stocktakes", label: "جرد مخزن" },
    { key: "transfers", label: "تحويل لمخزن" },
    { key: "adjustments", label: "تسوية مخزن" },
  ];

  const totalSum = rows.reduce((s, r) => s + Number(r.total ?? r.amount ?? r.lineFinal ?? 0), 0);

  return (
    <AppShell pageKey="invoices" title="الفواتير">
      <div className="space-y-2 text-xs">
        <SahlPageHeader
          title="الفواتير"
          refreshing={refreshing}
          onRefresh={() => void loadData()}
          leftActions={
            <button
              type="button"
              onClick={() => setCustomizerOpen((v) => !v)}
              className="sahl-tile px-2.5 py-1.5 flex items-center gap-1"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>الأعمدة</span>
            </button>
          }
        />

        {customizerOpen && <ViewCustomizerBar screenKey="invoices" value={viewConfig} onChange={setViewConfig} />}

        {/* HORIZONTAL SAHL DOCUMENT FOLDER TABS (Screenshot 4!) */}
        <div className="no-print flex items-end gap-1 border-b-2 border-[#19B250] overflow-x-auto px-1">
          {folderTabs.map((t) => {
            const active = docTab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => {
                  setDocTab(t.key);
                  setDisplayMode("invoices");
                }}
                className={`shrink-0 px-4 py-1.5 rounded-t-[4px] border border-b-0 font-extrabold transition ${
                  active
                    ? "bg-[#19B250] border-[#138C3E] text-white"
                    : "bg-[#F4F5F7] border-[#D4D8DF] text-slate-700 hover:bg-white"
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>

        {/* SEARCH TABS ("بحث عام" Cyan / "بحث متقدم") & FILTER PANEL (Screenshot 4) */}
        <div className="no-print space-y-0">
          <div className="flex items-end gap-1 px-1">
            <button
              type="button"
              onClick={() => setSearchModeTab("general")}
              className={`px-4 py-1 rounded-t-[3px] border border-b-0 font-extrabold ${
                searchModeTab === "general" ? "bg-[#26A9E0] border-[#1B90C2] text-white" : "bg-[#EAECEF] border-[#D4D8DF] text-slate-700"
              }`}
            >
              بحث عام
            </button>
            <button
              type="button"
              onClick={() => setSearchModeTab("advanced")}
              className={`px-4 py-1 rounded-t-[3px] border border-b-0 font-extrabold ${
                searchModeTab === "advanced" ? "bg-[#26A9E0] border-[#1B90C2] text-white" : "bg-[#EAECEF] border-[#D4D8DF] text-slate-700"
              }`}
            >
              بحث متقدم
            </button>
          </div>

          <div className="sahl-panel p-2.5 bg-white space-y-2 border-t-2 border-t-[#26A9E0]">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-2 items-center">
              <div className="flex items-center gap-1.5">
                <span className="font-bold text-slate-700 whitespace-nowrap">الفترة</span>
                <select
                  value={datePreset}
                  onChange={(e) => applyPreset(e.target.value as "all" | "today" | "week" | "month")}
                  className="sahl-input flex-1 px-2 py-1 font-bold"
                >
                  <option value="all">كل التواريخ</option>
                  <option value="today">اليوم</option>
                  <option value="week">آخر 7 أيام</option>
                  <option value="month">هذا الشهر</option>
                </select>
              </div>

              <div className="flex items-center gap-1.5">
                <span className="font-bold text-slate-700">من</span>
                <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="sahl-input flex-1 px-2 py-1" />
              </div>

              <div className="flex items-center gap-1.5">
                <span className="font-bold text-slate-700 whitespace-nowrap">إلى التاريخ</span>
                <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="sahl-input flex-1 px-2 py-1" />
              </div>

              <div className="flex items-center gap-1.5">
                <span className="font-bold text-slate-700 whitespace-nowrap">رقم فاتورة / المرجع</span>
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="بحث برقم أو ملاحظات..."
                  className="sahl-input flex-1 px-2 py-1"
                />
                {search && (
                  <button type="button" onClick={() => setSearch("")} className="sahl-tile p-1">
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {searchModeTab === "advanced" && isInvoiceTab && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2 pt-1.5 border-t border-slate-200 items-center">
                <div className="flex items-center gap-1.5">
                  <span className="font-bold text-slate-700">الحساب</span>
                  <select value={accountFilter} onChange={(e) => setAccountFilter(e.target.value)} className="sahl-input flex-1 px-2 py-1 font-bold">
                    <option value="all">كل الحسابات</option>
                    {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                </div>

                <div className="flex items-center gap-1.5">
                  <span className="font-bold text-slate-700">الخزينة</span>
                  <select value={treasuryFilter} onChange={(e) => setTreasuryFilter(e.target.value)} className="sahl-input flex-1 px-2 py-1 font-bold">
                    <option value="all">كل الخزائن</option>
                    {treasuries.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </select>
                </div>

                <div className="flex items-center gap-3 font-bold text-slate-700">
                  <span>طريقة السداد:</span>
                  {[
                    { k: "all", l: "الكل" },
                    { k: "cash", l: "نقدى" },
                    { k: "credit", l: "آجل" },
                  ].map((pm) => (
                    <label key={pm.k} className="flex items-center gap-1 cursor-pointer">
                      <input
                        type="radio"
                        checked={paymentModeFilter === pm.k}
                        onChange={() => setPaymentModeFilter(pm.k)}
                      />
                      <span>{pm.l}</span>
                    </label>
                  ))}
                  {warehouses.length > 1 && <span className="text-[10px] text-slate-400">({warehouses.length} مخازن)</span>}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setDisplayMode("invoices");
                  void loadData("invoices");
                }}
                className={`px-5 py-1.5 flex items-center gap-1.5 ${
                  displayMode === "invoices" ? "sahl-btn-yellow" : "sahl-tile"
                }`}
              >
                <Search className="w-3.5 h-3.5" />
                <span>عرض الفواتير</span>
              </button>

              {isInvoiceTab && (
                <button
                  type="button"
                  onClick={() => {
                    setDisplayMode("items");
                    void loadData("items");
                  }}
                  className={`px-5 py-1.5 flex items-center gap-1.5 ${
                    displayMode === "items" ? "sahl-btn-yellow" : "sahl-tile"
                  }`}
                >
                  <Search className="w-3.5 h-3.5" />
                  <span>عرض الأصناف</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* MAIN WORKSPACE: GRID ON RIGHT + ACTION TILES ON LEFT (Screenshot 4!) */}
        <div className="no-print flex flex-col xl:flex-row gap-2.5 items-start">
          <div className="flex-1 w-full min-w-0 space-y-2">
            <div className="sahl-panel overflow-x-auto max-h-[55vh] overflow-y-auto bg-white">
              {docTab === "voucher_receipt" || docTab === "voucher_payment" ? (
                <table className="sahl-grid">
                  <thead className="sticky top-0 z-10">
                    <tr>
                      <th>رقم السند</th>
                      <th>التاريخ</th>
                      <th>النوع</th>
                      <th>الحساب / البند</th>
                      <th>الخزينة</th>
                      <th>المبلغ</th>
                      <th>ملاحظات</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((v) => (
                      <tr
                        key={String(v.id)}
                        onClick={() => setSelectedInv(v)}
                        className={`cursor-pointer h-7 ${selectedInv?.id === v.id ? "sahl-row-selected font-bold" : ""}`}
                      >
                        <td className="font-mono font-bold">#{String(v.voucherNumber)}</td>
                        <td>{fmtDateTime(String(v.voucherDate))}</td>
                        <td className="font-bold">{v.voucherType === "receipt" ? "سند قبض" : "سند صرف"}</td>
                        <td className="font-bold">{String(v.accountName || v.categoryName)}</td>
                        <td>{String(v.treasuryName)}</td>
                        <td className="font-black">{fmtCurrency(Number(v.amount))}</td>
                        <td>{String(v.notes || "")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : docTab === "stocktakes" || docTab === "transfers" || docTab === "adjustments" ? (
                <table className="sahl-grid">
                  <thead className="sticky top-0 z-10">
                    <tr>
                      <th>المعرف</th>
                      <th>التاريخ</th>
                      <th>التفاصيل / الصنف</th>
                      <th>الكمية / الفرق</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((st) => (
                      <tr key={String(st.id)} className="h-7">
                        <td className="font-mono">{String(st.id).slice(0, 12)}</td>
                        <td>{fmtDateTime(String(st.stocktakeDate || st.movementDate || st.adjustmentDate || st.createdAt))}</td>
                        <td>{String(st.itemName || st.notes || st.reason || "—")}</td>
                        <td className="font-bold">{String(st.quantity ?? st.qtyDelta ?? st.totalVarianceCost ?? "—")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : displayMode === "invoices" ? (
                <table className="sahl-grid">
                  <thead className="sticky top-0 z-10">
                    <tr>
                      {visibleCols.includes("invoiceNumber") && <th>رقم</th>}
                      {visibleCols.includes("referenceNo") && <th>المرجع</th>}
                      {visibleCols.includes("invoiceDate") && <th>التاريخ</th>}
                      {visibleCols.includes("invoiceType") && <th>النوع</th>}
                      {visibleCols.includes("accountName") && <th>الحساب</th>}
                      {visibleCols.includes("paymentMode") && <th>السداد</th>}
                      {visibleCols.includes("treasuryName") && <th>الخزينة</th>}
                      {visibleCols.includes("subtotal") && <th>الإجمالي</th>}
                      {visibleCols.includes("discountAmount") && <th>الخصم</th>}
                      {visibleCols.includes("extraChargeAmount") && <th>الإضافة</th>}
                      {visibleCols.includes("total") && <th>النهائي</th>}
                      {visibleCols.includes("totalCost") && <th>التكلفة</th>}
                      {visibleCols.includes("grossProfit") && <th>الربح</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((inv) => (
                      <tr
                        key={String(inv.id)}
                        onClick={() => setSelectedInv(inv)}
                        className={`cursor-pointer h-7 ${selectedInv?.id === inv.id ? "sahl-row-selected font-bold" : ""}`}
                      >
                        {visibleCols.includes("invoiceNumber") && <td className="font-bold font-mono">#{String(inv.invoiceNumber)}</td>}
                        {visibleCols.includes("referenceNo") && <td>{String(inv.referenceNo || "—")}</td>}
                        {visibleCols.includes("invoiceDate") && <td>{fmtDateTime(String(inv.invoiceDate))}</td>}
                        {visibleCols.includes("invoiceType") && <td className="font-bold">{String(inv.invoiceType)}</td>}
                        {visibleCols.includes("accountName") && <td className="font-bold">{String(inv.accountName)}</td>}
                        {visibleCols.includes("paymentMode") && <td>{inv.paymentMode === "cash" ? "نقدي" : inv.paymentMode === "credit" ? "آجل" : "جزئي"}</td>}
                        {visibleCols.includes("treasuryName") && <td>{String(inv.treasuryName)}</td>}
                        {visibleCols.includes("subtotal") && <td>{fmtCurrency(Number(inv.subtotal))}</td>}
                        {visibleCols.includes("discountAmount") && <td className="text-rose-700">{fmtCurrency(Number(inv.discountAmount))}</td>}
                        {visibleCols.includes("extraChargeAmount") && <td>{fmtCurrency(Number(inv.extraChargeAmount))}</td>}
                        {visibleCols.includes("total") && <td className="font-black">{fmtCurrency(Number(inv.total))}</td>}
                        {visibleCols.includes("totalCost") && <td>{fmtCurrency(Number(inv.totalCost))}</td>}
                        {visibleCols.includes("grossProfit") && <td className="font-bold">{fmtCurrency(Number(inv.grossProfit))}</td>}
                      </tr>
                    ))}
                    {rows.length === 0 && (
                      <tr>
                        <td colSpan={14} className="p-10 text-center text-slate-500 font-bold text-sm">
                          لا توجد مستندات مطابقة — عدّل الفلتر أعلاه ثم اضغط «عرض الفواتير».
                        </td>
                      </tr>
                    )}
                  </tbody>
                  {rows.length > 0 && (
                    <tfoot className="sticky bottom-0">
                      <tr>
                        <td colSpan={6} className="font-black">عدد الفواتير: {rows.length}</td>
                        <td colSpan={7} className="font-black text-left px-3">إجمالي النتائج: {fmtCurrency(totalSum)}</td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              ) : (
                <table className="sahl-grid">
                  <thead className="sticky top-0 z-10">
                    <tr>
                      <th>رقم الفاتورة</th>
                      <th>التاريخ</th>
                      <th>الصنف</th>
                      <th>الكمية</th>
                      <th>السعر</th>
                      <th>النهائي (بعد التوزيع)</th>
                      {!restricted.has("lineProfit") && canAction("items.view_cost") && <th>الربح</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((l) => (
                      <tr key={String(l.id)} className="h-7">
                        <td className="font-bold font-mono">#{String(l.invoiceNumber)}</td>
                        <td>{fmtDateTime(String(l.invoiceDate))}</td>
                        <td className="font-bold">{String(l.itemName)}</td>
                        <td className="font-extrabold">{fmtQty(Number(l.quantity))}</td>
                        <td>{fmtCurrency(Number(l.unitPrice))}</td>
                        <td className="font-black text-[#169F47]">{fmtCurrency(Number(l.lineFinal))}</td>
                        {!restricted.has("lineProfit") && canAction("items.view_cost") && (
                          <td className="font-bold">{fmtCurrency(Number(l.lineProfit))}</td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            {/* Bottom Selected Invoice Details */}
            {isInvoiceTab && displayMode === "invoices" && selectedInv && Array.isArray(selectedInv.lines) && (
              <div className="sahl-panel p-3 space-y-1.5 bg-white">
                <h3 className="font-extrabold text-xs text-slate-900">
                  تفاصيل أصناف الفاتورة #{String(selectedInv.invoiceNumber)} ({String(selectedInv.accountName)})
                </h3>
                <table className="sahl-grid">
                  <thead>
                    <tr>
                      <th>الصنف</th>
                      <th>الكمية</th>
                      <th>السعر</th>
                      <th>الخصم</th>
                      <th>النهائي</th>
                    </tr>
                  </thead>
                  <tbody>
                    {((selectedInv.lines as Array<Record<string, unknown>>) || []).map((l) => (
                      <tr key={String(l.id)} className="h-7">
                        <td className="font-bold">{String(l.itemName)}</td>
                        <td>{fmtQty(Number(l.quantity))}</td>
                        <td>{fmtCurrency(Number(l.unitPrice))}</td>
                        <td>{fmtCurrency(Number(l.itemDiscountAmount))}</td>
                        <td className="font-black text-[#169F47]">{fmtCurrency(Number(l.lineFinal))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* LEFT ACTION TILES PANEL (Screenshot 4!) */}
          <aside className="w-full xl:w-52 shrink-0 space-y-1.5">
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                disabled={!selectedInv}
                onClick={() => {
                  if (!selectedInv) return;
                  window.location.href = docTab === "purchase" ? "/purchases" : "/pos";
                }}
                className="sahl-tile py-3 px-2 flex flex-col items-center gap-1"
              >
                <Edit3 className="w-5 h-5 text-[#D97706]" />
                <span>تعديل</span>
              </button>

              <button
                type="button"
                disabled={!isInvoiceTab || !selectedInv || !canAction("pos.delete")}
                onClick={async () => {
                  if (!selectedInv || !confirm(`هل أنت متأكد من حذف الفاتورة #${String(selectedInv.invoiceNumber)} وعكس حركتها؟`)) return;
                  await fetch(`/api/invoices?id=${selectedInv.id}`, { method: "DELETE" });
                  await loadData();
                }}
                className="sahl-tile py-3 px-2 flex flex-col items-center gap-1"
              >
                <Trash2 className="w-5 h-5 text-red-600" />
                <span>حذف</span>
              </button>
            </div>

            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => window.print()}
                className="sahl-tile flex-1 py-2.5 px-2 flex items-center justify-center gap-1.5"
              >
                <Printer className="w-4 h-4 text-slate-800" />
                <span>طباعة التقرير</span>
              </button>
              <button
                type="button"
                onClick={() => void exportExcel()}
                title="تصدير التقرير إلى Excel"
                className="sahl-tile px-2.5 py-2 flex items-center gap-1 text-[#15803D]"
              >
                <Share2 className="w-3.5 h-3.5 text-[#26A9E0]" />
                <span className="text-[10px]">Excel</span>
              </button>
            </div>

            <div className="flex gap-1.5">
              <button
                type="button"
                disabled={!selectedInv}
                onClick={() => {
                  if (!selectedInv) return;
                  const kindMap: Record<DocTab, SahlDocTemplateKind> = {
                    sale: "sale",
                    sale_return: "sale_return",
                    quote: "quote",
                    purchase: "purchase",
                    purchase_return: "purchase_return",
                    voucher_receipt: "receipt",
                    voucher_payment: "payment",
                    stocktakes: "stocktake",
                    transfers: "transfer",
                    adjustments: "adjust",
                  };
                  const docLines = Array.isArray(selectedInv.lines)
                    ? (selectedInv.lines as Array<Record<string, unknown>>).map((l) => ({
                        name: String(l.itemName || l.itemId || ""),
                        quantity: Number(l.quantity ?? l.countedQty ?? 1),
                        unitPrice: Number(l.unitPrice ?? 0),
                        discount: Number(l.itemDiscountAmount ?? 0),
                        total: Number(l.lineFinal ?? 0),
                      }))
                    : [];
                  triggerSahlPrint(
                    {
                      kind: kindMap[docTab],
                      titleAr: folderTabs.find((f) => f.key === docTab)?.label || "مستند",
                      docNumber: String(selectedInv.invoiceNumber ?? selectedInv.voucherNumber ?? String(selectedInv.id).slice(0, 8)),
                      dateStr: fmtDateTime(String(selectedInv.invoiceDate || selectedInv.voucherDate || selectedInv.stocktakeDate || selectedInv.createdAt)),
                      accountName: selectedInv.accountName ? String(selectedInv.accountName) : undefined,
                      treasuryName: selectedInv.treasuryName ? String(selectedInv.treasuryName) : undefined,
                      notes: selectedInv.notes ? String(selectedInv.notes) : undefined,
                      lines: docLines,
                      subtotal: selectedInv.subtotal != null ? Number(selectedInv.subtotal) : undefined,
                      discountAmount: selectedInv.discountAmount != null ? Number(selectedInv.discountAmount) : undefined,
                      extraChargeAmount: selectedInv.extraChargeAmount != null ? Number(selectedInv.extraChargeAmount) : undefined,
                      total: Number(selectedInv.total ?? selectedInv.amount ?? 0),
                    },
                    {
                      businessName: appSettings?.businessName || "like sahl",
                      businessPhone: appSettings?.businessPhone,
                      businessAddress: appSettings?.businessAddress,
                      taxNumber: appSettings?.taxNumber,
                      receiptFooter: appSettings?.receiptFooter,
                      currencySymbol: appSettings?.currencySymbol,
                    },
                    sahlConfig
                  );
                }}
                className="sahl-tile flex-1 py-2.5 px-2 flex items-center justify-center gap-1.5"
              >
                <Printer className="w-4 h-4 text-[#19B250]" />
                <span>طباعة المستند</span>
              </button>
              {canAction("invoices.export") && (
                <button
                  type="button"
                  onClick={() => void exportExcel()}
                  title="مشاركة / Excel"
                  className="sahl-tile px-2.5 py-2 flex items-center gap-1 text-[#15803D]"
                >
                  <Share2 className="w-3.5 h-3.5 text-[#169F47]" />
                  <span className="text-[10px]">Excel</span>
                </button>
              )}
            </div>
          </aside>
        </div>
      </div>

      {/* Print Selected Invoice */}
      {selectedInv && Array.isArray(selectedInv.lines) && (
        <div className="hidden print-only p-4 text-black text-xs max-w-sm mx-auto">
          <div className="text-center border-b pb-2 mb-2">
            <h2 className="font-bold text-base">{appSettings?.businessName}</h2>
            <p className="font-bold">مستند #{String(selectedInv.invoiceNumber)}</p>
            <p>{fmtDateTime(String(selectedInv.invoiceDate))}</p>
            <p>الحساب: {String(selectedInv.accountName)}</p>
          </div>
          <table className="w-full text-right mb-2">
            <thead>
              <tr className="border-b"><th>الصنف</th><th>ك</th><th>سعر</th><th>إجمالي</th></tr>
            </thead>
            <tbody>
              {((selectedInv.lines as Array<Record<string, unknown>>) || []).map((l) => (
                <tr key={String(l.id)} className="border-b border-dashed">
                  <td>{String(l.itemName)}</td>
                  <td>{fmtQty(Number(l.quantity))}</td>
                  <td>{fmtCurrency(Number(l.unitPrice))}</td>
                  <td>{fmtCurrency(Number(l.lineFinal))}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="border-t pt-2 font-bold flex justify-between">
            <span>النهائي:</span>
            <span>{fmtCurrency(Number(selectedInv.total))}</span>
          </div>
        </div>
      )}
    </AppShell>
  );
}
