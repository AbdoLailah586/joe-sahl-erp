"use client";

import React, { useCallback, useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { SahlPageHeader } from "@/components/SahlPageHeader";
import { useErp } from "@/context/ErpContext";
import { isOfflineNetworkError } from "@/lib/offline-queue";
import { searchErpItems } from "@/lib/nlp-search";
import { ScanBarcode, Award, Clock, CheckCircle2 } from "lucide-react";

export default function SalesScanPage() {
  const { bootstrap, isOffline, isFlag, canTab, canAction, fmtCurrency, fmtQty, fmtDateTime, beep, refreshSessionAndData, queueOfflineAction, effectiveUser } = useErp();
  const items = bootstrap?.items || [];
  const treasuries = bootstrap?.treasuries || [];
  const warehouses = bootstrap?.warehouses || [];

  const [tab, setTab] = useState<"scan" | "commissions" | "shifts">(() =>
    canTab("sales_scan", "scan") ? "scan" : "shifts"
  );
  const [scanInput, setScanInput] = useState("");
  const [scanQty, setScanQty] = useState(1);
  const [scanMsg, setScanMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [monthFilter, setMonthFilter] = useState(() => new Date().toISOString().slice(0, 7));

  const [scanData, setScanData] = useState<{ scans: Array<Record<string, unknown>>; summary: Array<Record<string, unknown>> }>({
    scans: [],
    summary: [],
  });
  const [shiftsList, setShiftsList] = useState<Array<Record<string, unknown>>>([]);
  const [openingCash, setOpeningCash] = useState(0);
  const [shiftTreasury, setShiftTreasury] = useState(treasuries[0]?.id || "tr-cash");
  const [actualCashInput, setActualCashInput] = useState<Record<string, number>>({});

  const loadScans = useCallback(async () => {
    if (isOffline) return;
    try {
      const res = await fetch(`/api/sales-scans?month=${monthFilter}`, { cache: "no-store" });
      if (res.ok) setScanData(await res.json());
    } catch {}
  }, [monthFilter, isOffline]);

  const loadShifts = useCallback(async () => {
    if (isOffline) return;
    try {
      const res = await fetch("/api/shifts", { cache: "no-store" });
      if (res.ok) {
        const d = await res.json();
        setShiftsList(d.shifts || []);
      }
    } catch {}
  }, [isOffline]);

  useEffect(() => {
    void loadScans();
    void loadShifts();
  }, [loadScans, loadShifts]);

  async function submitScan(barcodeOrId: string) {
    if (!barcodeOrId.trim()) return;
    setScanMsg(null);
    const payload = {
      barcodeOrItemId: barcodeOrId.trim(),
      quantity: scanQty,
      warehouseId: warehouses[0]?.id || "wh-main",
      treasuryId: treasuries[0]?.id || "tr-cash",
      immediateCheckout: true,
    };

    const queueScanOffline = async () => {
      if (!isFlag("offline_pos_mode")) {
        beep("error");
        setScanMsg({ ok: false, text: "لا يوجد اتصال بالإنترنت" });
        return;
      }
      const qLower = barcodeOrId.trim().toLowerCase();
      const matchedItem = items.find(
        (i) => i.id === barcodeOrId.trim() || (i.barcode || "").toLowerCase() === qLower || (i.code || "").toLowerCase() === qLower
      );
      if (!matchedItem) {
        beep("error");
        setScanMsg({ ok: false, text: `لم يتم العثور على الصنف في الكاش المحلي: ${barcodeOrId}` });
        return;
      }
      const clientOpId = `off-scn-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      await queueOfflineAction({
        clientOpId,
        kind: "sales_scan",
        endpoint: "/api/sales-scans",
        payload,
        localReceiptNumber: `SCN-${String(Date.now()).slice(-5)}`,
        summaryAr: `بيع Scan أوفلاين: ${matchedItem.nameAr} × ${scanQty}`,
        totalAmount: matchedItem.defaultSellPrice * scanQty,
        stockDeltas: [{ itemId: matchedItem.id, qtyDelta: -scanQty }],
        createdAt: new Date().toISOString(),
      });
      beep("save");
      setScanInput("");
      setScanQty(1);
      setScanMsg({ ok: true, text: `تم تسجيل بيع «${matchedItem.nameAr}» أوفلاين محلياً وسيتم رفعه فور عودة النت.` });
    };

    try {
      if (isOffline || (typeof navigator !== "undefined" && !navigator.onLine)) {
        await queueScanOffline();
        return;
      }
      const res = await fetch("/api/sales-scans", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const d = await res.json();
      if (!res.ok) {
        beep("error");
        setScanMsg({ ok: false, text: d.error || "فشل تسجيل البيع" });
        return;
      }
      beep("save");
      setScanInput("");
      setScanQty(1);
      setScanMsg({
        ok: true,
        text: `تم تسجيل بيع «${d.itemName}» (${fmtCurrency(d.totalSell)}) — عمولتك المسجلة: ${fmtCurrency(d.commissionAmount)}`,
      });
      await refreshSessionAndData(true);
      await loadScans();
    } catch (err) {
      if (isOfflineNetworkError(err)) {
        await queueScanOffline();
      }
    }
  }

  async function openShift() {
    const res = await fetch("/api/shifts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "open", openingCash, treasuryId: shiftTreasury }),
    });
    if (res.ok) {
      beep("save");
      await loadShifts();
    } else {
      const d = await res.json();
      alert(d.error || "تعذر فتح الوردية");
    }
  }

  async function closeShift(shiftId: string, expected: number) {
    const actual = actualCashInput[shiftId] ?? expected;
    const res = await fetch("/api/shifts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "close", shiftId, actualCash: actual }),
    });
    if (res.ok) {
      beep("save");
      await loadShifts();
    }
  }

  const quickMatches = scanInput.trim()
    ? searchErpItems(items, scanInput.trim(), { topK: 20 })
        .results.map((h) => h.item)
        .filter((i) => i.isActive)
        .slice(0, 8)
    : [];

  return (
    <AppShell pageKey="sales_scan" title="مبيعات البائعين بالـ Scan والكوميشن والشيفتات">
      <div className="space-y-3 text-xs">
        <SahlPageHeader
          title="البائعين بالـ Scan والكوميشن والورديات"
          onRefresh={() => {
            void loadScans();
            void loadShifts();
          }}
        />
        <div className="flex flex-wrap gap-2">
          {canTab("sales_scan", "scan") && (
            <button onClick={() => setTab("scan")} className={`px-4 py-2 rounded-xl font-bold ${tab === "scan" ? "bg-orange-600 text-white" : "bg-white border"}`}>
              مسح بيع بالـ Scan (يوزر البائع)
            </button>
          )}
          {canTab("sales_scan", "commissions") && (
            <button onClick={() => setTab("commissions")} className={`px-4 py-2 rounded-xl font-bold ${tab === "commissions" ? "bg-orange-600 text-white" : "bg-white border"}`}>
              حساب العمولات الشهرية
            </button>
          )}
          {canTab("sales_scan", "shifts") && (
            <button onClick={() => setTab("shifts")} className={`px-4 py-2 rounded-xl font-bold ${tab === "shifts" ? "bg-blue-700 text-white" : "bg-white border"}`}>
              إدارة الورديات (شيفتك بكذا)
            </button>
          )}
        </div>

        {tab === "scan" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-5 bg-white p-5 rounded-2xl border border-slate-200 space-y-3">
              <div className="flex items-center gap-2 text-orange-700 font-extrabold text-sm">
                <ScanBarcode className="w-5 h-5" />
                <span>واجهة البائع السريعة — {effectiveUser?.displayName}</span>
              </div>
              <p className="text-slate-500">
                امسح باركود المنتج (مثل الجراب أو السماعة) أو اختره من البحث ليسمّع البيع والعمولة على حسابك مباشرة ويتخصم من المخزن والموقع فوراً.
              </p>
              <div className="relative">
                <input
                  type="text"
                  autoFocus
                  value={scanInput}
                  onChange={(e) => setScanInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      const exact = items.find((i) => i.barcode === scanInput.trim() || i.code === scanInput.trim());
                      if (exact) void submitScan(exact.id);
                      else if (quickMatches[0]) void submitScan(quickMatches[0].id);
                      else void submitScan(scanInput);
                    }
                  }}
                  placeholder="امسح الباركود أو اكتب اسم الصنف..."
                  className="w-full rounded-xl border-2 border-orange-300 px-3 py-3 text-sm font-bold focus:border-orange-600 outline-none"
                />
                {quickMatches.length > 0 && (
                  <div className="mt-1 border rounded-xl divide-y max-h-56 overflow-y-auto bg-white shadow">
                    {quickMatches.map((it) => (
                      <button
                        key={it.id}
                        onClick={() => void submitScan(it.id)}
                        className="w-full px-3 py-2 text-right hover:bg-orange-50 flex justify-between"
                      >
                        <span className="font-bold">{it.nameAr}</span>
                        <span className="font-extrabold text-orange-700">{fmtCurrency(it.defaultSellPrice)}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div className="flex gap-2 items-center">
                <label className="font-bold">الكمية:</label>
                <input type="number" min="1" value={scanQty} onChange={(e) => setScanQty(Math.max(1, Number(e.target.value)))} className="w-20 rounded-xl border px-2 py-1.5 text-center font-bold" />
                <button
                  disabled={!canAction("scans.create") || !scanInput.trim()}
                  onClick={() => void submitScan(scanInput)}
                  className="flex-1 py-2.5 rounded-xl bg-orange-600 text-white font-bold disabled:opacity-40"
                >
                  تسجيل البيع بالـ Scan
                </button>
              </div>
              {scanMsg && (
                <div className={`p-3 rounded-xl font-bold ${scanMsg.ok ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-800"}`}>
                  {scanMsg.text}
                </div>
              )}
            </div>

            <div className="lg:col-span-7 bg-white p-4 rounded-2xl border border-slate-200 space-y-2">
              <h3 className="font-extrabold text-sm">آخر مبيعات الـ Scan</h3>
              <div className="overflow-x-auto max-h-96">
                <table className="w-full text-right">
                  <thead className="bg-slate-50 border-b font-bold">
                    <tr>
                      <th className="p-2">التوقيت</th>
                      <th className="p-2">البائع</th>
                      <th className="p-2">الصنف</th>
                      <th className="p-2">الكمية</th>
                      <th className="p-2">السعر</th>
                      <th className="p-2">العمولة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {scanData.scans.map((s) => (
                      <tr key={String(s.id)}>
                        <td className="p-2">{fmtDateTime(String(s.scannedAt))}</td>
                        <td className="p-2 font-bold">{String(s.salesmanName)}</td>
                        <td className="p-2">{String(s.itemName)}</td>
                        <td className="p-2">{fmtQty(Number(s.quantity))}</td>
                        <td className="p-2 font-bold">{fmtCurrency(Number(s.unitPrice) * Number(s.quantity))}</td>
                        <td className="p-2 font-extrabold text-emerald-700">{fmtCurrency(Number(s.commissionAmount))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {tab === "commissions" && (
          <div className="bg-white p-4 rounded-2xl border border-slate-200 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-extrabold text-sm flex items-center gap-1.5">
                <Award className="w-4 h-4 text-orange-600" />
                <span>تقرير عمولات البائعين الشهري</span>
              </h3>
              <input type="month" value={monthFilter} onChange={(e) => setMonthFilter(e.target.value)} className="rounded-xl border px-3 py-1.5 font-bold" />
            </div>
            <table className="w-full text-right">
              <thead className="bg-slate-50 border-b font-bold">
                <tr>
                  <th className="p-2.5">البائع</th>
                  <th className="p-2.5">نظام العمولة</th>
                  <th className="p-2.5">عدد الحركات</th>
                  <th className="p-2.5">إجمالي القطع</th>
                  <th className="p-2.5">إجمالي المبيعات</th>
                  <th className="p-2.5">العمولة المستحقة</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {scanData.summary.map((row) => (
                  <tr key={String(row.userId)}>
                    <td className="p-2.5 font-extrabold">{String(row.displayName)}</td>
                    <td className="p-2.5">{String(row.commissionType)} ({String(row.commissionRate)})</td>
                    <td className="p-2.5">{String(row.scansCount)}</td>
                    <td className="p-2.5">{fmtQty(Number(row.totalQty))}</td>
                    <td className="p-2.5 font-bold text-blue-800">{fmtCurrency(Number(row.totalSales))}</td>
                    <td className="p-2.5 font-extrabold text-emerald-700 text-sm">{fmtCurrency(Number(row.totalCommission))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === "shifts" && (
          <div className="space-y-4">
            {canAction("shifts.manage") && (
              <div className="bg-white p-4 rounded-2xl border border-slate-200 flex flex-wrap items-end gap-3">
                <div>
                  <label className="block font-bold mb-1">رصيد بداية الدرج (العهدة)</label>
                  <input type="number" min="0" value={openingCash} onChange={(e) => setOpeningCash(Number(e.target.value))} className="rounded-xl border px-3 py-2 font-bold w-36" />
                </div>
                <div>
                  <label className="block font-bold mb-1">الخزينة</label>
                  <select value={shiftTreasury} onChange={(e) => setShiftTreasury(e.target.value)} className="rounded-xl border px-3 py-2 font-bold">
                    {treasuries.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </select>
                </div>
                <button onClick={() => void openShift()} className="px-4 py-2 rounded-xl bg-blue-700 text-white font-bold flex items-center gap-1.5">
                  <Clock className="w-4 h-4" />
                  <span>فتح وردية (شيفت) جديدة</span>
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {shiftsList.map((s) => (
                <div key={String(s.id)} className="bg-white p-4 rounded-2xl border border-slate-200 space-y-2">
                  <div className="flex justify-between items-center border-b pb-2">
                    <span className="font-extrabold text-sm">شيفت #{String(s.shiftNumber)} — {String(s.userName)}</span>
                    <span className={`px-2.5 py-0.5 rounded-full font-bold ${s.status === "open" ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-600"}`}>
                      {s.status === "open" ? "مفتوح الآن" : "مغلق"}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 text-slate-600">
                    <div>الخزينة: <strong>{String(s.treasuryName)}</strong></div>
                    <div>عدد الفواتير: <strong>{String(s.invoiceCount)}</strong></div>
                    <div>مبيعات نقدية: <strong className="text-emerald-700">{fmtCurrency(Number(s.cashSales))}</strong></div>
                    <div>مبيعات آجلة: <strong className="text-amber-700">{fmtCurrency(Number(s.creditSales))}</strong></div>
                    <div>المرتجع النقدي: <strong className="text-rose-700">{fmtCurrency(Number(s.returnsCash))}</strong></div>
                    <div>النقدية المتوقعة بالدرج: <strong className="text-blue-800">{fmtCurrency(Number(s.expectedCash))}</strong></div>
                  </div>
                  {s.status === "open" ? (
                    <div className="flex gap-2 pt-2 border-t items-center">
                      <input
                        type="number"
                        value={actualCashInput[String(s.id)] ?? Number(s.expectedCash)}
                        onChange={(e) => setActualCashInput((p) => ({ ...p, [String(s.id)]: Number(e.target.value) }))}
                        className="w-32 rounded-xl border px-2.5 py-1.5 font-bold"
                      />
                      <button
                        onClick={() => void closeShift(String(s.id), Number(s.expectedCash))}
                        className="flex-1 py-1.5 rounded-xl bg-slate-900 text-white font-bold flex items-center justify-center gap-1"
                      >
                        <CheckCircle2 className="w-4 h-4" /> إغلاق وتقفيل الشيفت
                      </button>
                    </div>
                  ) : (
                    <div className="text-[11px] bg-slate-50 p-2 rounded-xl flex justify-between">
                      <span>الفعلي: <strong>{fmtCurrency(Number(s.actualCash))}</strong></span>
                      <span>الفارق (عجز/زيادة): <strong>{fmtCurrency(Number(s.cashDiff))}</strong></span>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
