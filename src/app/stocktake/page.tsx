"use client";

import React, { useCallback, useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { SahlPageHeader } from "@/components/SahlPageHeader";
import { useErp } from "@/context/ErpContext";
import type { CachedItem } from "@/lib/client-cache";
import { ClipboardCheck, AlertTriangle, Plus, Trash2, Download, Search } from "lucide-react";

interface StocktakeDraftLine {
  item: CachedItem;
  countedQty: number;
  newAvgCost?: number;
}

export default function StocktakePage() {
  const { bootstrap, canAction, canTab, fmtCurrency, fmtQty, fmtDateTime, beep, refreshSessionAndData } = useErp();
  const items = bootstrap?.items || [];
  const warehouses = bootstrap?.warehouses || [];
  const showCosts = canAction("items.view_cost");

  const [tab, setTab] = useState<"stocktake" | "adjustments" | "complaints">("stocktake");
  const [warehouseId, setWarehouseId] = useState(warehouses[0]?.id || "wh-main");
  const [scanInput, setScanInput] = useState("");
  const [draft, setDraft] = useState<StocktakeDraftLine[]>([]);
  const [notes, setNotes] = useState("");
  const [msg, setMsg] = useState("");

  // Adjustments & Complaints
  const [adjItemQuery, setAdjItemQuery] = useState("");
  const [adjItem, setAdjItem] = useState<CachedItem | null>(null);
  const [adjQtyDelta, setAdjQtyDelta] = useState<number>(-1);
  const [adjReason, setAdjReason] = useState("damage");
  const [adjNotes, setAdjNotes] = useState("");

  const [history, setHistory] = useState<{
    stocktakes: Array<Record<string, unknown>>;
    adjustments: Array<Record<string, unknown>>;
    damageComplaints: Array<Record<string, unknown>>;
  }>({ stocktakes: [], adjustments: [], damageComplaints: [] });

  const loadHistory = useCallback(async () => {
    const res = await fetch("/api/stocktake", { cache: "no-store" });
    if (res.ok) setHistory(await res.json());
  }, []);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  function addToStocktake(it: CachedItem) {
    setDraft((prev) => {
      const idx = prev.findIndex((d) => d.item.id === it.id);
      if (idx !== -1) {
        // Barcode continuous count increment
        const copy = [...prev];
        copy[idx] = { ...copy[idx], countedQty: copy[idx].countedQty + 1 };
        return copy;
      }
      return [...prev, { item: it, countedQty: it.quantity, newAvgCost: it.weightedAvgCost }];
    });
    beep("scan");
    setScanInput("");
  }

  async function submitStocktake(confirmSameDayRepeat = false) {
    if (draft.length === 0) return;
    setMsg("");
    const res = await fetch("/api/stocktake", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "stocktake",
        warehouseId,
        notes,
        confirmSameDayRepeat,
        lines: draft.map((d) => ({
          itemId: d.item.id,
          countedQty: d.countedQty,
          newAvgCost: showCosts ? d.newAvgCost : undefined,
        })),
      }),
    });
    const d = await res.json();
    if (res.status === 409 && d.requiresConfirm) {
      if (confirm(d.error)) {
        await submitStocktake(true);
      }
      return;
    }
    if (!res.ok) {
      setMsg(d.error || "حدث خطأ");
      beep("error");
      return;
    }
    beep("save");
    setDraft([]);
    setNotes("");
    setMsg("تم اعتماد الجرد وتحديث الأرصدة ومزامنتها مع Joe Store.");
    await refreshSessionAndData(true);
    await loadHistory();
  }

  async function submitAdjustment(e: React.FormEvent) {
    e.preventDefault();
    if (!adjItem) return;
    const res = await fetch("/api/stocktake", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: adjReason === "complaint" ? "complaint" : "adjustment",
        warehouseId,
        itemId: adjItem.id,
        qtyDelta: adjQtyDelta,
        quantity: Math.abs(adjQtyDelta),
        reasonType: adjReason,
        reason: adjNotes || adjReason,
        notes: adjNotes,
      }),
    });
    if (res.ok) {
      beep("save");
      setAdjItem(null);
      setAdjItemQuery("");
      setAdjNotes("");
      setMsg("تم تسجيل التسوية / الإهلاك بنجاح.");
      await refreshSessionAndData(true);
      await loadHistory();
    }
  }

  async function exportStocktakeExcel(st: Record<string, unknown>) {
    const writeXlsxFile = (await import("write-excel-file/browser")).default;
    const lines = (st.lines as Array<Record<string, unknown>>) || [];
    const headerRow = [
      { value: "الباركود", fontWeight: "bold" as const },
      { value: "الصنف", fontWeight: "bold" as const },
      { value: "الرصيد الدفتري", fontWeight: "bold" as const },
      { value: "الكمية المجرودة", fontWeight: "bold" as const },
      { value: "فرق الكمية", fontWeight: "bold" as const },
    ];
    const dataRows = lines.map((l) => [
      { value: String(l.barcode || "") },
      { value: String(l.itemName || "") },
      { type: Number, value: Number(l.systemQty) },
      { type: Number, value: Number(l.countedQty) },
      { type: Number, value: Number(l.qtyDiff) },
    ]);
    await writeXlsxFile([headerRow, ...dataRows], { rightToLeft: true }, { worker: false }).toFile(
      `stocktake-${String(st.stocktakeNumber)}.xlsx`
    );
  }

  const scanMatches = scanInput.trim()
    ? items
        .filter((i) => `${i.nameAr} ${i.barcode || ""} ${i.itemNumber}`.toLowerCase().includes(scanInput.trim().toLowerCase()))
        .slice(0, 8)
    : [];

  const adjMatches = adjItemQuery.trim() && !adjItem
    ? items
        .filter((i) => `${i.nameAr} ${i.barcode || ""} ${i.itemNumber}`.toLowerCase().includes(adjItemQuery.trim().toLowerCase()))
        .slice(0, 8)
    : [];

  return (
    <AppShell pageKey="stocktake" title="جرد المخزن والتسويات والإهلاكات">
      <div className="space-y-3">
        <SahlPageHeader title="جرد المخزن والتسويات والإهلاكات" onRefresh={() => void loadHistory()} />
        {/* Tabs */}
        <div className="flex flex-wrap gap-2">
          {canTab("stocktake", "stocktake") && (
            <button
              onClick={() => setTab("stocktake")}
              className={`px-4 py-2 rounded-xl text-xs font-bold ${tab === "stocktake" ? "bg-teal-700 text-white" : "bg-white border"}`}
            >
              جرد المخزن (استبدال الرصيد)
            </button>
          )}
          {canTab("stocktake", "adjustments") && (
            <button
              onClick={() => setTab("adjustments")}
              className={`px-4 py-2 rounded-xl text-xs font-bold ${tab === "adjustments" ? "bg-amber-600 text-white" : "bg-white border"}`}
            >
              تسوية المخزن ومعالجة التلفيات
            </button>
          )}
          {canTab("stocktake", "complaints") && (
            <button
              onClick={() => setTab("complaints")}
              className={`px-4 py-2 rounded-xl text-xs font-bold ${tab === "complaints" ? "bg-rose-600 text-white" : "bg-white border"}`}
            >
              سجل الإهلاكات والشكاوى بالباركود
            </button>
          )}
        </div>

        {msg && <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-2.5 rounded-xl text-xs font-bold">{msg}</div>}

        {tab === "stocktake" && (
          <div className="space-y-4">
            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-3 text-xs">
              <div className="bg-blue-50 border border-blue-200 text-blue-900 p-2.5 rounded-xl font-semibold">
                تنبيه قاعدة سهل (فيديو 16): الجرد يعتمد الكمية الفعلية المكتوبة ويستبدل الرصيد الدفتري (ولا يجمع عليه)، ويقبل الصفر، ويحسب عمود «فرق الكمية» تلقائياً.
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="relative md:col-span-2">
                  <Search className="w-4 h-4 text-slate-400 absolute right-3 top-2.5" />
                  <input
                    type="text"
                    value={scanInput}
                    onChange={(e) => setScanInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && scanInput.trim()) {
                        e.preventDefault();
                        const exact = items.find((i) => i.barcode === scanInput.trim() || i.code === scanInput.trim());
                        if (exact) addToStocktake(exact);
                        else if (scanMatches[0]) addToStocktake(scanMatches[0]);
                      }
                    }}
                    placeholder="امسح الباركود بمسدس السكانر أو ابحث عن الصنف للجرد..."
                    className="w-full pr-9 pl-3 py-2 rounded-xl border border-slate-300 font-semibold"
                  />
                  {scanMatches.length > 0 && (
                    <div className="absolute z-30 left-0 right-0 mt-1 bg-white border rounded-xl shadow-lg divide-y max-h-60 overflow-y-auto">
                      {scanMatches.map((it) => (
                        <button
                          key={it.id}
                          onClick={() => addToStocktake(it)}
                          className="w-full px-3 py-2 text-right hover:bg-teal-50 flex justify-between"
                        >
                          <span className="font-bold">{it.nameAr}</span>
                          <span>دفتري: {fmtQty(it.quantity)}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <select value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)} className="rounded-xl border border-slate-300 px-3 py-2 font-bold">
                  {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                </select>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-right">
                  <thead className="bg-slate-50 border-b font-bold text-slate-600">
                    <tr>
                      <th className="p-2">الباركود</th>
                      <th className="p-2">الصنف</th>
                      <th className="p-2">الدفتري</th>
                      <th className="p-2">الكمية المجرودة الفعلية</th>
                      <th className="p-2">فرق الكمية</th>
                      {showCosts && <th className="p-2">متوسط التكلفة</th>}
                      <th className="p-2 text-center">حذف</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {draft.map((d) => {
                      const diff = d.countedQty - d.item.quantity;
                      return (
                        <tr key={d.item.id}>
                          <td className="p-2 font-mono">{d.item.barcode || "—"}</td>
                          <td className="p-2 font-bold">{d.item.nameAr}</td>
                          <td className="p-2">{fmtQty(d.item.quantity)}</td>
                          <td className="p-1.5">
                            <input
                              type="number"
                              min="0"
                              step="any"
                              value={d.countedQty}
                              onChange={(e) =>
                                setDraft((p) =>
                                  p.map((x) => (x.item.id === d.item.id ? { ...x, countedQty: Math.max(0, Number(e.target.value)) } : x))
                                )
                              }
                              className="w-24 rounded-lg border border-slate-300 px-2 py-1 text-center font-extrabold"
                            />
                          </td>
                          <td className={`p-2 font-extrabold ${diff > 0 ? "text-emerald-700" : diff < 0 ? "text-red-600" : "text-slate-500"}`}>
                            {diff > 0 ? `+${fmtQty(diff)}` : fmtQty(diff)}
                          </td>
                          {showCosts && (
                            <td className="p-1.5">
                              <input
                                type="number"
                                min="0"
                                step="any"
                                value={d.newAvgCost ?? 0}
                                onChange={(e) =>
                                  setDraft((p) =>
                                    p.map((x) => (x.item.id === d.item.id ? { ...x, newAvgCost: Number(e.target.value) } : x))
                                  )
                                }
                                className="w-24 rounded-lg border border-slate-300 px-2 py-1 text-center"
                              />
                            </td>
                          )}
                          <td className="p-2 text-center">
                            <button onClick={() => setDraft((p) => p.filter((x) => x.item.id !== d.item.id))} className="text-red-600">
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {draft.length > 0 && (
                <div className="flex flex-wrap gap-2 justify-between items-center pt-2 border-t">
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="ملاحظات الجرد..."
                    className="flex-1 rounded-xl border border-slate-300 px-3 py-2"
                  />
                  <button onClick={() => void submitStocktake(false)} className="px-5 py-2.5 rounded-xl bg-teal-700 text-white font-bold flex items-center gap-1.5">
                    <ClipboardCheck className="w-4 h-4" />
                    <span>اعتماد الجرد وحفظ الفروق</span>
                  </button>
                </div>
              )}
            </div>

            {/* Stocktake History */}
            <div className="bg-white p-4 rounded-2xl border border-slate-200 space-y-2 text-xs">
              <h3 className="font-extrabold text-sm">سجل فواتير الجرد السابقة</h3>
              {history.stocktakes.map((st) => (
                <div key={String(st.id)} className="flex items-center justify-between bg-slate-50 px-3 py-2 rounded-xl">
                  <div>
                    <strong>جرد #{String(st.stocktakeNumber)}</strong> — {fmtDateTime(String(st.stocktakeDate))} (
                    {((st.lines as unknown[]) || []).length} صنف)
                  </div>
                  <div className="flex gap-2">
                    <button onClick={() => void exportStocktakeExcel(st)} className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 font-bold flex items-center gap-1">
                      <Download className="w-3.5 h-3.5" /> Excel فرق الكمية
                    </button>
                    <button
                      onClick={async () => {
                        if (!confirm("حذف فاتورة الجرد سيعيد الأرصدة كما كانت قبلها. متابعة؟")) return;
                        await fetch(`/api/stocktake?id=${st.id}`, { method: "DELETE" });
                        await refreshSessionAndData(true);
                        await loadHistory();
                      }}
                      className="text-red-600 p-1"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === "adjustments" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 text-xs">
            <form onSubmit={submitAdjustment} className="lg:col-span-5 bg-white p-4 rounded-2xl border border-slate-200 space-y-3 h-fit">
              <h3 className="font-extrabold text-sm flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 text-amber-600" />
                <span>تسوية مخزن / إهلاك وتوالف (فيديو 15)</span>
              </h3>
              <div className="relative">
                <label className="block font-bold mb-1">اختر الصنف</label>
                <input
                  type="text"
                  value={adjItemQuery}
                  onChange={(e) => {
                    setAdjItemQuery(e.target.value);
                    setAdjItem(null);
                  }}
                  placeholder="ابحث بالاسم أو الباركود..."
                  className="w-full rounded-xl border border-slate-300 px-3 py-2"
                />
                {adjMatches.length > 0 && (
                  <div className="absolute z-30 left-0 right-0 mt-1 bg-white border rounded-xl shadow-lg divide-y">
                    {adjMatches.map((it) => (
                      <button
                        type="button"
                        key={it.id}
                        onClick={() => {
                          setAdjItem(it);
                          setAdjItemQuery(it.nameAr);
                        }}
                        className="w-full px-3 py-2 text-right hover:bg-amber-50 flex justify-between"
                      >
                        <span className="font-bold">{it.nameAr}</span>
                        <span>متاح: {fmtQty(it.quantity)}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-bold mb-1">الكمية (- للإنقاص / + للزيادة)</label>
                  <input
                    type="number"
                    step="any"
                    required
                    value={adjQtyDelta}
                    onChange={(e) => setAdjQtyDelta(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 font-bold text-center"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">السبب</label>
                  <select value={adjReason} onChange={(e) => setAdjReason(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2">
                    <option value="damage">تالف / إهلاك</option>
                    <option value="personal_use">استخدام شخصي للمحل</option>
                    <option value="gift">هدية / عينة</option>
                    <option value="found">زيادة جردية</option>
                    <option value="complaint">تسجيل شكوى عميل فقط</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-bold mb-1">التفاصيل / الملاحظات</label>
                <input
                  type="text"
                  value={adjNotes}
                  onChange={(e) => setAdjNotes(e.target.value)}
                  placeholder="سبب التلف أو الشكوى..."
                  className="w-full rounded-xl border border-slate-300 px-3 py-2"
                />
              </div>
              <button type="submit" disabled={!adjItem} className="w-full py-2.5 rounded-xl bg-amber-600 text-white font-bold disabled:opacity-40 flex items-center justify-center gap-1">
                <Plus className="w-4 h-4" />
                <span>حفظ التسوية</span>
              </button>
            </form>

            <div className="lg:col-span-7 bg-white p-4 rounded-2xl border border-slate-200 space-y-2">
              <h3 className="font-extrabold text-sm">سجل التسويات</h3>
              <div className="overflow-x-auto">
                <table className="w-full text-right">
                  <thead className="bg-slate-50 border-b font-bold">
                    <tr>
                      <th className="p-2">التاريخ</th>
                      <th className="p-2">الصنف</th>
                      <th className="p-2">الكمية</th>
                      <th className="p-2">السبب</th>
                      {showCosts && <th className="p-2">القيمة</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {history.adjustments.map((a) => (
                      <tr key={String(a.id)}>
                        <td className="p-2">{fmtDateTime(String(a.adjustmentDate))}</td>
                        <td className="p-2 font-bold">{String(a.itemName)}</td>
                        <td className={`p-2 font-extrabold ${Number(a.qtyDelta) < 0 ? "text-red-600" : "text-emerald-700"}`}>
                          {fmtQty(Number(a.qtyDelta))}
                        </td>
                        <td className="p-2">{String(a.reasonType)}</td>
                        {showCosts && <td className="p-2">{fmtCurrency(Number(a.totalCost))}</td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {tab === "complaints" && (
          <div className="bg-white p-4 rounded-2xl border border-slate-200 space-y-2 text-xs">
            <h3 className="font-extrabold text-sm">سجل الإهلاكات والشكاوى المرتبطة بالباركود</h3>
            <table className="w-full text-right">
              <thead className="bg-slate-50 border-b font-bold">
                <tr>
                  <th className="p-2">التاريخ</th>
                  <th className="p-2">الباركود</th>
                  <th className="p-2">الصنف</th>
                  <th className="p-2">النوع</th>
                  <th className="p-2">الكمية</th>
                  <th className="p-2">السبب</th>
                  {showCosts && <th className="p-2">الخسارة</th>}
                </tr>
              </thead>
              <tbody className="divide-y">
                {history.damageComplaints.map((d) => (
                  <tr key={String(d.id)}>
                    <td className="p-2">{fmtDateTime(String(d.createdAt))}</td>
                    <td className="p-2 font-mono">{String(d.barcode || "—")}</td>
                    <td className="p-2 font-bold">{String(d.itemName)}</td>
                    <td className="p-2">{d.entryType === "damage" ? "إهلاك / تلف" : "شكوى عميل"}</td>
                    <td className="p-2 font-bold">{fmtQty(Number(d.quantity))}</td>
                    <td className="p-2">{String(d.reason)}</td>
                    {showCosts && <td className="p-2 text-red-600 font-bold">{fmtCurrency(Number(d.costLoss))}</td>}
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
