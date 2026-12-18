"use client";

import React, { useCallback, useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { useErp } from "@/context/ErpContext";
import { ViewCustomizerBar, type ActiveViewConfig } from "@/components/ViewCustomizerBar";
import { Download, Trash2 } from "lucide-react";

export default function InvoicesCenterPage() {
  const { canAction, hiddenCols, fmtCurrency, fmtQty, fmtDateTime } = useErp();

  const [invType, setInvType] = useState("all");
  const [displayMode, setDisplayMode] = useState<"invoices" | "items">("invoices");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [search, setSearch] = useState("");
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [selectedInv, setSelectedInv] = useState<Record<string, unknown> | null>(null);

  const [viewConfig, setViewConfig] = useState<ActiveViewConfig>({
    viewMode: "compact_table",
    visibleColumns: ["invoiceNumber", "invoiceDate", "invoiceType", "accountName", "paymentMode", "subtotal", "discountAmount", "extraChargeAmount", "total", "totalCost", "grossProfit"],
    columnOrder: ["invoiceNumber", "referenceNo", "invoiceDate", "invoiceType", "accountName", "paymentMode", "treasuryName", "subtotal", "discountAmount", "extraChargeAmount", "total", "totalCost", "grossProfit", "cashierName"],
    hiddenWidgets: [],
  });

  const loadData = useCallback(async () => {
    const qs = new URLSearchParams({ type: invType, view: displayMode, q: search });
    if (fromDate) qs.set("from", fromDate);
    if (toDate) qs.set("to", toDate);
    const res = await fetch(`/api/invoices?${qs.toString()}`, { cache: "no-store" });
    if (res.ok) {
      const d = await res.json();
      setRows(displayMode === "items" ? d.items || [] : d.invoices || []);
    }
  }, [invType, displayMode, fromDate, toDate, search]);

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
    await writeXlsxFile([header, ...data], { rightToLeft: true }, { worker: false }).toFile(`invoices-${displayMode}.xlsx`);
  }

  return (
    <AppShell pageKey="invoices" title="مركز الفواتير (عرض الفواتير والأصناف)">
      <div className="space-y-3 text-xs">
        <div className="bg-white p-3 rounded-2xl border border-slate-200 flex flex-wrap gap-2 items-center justify-between">
          <div className="flex flex-wrap gap-2 items-center">
            <select value={invType} onChange={(e) => setInvType(e.target.value)} className="rounded-xl border px-3 py-1.5 font-bold">
              <option value="all">كل الفواتير</option>
              <option value="sale">فواتير البيع</option>
              <option value="purchase">فواتير الشراء</option>
              <option value="sale_return">مرتجع البيع</option>
              <option value="purchase_return">مرتجع الشراء</option>
              <option value="quote">عروض الأسعار</option>
            </select>

            {/* Video 6: Toggle Invoice Summary vs Items View */}
            <div className="flex bg-slate-100 p-1 rounded-xl">
              <button
                onClick={() => setDisplayMode("invoices")}
                className={`px-3 py-1 rounded-lg font-bold ${displayMode === "invoices" ? "bg-white text-blue-700 shadow-xs" : ""}`}
              >
                عرض الفواتير
              </button>
              <button
                onClick={() => setDisplayMode("items")}
                className={`px-3 py-1 rounded-lg font-bold ${displayMode === "items" ? "bg-white text-blue-700 shadow-xs" : ""}`}
              >
                عرض الأصناف
              </button>
            </div>

            <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="rounded-xl border px-2.5 py-1.5" />
            <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="rounded-xl border px-2.5 py-1.5" />
            <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="رقم فاتورة / مرجع..." className="rounded-xl border px-3 py-1.5 w-40" />
            <button onClick={() => void loadData()} className="px-3 py-1.5 rounded-xl bg-blue-700 text-white font-bold">تحديث</button>
          </div>

          <div className="flex flex-wrap gap-2 items-center">
            {canAction("invoices.export") && (
              <button onClick={() => void exportExcel()} className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white font-bold flex items-center gap-1">
                <Download className="w-3.5 h-3.5" /> تصدير Excel
              </button>
            )}
            <ViewCustomizerBar screenKey="invoices" value={viewConfig} onChange={setViewConfig} />
          </div>
        </div>

        {/* Table */}
        <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
          {displayMode === "invoices" ? (
            <table className="w-full text-right">
              <thead className="bg-slate-50 border-b font-bold text-slate-600">
                <tr>
                  {visibleCols.includes("invoiceNumber") && <th className="p-2.5">#</th>}
                  {visibleCols.includes("referenceNo") && <th className="p-2.5">المرجع</th>}
                  {visibleCols.includes("invoiceDate") && <th className="p-2.5">التاريخ</th>}
                  {visibleCols.includes("invoiceType") && <th className="p-2.5">النوع</th>}
                  {visibleCols.includes("accountName") && <th className="p-2.5">الحساب</th>}
                  {visibleCols.includes("paymentMode") && <th className="p-2.5">السداد</th>}
                  {visibleCols.includes("treasuryName") && <th className="p-2.5">الخزينة</th>}
                  {visibleCols.includes("subtotal") && <th className="p-2.5">الإجمالي</th>}
                  {visibleCols.includes("discountAmount") && <th className="p-2.5">الخصم</th>}
                  {visibleCols.includes("extraChargeAmount") && <th className="p-2.5">الإضافة</th>}
                  {visibleCols.includes("total") && <th className="p-2.5">النهائي</th>}
                  {visibleCols.includes("totalCost") && <th className="p-2.5">التكلفة</th>}
                  {visibleCols.includes("grossProfit") && <th className="p-2.5">الربح</th>}
                  <th className="p-2.5 text-center">حذف</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {rows.map((inv) => (
                  <tr
                    key={String(inv.id)}
                    onClick={() => setSelectedInv(inv)}
                    className={`cursor-pointer ${selectedInv?.id === inv.id ? "bg-blue-50/70" : "hover:bg-slate-50"}`}
                  >
                    {visibleCols.includes("invoiceNumber") && <td className="p-2 font-bold">#{String(inv.invoiceNumber)}</td>}
                    {visibleCols.includes("referenceNo") && <td className="p-2">{String(inv.referenceNo || "—")}</td>}
                    {visibleCols.includes("invoiceDate") && <td className="p-2">{fmtDateTime(String(inv.invoiceDate))}</td>}
                    {visibleCols.includes("invoiceType") && <td className="p-2 font-bold">{String(inv.invoiceType)}</td>}
                    {visibleCols.includes("accountName") && <td className="p-2">{String(inv.accountName)}</td>}
                    {visibleCols.includes("paymentMode") && <td className="p-2">{String(inv.paymentMode)}</td>}
                    {visibleCols.includes("treasuryName") && <td className="p-2">{String(inv.treasuryName)}</td>}
                    {visibleCols.includes("subtotal") && <td className="p-2">{fmtCurrency(Number(inv.subtotal))}</td>}
                    {visibleCols.includes("discountAmount") && <td className="p-2 text-rose-600">{fmtCurrency(Number(inv.discountAmount))}</td>}
                    {visibleCols.includes("extraChargeAmount") && <td className="p-2 text-emerald-700">{fmtCurrency(Number(inv.extraChargeAmount))}</td>}
                    {visibleCols.includes("total") && <td className="p-2 font-extrabold text-blue-800">{fmtCurrency(Number(inv.total))}</td>}
                    {visibleCols.includes("totalCost") && <td className="p-2">{fmtCurrency(Number(inv.totalCost))}</td>}
                    {visibleCols.includes("grossProfit") && <td className="p-2 font-bold text-emerald-700">{fmtCurrency(Number(inv.grossProfit))}</td>}
                    <td className="p-2 text-center" onClick={(e) => e.stopPropagation()}>
                      {canAction("pos.delete") && (
                        <button
                          onClick={async () => {
                            if (!confirm("حذف الفاتورة؟")) return;
                            await fetch(`/api/invoices?id=${inv.id}`, { method: "DELETE" });
                            await loadData();
                          }}
                          className="text-red-600 p-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-right">
              <thead className="bg-slate-50 border-b font-bold">
                <tr>
                  <th className="p-2">رقم الفاتورة</th>
                  <th className="p-2">التاريخ</th>
                  <th className="p-2">الصنف</th>
                  <th className="p-2">الكمية</th>
                  <th className="p-2">السعر</th>
                  <th className="p-2">النهائي (بعد التوزيع)</th>
                  {!restricted.has("lineProfit") && canAction("items.view_cost") && <th className="p-2">الربح</th>}
                </tr>
              </thead>
              <tbody className="divide-y">
                {rows.map((l) => (
                  <tr key={String(l.id)} className="hover:bg-slate-50">
                    <td className="p-2 font-bold">#{String(l.invoiceNumber)}</td>
                    <td className="p-2">{fmtDateTime(String(l.invoiceDate))}</td>
                    <td className="p-2 font-bold">{String(l.itemName)}</td>
                    <td className="p-2">{fmtQty(Number(l.quantity))}</td>
                    <td className="p-2">{fmtCurrency(Number(l.unitPrice))}</td>
                    <td className="p-2 font-extrabold text-blue-800">{fmtCurrency(Number(l.lineFinal))}</td>
                    {!restricted.has("lineProfit") && canAction("items.view_cost") && (
                      <td className="p-2 font-bold text-emerald-700">{fmtCurrency(Number(l.lineProfit))}</td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* Bottom Selected Invoice Details (Video 6) */}
        {displayMode === "invoices" && selectedInv && (
          <div className="bg-white p-4 rounded-2xl border border-slate-200 space-y-2">
            <h3 className="font-extrabold text-sm">تفاصيل أصناف الفاتورة #{String(selectedInv.invoiceNumber)}</h3>
            <table className="w-full text-right">
              <thead className="bg-slate-50 border-b font-bold">
                <tr>
                  <th className="p-2">الصنف</th>
                  <th className="p-2">الكمية</th>
                  <th className="p-2">السعر</th>
                  <th className="p-2">الإجمالي</th>
                  <th className="p-2">النهائي</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {((selectedInv.lines as Array<Record<string, unknown>>) || []).map((l) => (
                  <tr key={String(l.id)}>
                    <td className="p-2 font-bold">{String(l.itemName)}</td>
                    <td className="p-2">{fmtQty(Number(l.quantity))}</td>
                    <td className="p-2">{fmtCurrency(Number(l.unitPrice))}</td>
                    <td className="p-2">{fmtCurrency(Number(l.lineSubtotal))}</td>
                    <td className="p-2 font-extrabold">{fmtCurrency(Number(l.lineFinal))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </AppShell>
  );
}
