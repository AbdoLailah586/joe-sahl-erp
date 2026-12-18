"use client";

import React, { useCallback, useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { SahlPageHeader } from "@/components/SahlPageHeader";
import { useErp } from "@/context/ErpContext";
import { isOfflineNetworkError } from "@/lib/offline-queue";
import { Plus, Download, FileJson, Printer, Trash2 } from "lucide-react";

export default function MissingItemsPage() {
  const { canAction, isOffline, isFlag, queueOfflineAction, fmtCurrency, fmtDateTime, beep } = useErp();

  const [statusFilter, setStatusFilter] = useState("all");
  const [list, setList] = useState<Array<Record<string, unknown>>>([]);
  const [itemName, setItemName] = useState("");
  const [categoryName, setCategoryName] = useState("");
  const [modelInfo, setModelInfo] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [expectedPrice, setExpectedPrice] = useState("");
  const [notes, setNotes] = useState("");

  const loadList = useCallback(async () => {
    if (isOffline) return;
    try {
      const res = await fetch(`/api/missing-items?status=${statusFilter}`, { cache: "no-store" });
      if (res.ok) {
        const d = await res.json();
        setList(d.items || []);
      }
    } catch {}
  }, [statusFilter, isOffline]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  async function addMissing(e: React.FormEvent) {
    e.preventDefault();
    const payload = { itemName, categoryName, modelInfo, customerPhone, expectedPrice, notes };
    const queueMissing = async () => {
      if (!isFlag("offline_pos_mode")) {
        beep("error");
        return;
      }
      await queueOfflineAction({
        clientOpId: `off-mis-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        kind: "missing_item",
        endpoint: "/api/missing-items",
        payload,
        localReceiptNumber: `MIS-${String(Date.now()).slice(-4)}`,
        summaryAr: `طلب نواقص أوفلاين: ${itemName}`,
        createdAt: new Date().toISOString(),
      });
      beep("save");
      setItemName("");
      setCategoryName("");
      setModelInfo("");
      setCustomerPhone("");
      setExpectedPrice("");
      setNotes("");
    };

    try {
      if (isOffline || (typeof navigator !== "undefined" && !navigator.onLine)) {
        await queueMissing();
        return;
      }
      const res = await fetch("/api/missing-items", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        beep("save");
        setItemName("");
        setCategoryName("");
        setModelInfo("");
        setCustomerPhone("");
        setExpectedPrice("");
        setNotes("");
        await loadList();
      }
    } catch (err) {
      if (isOfflineNetworkError(err)) {
        await queueMissing();
      }
    }
  }

  async function exportExcel() {
    const writeXlsxFile = (await import("write-excel-file/browser")).default;
    const header = [
      { value: "التاريخ", fontWeight: "bold" as const },
      { value: "الصنف الناقص المطلوب", fontWeight: "bold" as const },
      { value: "الفئة", fontWeight: "bold" as const },
      { value: "الموديل", fontWeight: "bold" as const },
      { value: "عدد مرات السؤال", fontWeight: "bold" as const },
      { value: "هاتف العميل", fontWeight: "bold" as const },
      { value: "الحالة", fontWeight: "bold" as const },
    ];
    const rows = list.map((r) => [
      { value: fmtDateTime(String(r.loggedAt)) },
      { value: String(r.itemName) },
      { value: String(r.categoryName || "") },
      { value: String(r.modelInfo || "") },
      { type: Number, value: Number(r.requestCount) },
      { value: String(r.customerPhone || "") },
      { value: String(r.status) },
    ]);
    await writeXlsxFile([header, ...rows], { rightToLeft: true }, { worker: false }).toFile(`missing-items-${new Date().toISOString().slice(0, 10)}.xlsx`);
  }

  function exportJson() {
    const blob = new Blob([JSON.stringify(list, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `missing-items-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <AppShell pageKey="missing_items" title="سجل النواقص وطلبات العملاء غير المتوفرة">
      <div className="space-y-3 text-xs">
        <SahlPageHeader title="سجل النواقص وطلبات العملاء" onRefresh={() => void loadList()} />
        <div className="no-print grid grid-cols-1 lg:grid-cols-12 gap-4">
          {canAction("missing.create_export") && (
            <form onSubmit={addMissing} className="lg:col-span-4 bg-white p-4 rounded-2xl border border-slate-200 space-y-2.5 h-fit">
              <h3 className="font-extrabold text-sm text-slate-900">تسجيل صنف غير متوفر سأل عنه عميل</h3>
              <input type="text" required value={itemName} onChange={(e) => setItemName(e.target.value)} placeholder="اسم الصنف الناقص *" className="w-full rounded-xl border px-3 py-2 font-bold" />
              <div className="grid grid-cols-2 gap-2">
                <input type="text" value={categoryName} onChange={(e) => setCategoryName(e.target.value)} placeholder="الفئة (جراب/شاحن)" className="rounded-xl border px-3 py-2" />
                <input type="text" value={modelInfo} onChange={(e) => setModelInfo(e.target.value)} placeholder="الموديل" className="rounded-xl border px-3 py-2" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input type="text" value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} placeholder="رقم العميل (اختياري)" className="rounded-xl border px-3 py-2" />
                <input type="number" value={expectedPrice} onChange={(e) => setExpectedPrice(e.target.value)} placeholder="السعر التقريبي" className="rounded-xl border px-3 py-2" />
              </div>
              <input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="ملاحظات..." className="w-full rounded-xl border px-3 py-2" />
              <button type="submit" className="w-full py-2.5 rounded-xl bg-pink-600 text-white font-bold flex items-center justify-center gap-1">
                <Plus className="w-4 h-4" /> إضافة لسجل النواقص
              </button>
            </form>
          )}

          <div className="lg:col-span-8 bg-white p-4 rounded-2xl border border-slate-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex gap-1.5">
                {[
                  { k: "all", l: "الكل" },
                  { k: "open", l: "مطلوب" },
                  { k: "ordered", l: "تم طلبه" },
                  { k: "fulfilled", l: "توفر" },
                ].map((s) => (
                  <button
                    key={s.k}
                    onClick={() => setStatusFilter(s.k)}
                    className={`px-3 py-1 rounded-xl font-bold ${statusFilter === s.k ? "bg-slate-900 text-white" : "bg-slate-100"}`}
                  >
                    {s.l}
                  </button>
                ))}
              </div>
              <div className="flex gap-1.5">
                <button onClick={() => void exportExcel()} className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white font-bold flex items-center gap-1">
                  <Download className="w-3.5 h-3.5" /> Excel
                </button>
                <button onClick={exportJson} className="px-3 py-1.5 rounded-xl bg-indigo-600 text-white font-bold flex items-center gap-1">
                  <FileJson className="w-3.5 h-3.5" /> JSON
                </button>
                <button onClick={() => window.print()} className="px-3 py-1.5 rounded-xl bg-slate-800 text-white font-bold flex items-center gap-1">
                  <Printer className="w-3.5 h-3.5" /> PDF
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-right">
                <thead className="bg-slate-50 border-b font-bold">
                  <tr>
                    <th className="p-2">التاريخ</th>
                    <th className="p-2">الصنف المطلوب</th>
                    <th className="p-2">التكرار</th>
                    <th className="p-2">هاتف العميل</th>
                    <th className="p-2">السعر التقريبي</th>
                    <th className="p-2">الحالة</th>
                    <th className="p-2 text-center">حذف</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {list.map((r) => (
                    <tr key={String(r.id)}>
                      <td className="p-2">{fmtDateTime(String(r.loggedAt))}</td>
                      <td className="p-2 font-bold">
                        {String(r.itemName)}
                        {Boolean(r.modelInfo) && <span className="text-slate-400 mr-1">({String(r.modelInfo)})</span>}
                      </td>
                      <td className="p-2 font-extrabold text-pink-700">{String(r.requestCount)}×</td>
                      <td className="p-2 font-mono">{String(r.customerPhone || "—")}</td>
                      <td className="p-2">{r.expectedPrice != null ? fmtCurrency(Number(r.expectedPrice)) : "—"}</td>
                      <td className="p-2">
                        <select
                          value={String(r.status)}
                          onChange={async (e) => {
                            await fetch("/api/missing-items", {
                              method: "PATCH",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({ id: r.id, status: e.target.value }),
                            });
                            await loadList();
                          }}
                          className="rounded-lg border px-2 py-1 font-bold"
                        >
                          <option value="open">مطلوب</option>
                          <option value="ordered">تم طلبه</option>
                          <option value="fulfilled">توفر</option>
                        </select>
                      </td>
                      <td className="p-2 text-center">
                        <button
                          onClick={async () => {
                            await fetch(`/api/missing-items?id=${r.id}`, { method: "DELETE" });
                            await loadList();
                          }}
                          className="text-red-600 p-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Printable PDF Report View */}
        <div className="hidden print-only p-4">
          <h2 className="text-lg font-bold mb-2">قائمة النواقص وطلبات العملاء</h2>
          <table className="w-full text-right border-collapse border">
            <thead>
              <tr className="border-b">
                <th className="p-2 border">التاريخ</th>
                <th className="p-2 border">الصنف</th>
                <th className="p-2 border">عدد مرات البحث/السؤال</th>
                <th className="p-2 border">الهاتف</th>
              </tr>
            </thead>
            <tbody>
              {list.map((r) => (
                <tr key={String(r.id)} className="border-b">
                  <td className="p-2 border">{fmtDateTime(String(r.loggedAt))}</td>
                  <td className="p-2 border">{String(r.itemName)}</td>
                  <td className="p-2 border">{String(r.requestCount)}</td>
                  <td className="p-2 border">{String(r.customerPhone || "—")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </AppShell>
  );
}
