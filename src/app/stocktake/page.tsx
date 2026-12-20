"use client";

import React, { useCallback, useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { SahlPageHeader } from "@/components/SahlPageHeader";
import { useErp } from "@/context/ErpContext";
import type { CachedItem } from "@/lib/client-cache";
import { ClipboardCheck, AlertTriangle, Plus, Trash2, Download, Search, ArrowRightLeft, SlidersHorizontal, Check } from "lucide-react";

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

  const [tab, setTab] = useState<"stocktake" | "transfer" | "adjustments" | "complaints" | "ledger">("stocktake");
  const [ledgerFrom, setLedgerFrom] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 30);
    return d.toISOString().slice(0, 10);
  });
  const [ledgerTo, setLedgerTo] = useState(() => new Date().toISOString().slice(0, 10));
  const [ledgerWh, setLedgerWh] = useState("all");
  const [ledgerType, setLedgerType] = useState("all");
  const [ledgerRows, setLedgerRows] = useState<Array<Record<string, unknown>>>([]);
  const [ledgerSummary, setLedgerSummary] = useState({ totalIn: 0, totalOut: 0, net: 0, count: 0 });
  const [warehouseId, setWarehouseId] = useState(warehouses[0]?.id || "wh-main");
  const [toWarehouseId, setToWarehouseId] = useState(warehouses[1]?.id || "");
  const [scanInput, setScanInput] = useState("");
  const [draft, setDraft] = useState<StocktakeDraftLine[]>([]);
  const [transferScan, setTransferScan] = useState("");
  const [transferDraft, setTransferDraft] = useState<{ item: CachedItem; quantity: number }[]>([]);
  const [transferNotes, setTransferNotes] = useState("");
  const [notes, setNotes] = useState("");
  const [msg, setMsg] = useState("");

  useEffect(() => {
    if (typeof window !== "undefined") {
      const sp = new URLSearchParams(window.location.search);
      const t = sp.get("tab");
      if (t === "transfer") setTab("transfer");
      else if (t === "adjust" || t === "adjustments") setTab("adjustments");
      else if (t === "complaints") setTab("complaints");
      else if (t === "ledger") setTab("ledger");
    }
  }, []);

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
    transfers?: Array<Record<string, unknown>>;
  }>({ stocktakes: [], adjustments: [], damageComplaints: [], transfers: [] });

  const loadLedger = useCallback(async () => {
    const qs = new URLSearchParams({
      report: "warehouse_movement",
      from: ledgerFrom,
      to: ledgerTo,
      warehouseId: ledgerWh,
      movementType: ledgerType,
    });
    const res = await fetch(`/api/reports?${qs.toString()}`, { cache: "no-store" });
    if (res.ok) {
      const d = await res.json();
      setLedgerRows(d.movements || []);
      setLedgerSummary(d.summary || { totalIn: 0, totalOut: 0, net: 0, count: 0 });
    }
  }, [ledgerFrom, ledgerTo, ledgerWh, ledgerType]);

  useEffect(() => {
    if (tab === "ledger") void loadLedger();
  }, [tab, loadLedger]);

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

  async function submitTransfer() {
    if (transferDraft.length === 0) return;
    setMsg("");
    const res = await fetch("/api/stocktake", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "transfer",
        fromWarehouseId: warehouseId,
        toWarehouseId,
        notes: transferNotes,
        lines: transferDraft.map((d) => ({ itemId: d.item.id, quantity: d.quantity })),
      }),
    });
    const d = await res.json();
    if (!res.ok) {
      setMsg(d.error || "فشل التحويل");
      beep("error");
      return;
    }
    beep("save");
    setTransferDraft([]);
    setTransferNotes("");
    setMsg("تم تنفيذ التحويل المخزني بين المخازن بنجاح.");
    await refreshSessionAndData(true);
    await loadHistory();
  }

  function addToTransfer(it: CachedItem) {
    setTransferDraft((prev) => {
      const idx = prev.findIndex((d) => d.item.id === it.id);
      if (idx !== -1) {
        const copy = [...prev];
        copy[idx] = { ...copy[idx], quantity: copy[idx].quantity + 1 };
        return copy;
      }
      return [...prev, { item: it, quantity: 1 }];
    });
    beep("scan");
    setTransferScan("");
  }

  const transferMatches = transferScan.trim()
    ? items
        .filter((i) => `${i.nameAr} ${i.barcode || ""} ${i.itemNumber}`.toLowerCase().includes(transferScan.trim().toLowerCase()))
        .slice(0, 8)
    : [];

  return (
    <AppShell pageKey="stocktake" title="جرد المخزن والتحويل والتسويات">
      <div className="space-y-2 text-xs">
        <SahlPageHeader
          title={
            tab === "stocktake"
              ? "جرد مخزن | جديد"
              : tab === "transfer"
                ? "تحويل لمخزن | جديد"
                : tab === "adjustments"
                  ? "تسوية مخزن | جديد"
                  : tab === "ledger"
                    ? "تقرير حركة مخزن"
                    : "سجل الإهلاكات والشكاوى"
          }
          onRefresh={() => void loadHistory()}
        />
        {/* Sahl Colored Mode Tabs matching 01_home_full & 29/30/31 */}
        <div className="flex flex-wrap gap-1.5 border-b border-[#D5D9E0] pb-2">
          {canTab("stocktake", "stocktake") && (
            <button
              onClick={() => setTab("stocktake")}
              className={`px-4 py-1.5 rounded-[2px] border font-extrabold flex items-center gap-1.5 transition ${
                tab === "stocktake" ? "bg-[#028090] border-[#01616E] text-white" : "sahl-tile"
              }`}
            >
              <ClipboardCheck className="w-3.5 h-3.5" />
              <span>جرد مخزن</span>
            </button>
          )}
          <button
            onClick={() => setTab("transfer")}
            className={`px-4 py-1.5 rounded-[2px] border font-extrabold flex items-center gap-1.5 transition ${
              tab === "transfer" ? "bg-[#00A896] border-[#008274] text-white" : "sahl-tile"
            }`}
          >
            <ArrowRightLeft className="w-3.5 h-3.5" />
            <span>تحويل لمخزن</span>
          </button>
          {canTab("stocktake", "adjustments") && (
            <button
              onClick={() => setTab("adjustments")}
              className={`px-4 py-1.5 rounded-[2px] border font-extrabold flex items-center gap-1.5 transition ${
                tab === "adjustments" ? "bg-[#02C39A] border-[#019677] text-slate-950" : "sahl-tile"
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>تسوية مخزن</span>
            </button>
          )}
          {canTab("stocktake", "complaints") && (
            <button
              onClick={() => setTab("complaints")}
              className={`px-4 py-1.5 rounded-[2px] border font-extrabold transition ${
                tab === "complaints" ? "bg-rose-600 border-rose-700 text-white" : "sahl-tile"
              }`}
            >
              <span>سجل الإهلاكات والشكاوى بالباركود</span>
            </button>
          )}
          <button
            onClick={() => setTab("ledger")}
            className={`px-4 py-1.5 rounded-[2px] border font-extrabold transition ${
              tab === "ledger" ? "bg-[#003B66] border-[#002847] text-white" : "sahl-tile"
            }`}
          >
            <span>حركة مخزن</span>
          </button>
        </div>

        {msg && <div className="bg-[#E8FAEE] border border-[#8AD7A4] text-[#0E6D31] px-4 py-2 rounded-[2px] font-bold">{msg}</div>}

        {tab === "stocktake" && (
          <div className="space-y-3">
            <div className="flex flex-col lg:flex-row gap-2 items-stretch">
              {/* Right Dock matching 29_stocktake_real.png */}
              <aside className="lg:w-40 shrink-0 flex lg:flex-col gap-1.5">
                <div className="bg-[#1AB353] text-white rounded-[2px] p-2.5 text-center font-black text-base">سهل</div>
                <div className="bg-[#028090] text-white rounded-[2px] py-1.5 px-2 text-center font-black text-sm">جرد مخزن</div>
                <button
                  type="button"
                  disabled={draft.length === 0}
                  onClick={() => void submitStocktake(false)}
                  className="bg-[#F5D23B] hover:bg-[#E7BE1E] border border-[#D8B41D] rounded-[2px] lg:h-28 px-2 py-2 flex flex-col items-center justify-center gap-1 font-black text-slate-950 disabled:opacity-50"
                >
                  <span className="w-8 h-8 rounded-full bg-[#00A8E8] text-white flex items-center justify-center">
                    <Check className="w-5 h-5 stroke-[3]" />
                  </span>
                  <span>حفظ | جديد</span>
                  <span className="text-[10px]">F12</span>
                </button>
              </aside>

              <div className="flex-1 sahl-panel p-3 bg-white space-y-2.5">
                <div className="bg-[#E0F2FE] border border-[#7DD3FC] text-sky-950 px-3 py-1.5 rounded-[2px] font-bold">
                  تنبيه سهل: الجرد يعتمد الكمية الفعلية المكتوبة ويستبدل الرصيد الدفتري (ولا يجمع عليه)، ويقبل الصفر، ويحسب «فرق الكمية» تلقائياً.
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                  <div className="relative md:col-span-2">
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
                      placeholder="1 ابحث عن الصنف أو امسح الباركود بمسدس السكانر..."
                      className="w-full h-9 px-3 bg-[#C84B2C] text-white placeholder:text-white/80 font-extrabold rounded-[2px] outline-none"
                    />
                    {scanMatches.length > 0 && (
                      <div className="absolute z-30 left-0 right-0 mt-0.5 bg-white border border-[#BFC6D0] rounded-[2px] shadow-xl divide-y max-h-60 overflow-y-auto">
                        {scanMatches.map((it) => (
                          <button
                            key={it.id}
                            onClick={() => addToStocktake(it)}
                            className="w-full px-3 py-2 text-right hover:bg-[#E8FAEE] flex justify-between"
                          >
                            <span className="font-bold">{it.nameAr}</span>
                            <span>دفتري: {fmtQty(it.quantity)}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  <select value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)} className="sahl-input px-3 py-1.5 font-bold">
                    {warehouses.map((w) => <option key={w.id} value={w.id}>المخزن: {w.name}</option>)}
                  </select>
                </div>

                <div className="overflow-x-auto border border-[#D4D8DF]">
                  <table className="sahl-grid">
                    <thead>
                      <tr>
                        <th>الباركود</th>
                        <th>اسم الصنف</th>
                        <th>الدفتري (المتاح)</th>
                        <th>الكمية المجرودة الفعلية</th>
                        <th>فرق الكمية</th>
                        {showCosts && <th>متوسط التكلفة</th>}
                        <th className="text-center">حذف</th>
                      </tr>
                    </thead>
                    <tbody>
                      {draft.map((d) => {
                        const diff = d.countedQty - d.item.quantity;
                        return (
                          <tr key={d.item.id}>
                            <td className="font-mono">{d.item.barcode || "—"}</td>
                            <td className="font-bold">{d.item.nameAr}</td>
                            <td>{fmtQty(d.item.quantity)}</td>
                            <td className="p-1">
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
                                className="sahl-input w-24 px-2 py-1 text-center font-extrabold"
                              />
                            </td>
                            <td className={`font-extrabold ${diff > 0 ? "text-[#169F47]" : diff < 0 ? "text-red-600" : "text-slate-500"}`}>
                              {diff > 0 ? `+${fmtQty(diff)}` : fmtQty(diff)}
                            </td>
                            {showCosts && (
                              <td className="p-1">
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
                                  className="sahl-input w-24 px-2 py-1 text-center"
                                />
                              </td>
                            )}
                            <td className="text-center">
                              <button onClick={() => setDraft((p) => p.filter((x) => x.item.id !== d.item.id))} className="text-red-600">
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                      {draft.length === 0 && (
                        <tr><td colSpan={showCosts ? 7 : 6} className="p-10 text-center text-slate-400 font-bold">ابدأ بالبحث عن صنف بالإسم أو بالكود</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>

                {draft.length > 0 && (
                  <div className="bg-[#1AB353] text-white p-2 rounded-[2px] flex flex-wrap gap-2 justify-between items-center">
                    <input
                      type="text"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="ملاحظات الجرد..."
                      className="flex-1 bg-white text-slate-900 rounded-[2px] px-3 py-1.5"
                    />
                    <button onClick={() => void submitStocktake(false)} className="sahl-btn-yellow px-5 py-1.5 flex items-center gap-1.5">
                      <ClipboardCheck className="w-4 h-4" />
                      <span>اعتماد الجرد وحفظ الفروق</span>
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Stocktake History */}
            <div className="sahl-panel bg-white p-3 space-y-2 text-xs">
              <h3 className="font-extrabold text-sm">سجل فواتير الجرد السابقة</h3>
              {history.stocktakes.map((st) => (
                <div key={String(st.id)} className="flex items-center justify-between bg-[#F5F6F8] border border-[#E2E6EC] px-3 py-2 rounded-[2px]">
                  <div>
                    <strong>جرد #{String(st.stocktakeNumber)}</strong> — {fmtDateTime(String(st.stocktakeDate))} (
                    {((st.lines as unknown[]) || []).length} صنف)
                  </div>
                  <div className="flex gap-2">
                    <button onClick={() => void exportStocktakeExcel(st)} className="sahl-tile px-2.5 py-1 text-[#169F47] flex items-center gap-1">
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

        {/* WAREHOUSE TRANSFER TAB (matching 30_warehouse_transfer_real.png!) */}
        {tab === "transfer" && (
          <div className="space-y-3">
            <div className="flex flex-col lg:flex-row gap-2 items-stretch">
              <aside className="lg:w-40 shrink-0 flex lg:flex-col gap-1.5">
                <div className="bg-[#1AB353] text-white rounded-[2px] p-2.5 text-center font-black text-base">سهل</div>
                <div className="bg-[#00A896] text-white rounded-[2px] py-1.5 px-2 text-center font-black text-sm">تحويل لمخزن</div>
                <button
                  type="button"
                  disabled={transferDraft.length === 0 || warehouses.length < 2}
                  onClick={() => void submitTransfer()}
                  className="bg-[#F5D23B] hover:bg-[#E7BE1E] border border-[#D8B41D] rounded-[2px] lg:h-28 px-2 py-2 flex flex-col items-center justify-center gap-1 font-black text-slate-950 disabled:opacity-50"
                >
                  <span className="w-8 h-8 rounded-full bg-[#00A8E8] text-white flex items-center justify-center">
                    <Check className="w-5 h-5 stroke-[3]" />
                  </span>
                  <span>اعتماد التحويل</span>
                </button>
              </aside>

              <div className="flex-1 sahl-panel p-3 bg-white space-y-2.5">
                <div className="relative">
                  <input
                    type="text"
                    value={transferScan}
                    onChange={(e) => setTransferScan(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && transferScan.trim()) {
                        e.preventDefault();
                        const exact = items.find((i) => i.barcode === transferScan.trim() || i.code === transferScan.trim());
                        if (exact) addToTransfer(exact);
                        else if (transferMatches[0]) addToTransfer(transferMatches[0]);
                      }
                    }}
                    placeholder="1 ابحث عن الصنف أو امسح الباركود لإضافته إلى تحويل المخزن..."
                    className="w-full h-9 px-3 bg-[#C84B2C] text-white placeholder:text-white/80 font-extrabold rounded-[2px] outline-none"
                  />
                  {transferMatches.length > 0 && (
                    <div className="absolute z-30 left-0 right-0 mt-0.5 bg-white border border-[#BFC6D0] rounded-[2px] shadow-xl divide-y max-h-56 overflow-y-auto">
                      {transferMatches.map((it) => (
                        <button
                          key={it.id}
                          type="button"
                          onClick={() => addToTransfer(it)}
                          className="w-full px-3 py-2 text-right hover:bg-[#E8FAEE] flex justify-between"
                        >
                          <span className="font-bold">{it.nameAr}</span>
                          <span>متاح: {fmtQty(it.quantity)}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="overflow-x-auto border border-[#D4D8DF]">
                  <table className="sahl-grid">
                    <thead>
                      <tr>
                        <th>رقم الصنف</th>
                        <th>اسم الصنف</th>
                        <th>المتاح الكلي</th>
                        <th>كمية التحويل</th>
                        <th className="text-center">حذف</th>
                      </tr>
                    </thead>
                    <tbody>
                      {transferDraft.map((d) => (
                        <tr key={d.item.id}>
                          <td className="font-mono font-bold">#{d.item.itemNumber}</td>
                          <td className="font-bold">{d.item.nameAr}</td>
                          <td>{fmtQty(d.item.quantity)}</td>
                          <td className="p-1">
                            <input
                              type="number"
                              min="0.001"
                              step="any"
                              value={d.quantity}
                              onChange={(e) =>
                                setTransferDraft((p) =>
                                  p.map((x) => (x.item.id === d.item.id ? { ...x, quantity: Math.max(0.001, Number(e.target.value)) } : x))
                                )
                              }
                              className="sahl-input w-24 px-2 py-1 text-center font-extrabold"
                            />
                          </td>
                          <td className="text-center">
                            <button type="button" onClick={() => setTransferDraft((p) => p.filter((x) => x.item.id !== d.item.id))} className="text-red-600">
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </td>
                        </tr>
                      ))}
                      {transferDraft.length === 0 && (
                        <tr><td colSpan={5} className="p-10 text-center text-slate-400 font-bold">ابدأ بالبحث عن صنف بالإسم أو بالكود</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>

                {/* Bottom Green Strip matching 30_warehouse_transfer_real.png: المخزن + تحويل إلى */}
                <div className="bg-[#1AB353] text-white p-2.5 rounded-[2px] flex flex-wrap items-center gap-3">
                  <div className="flex items-center gap-1.5">
                    <span className="font-extrabold">المخزن (المصدر):</span>
                    <select value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)} className="bg-white text-slate-900 px-2.5 py-1 rounded-[2px] font-bold">
                      {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                    </select>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="font-extrabold">تحويل إلى:</span>
                    <select value={toWarehouseId} onChange={(e) => setToWarehouseId(e.target.value)} className="bg-white text-slate-900 px-2.5 py-1 rounded-[2px] font-bold">
                      <option value="">-- اختر المخزن المستلم --</option>
                      {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                    </select>
                  </div>
                  <input
                    type="text"
                    value={transferNotes}
                    onChange={(e) => setTransferNotes(e.target.value)}
                    placeholder="ملاحظات التحويل..."
                    className="flex-1 min-w-[160px] bg-white text-slate-900 px-2.5 py-1 rounded-[2px]"
                  />
                </div>
              </div>
            </div>

            {warehouses.length < 2 && (
              <div className="bg-[#FDF1C6] border border-[#E6CF77] text-amber-950 p-2.5 rounded-[2px] font-bold">
                ملاحظة: يتوفر حالياً مخزن واحد ({warehouses[0]?.name}) — يمكنك إضافة مخزن آخر من «إعداد سهل» لتنفيذ التحويلات بين الفروع والمخازن.
              </div>
            )}

            {(history.transfers || []).length > 0 && (
              <div className="sahl-panel bg-white p-3 space-y-2">
                <h3 className="font-extrabold text-sm">سجل التحويلات المخزنية</h3>
                <table className="sahl-grid">
                  <thead>
                    <tr>
                      <th>التاريخ</th>
                      <th>الصنف</th>
                      <th>الكمية المحولة</th>
                      <th>ملاحظات</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(history.transfers || []).map((t) => (
                      <tr key={String(t.id)}>
                        <td>{fmtDateTime(String(t.movementDate))}</td>
                        <td className="font-bold">{String(t.itemName)}</td>
                        <td className="font-extrabold text-[#00A896]">{fmtQty(Number(t.quantity))}</td>
                        <td>{String(t.notes || "")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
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
        {tab === "ledger" && (
          <div className="space-y-2.5 text-xs">
            <div className="sahl-panel p-2.5 bg-white flex flex-wrap items-end gap-2">
              <div>
                <label className="block font-bold mb-1">من تاريخ</label>
                <input type="date" value={ledgerFrom} onChange={(e) => setLedgerFrom(e.target.value)} className="sahl-input px-2.5 py-1.5" />
              </div>
              <div>
                <label className="block font-bold mb-1">إلى تاريخ</label>
                <input type="date" value={ledgerTo} onChange={(e) => setLedgerTo(e.target.value)} className="sahl-input px-2.5 py-1.5" />
              </div>
              <div>
                <label className="block font-bold mb-1">المخزن</label>
                <select value={ledgerWh} onChange={(e) => setLedgerWh(e.target.value)} className="sahl-input px-2.5 py-1.5 font-bold">
                  <option value="all">كل المخازن</option>
                  {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                </select>
              </div>
              <div>
                <label className="block font-bold mb-1">نوع الحركة</label>
                <select value={ledgerType} onChange={(e) => setLedgerType(e.target.value)} className="sahl-input px-2.5 py-1.5 font-bold">
                  <option value="all">الكل</option>
                  <option value="opening">رصيد أول المدة</option>
                  <option value="sale">بيع</option>
                  <option value="sale_return">مرتجع بيع</option>
                  <option value="purchase">شراء</option>
                  <option value="purchase_return">مرتجع شراء</option>
                  <option value="stocktake">جرد</option>
                  <option value="transfer_in">تحويل وارد</option>
                  <option value="transfer_out">تحويل صادر</option>
                  <option value="adjustment">تسوية</option>
                </select>
              </div>
              <button type="button" onClick={() => void loadLedger()} className="sahl-btn-yellow px-5 py-1.5">عرض الحركة</button>
            </div>
            <div className="sahl-panel overflow-x-auto max-h-[62vh] overflow-y-auto bg-white">
              <table className="sahl-grid">
                <thead className="sticky top-0">
                  <tr>
                    <th>التاريخ</th>
                    <th>نوع الحركة</th>
                    <th>الصنف</th>
                    <th>المخزن</th>
                    <th>وارد</th>
                    <th>منصرف</th>
                    <th>الرصيد بعد</th>
                    <th>المستخدم</th>
                    <th>ملاحظات</th>
                  </tr>
                </thead>
                <tbody>
                  {ledgerRows.map((m) => (
                    <tr key={String(m.id)}>
                      <td className="whitespace-nowrap">{fmtDateTime(String(m.movementDate))}</td>
                      <td className="font-bold">{String(m.movementType)}</td>
                      <td className="font-bold">{String(m.itemName)}</td>
                      <td>{String(m.warehouseName)}</td>
                      <td className="text-[#169F47] font-extrabold">{Number(m.qtyIn) > 0 ? fmtQty(Number(m.qtyIn)) : "0"}</td>
                      <td className="text-rose-700 font-extrabold">{Number(m.qtyOut) > 0 ? fmtQty(Number(m.qtyOut)) : "0"}</td>
                      <td className="font-black">{fmtQty(Number(m.balanceAfter))}</td>
                      <td>{String(m.userName)}</td>
                      <td>{String(m.notes || "")}</td>
                    </tr>
                  ))}
                  {ledgerRows.length === 0 && (
                    <tr><td colSpan={9} className="p-6 text-center text-slate-400">لا توجد حركات مخزن في هذه الفترة.</td></tr>
                  )}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan={4}>إجمالي ({ledgerSummary.count} حركة)</td>
                    <td>{fmtQty(ledgerSummary.totalIn)}</td>
                    <td>{fmtQty(ledgerSummary.totalOut)}</td>
                    <td colSpan={3}>الصافي: {fmtQty(ledgerSummary.net)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
