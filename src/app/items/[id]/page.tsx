"use client";

import React, { use, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AppShell } from "@/components/AppShell";
import { SahlPageHeader } from "@/components/SahlPageHeader";
import { useErp } from "@/context/ErpContext";
import { simulatePromoOffer } from "@/lib/accounting";
import { buildBarcodeSvgString } from "@/lib/barcode";
import { ArrowRight, TrendingUp, AlertTriangle, CheckCircle2, Sparkles, Edit3, Save, Lock } from "lucide-react";

export default function ItemDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { canAction, canTab, fmtCurrency, fmtQty, fmtDateTime, fmtDate, beep, refreshSessionAndData } = useErp();

  const [period, setPeriod] = useState<"month" | "all" | "custom">("all");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  const [promoDiscountPct, setPromoDiscountPct] = useState(15);
  const [allocatedOverhead, setAllocatedOverhead] = useState(0);

  const [editOpen, setEditOpen] = useState(false);
  const [editNameAr, setEditNameAr] = useState("");
  const [editPrice, setEditPrice] = useState(0);
  const [editQty, setEditQty] = useState(0);
  const [editBarcode, setEditBarcode] = useState("");
  const [editSaving, setEditSaving] = useState(false);
  const [editMsg, setEditMsg] = useState("");

  const loadData = useCallback(async () => {
    const qs = new URLSearchParams({ period });
    if (period === "custom" && fromDate) qs.set("from", fromDate);
    if (period === "custom" && toDate) qs.set("to", toDate);
    const res = await fetch(`/api/items/${id}?${qs.toString()}`, { cache: "no-store" });
    if (res.ok) {
      setData(await res.json());
    }
  }, [id, period, fromDate, toDate]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const item = (data?.item as Record<string, unknown>) || null;
  const intel = (data?.intelligence as Record<string, unknown>) || null;
  const movements = (data?.movements as Array<Record<string, unknown>>) || [];
  const batches = (data?.batches as Array<Record<string, unknown>>) || [];
  const priceHistory = (data?.priceHistory as Array<Record<string, unknown>>) || [];
  const damageRows = (data?.damageAndComplaints as Array<Record<string, unknown>>) || [];
  const showCosts = canAction("items.view_cost");

  const canEditName = canAction("items.edit_name");
  const canEditPrice = canAction("items.edit_price");
  const canEditQty = canAction("items.edit_quantity");
  const canEditBarcode = canAction("items.edit_barcode");
  const canEditAnyField = canEditName || canEditPrice || canEditQty || canEditBarcode;

  useEffect(() => {
    if (item) {
      setEditNameAr(String(item.nameAr || ""));
      setEditPrice(Number(item.defaultSellPrice || 0));
      setEditQty(Number(item.totalQty || 0));
      setEditBarcode(String(item.barcode || ""));
    }
  }, [item]);

  async function saveSingleItemEdits(e: React.FormEvent) {
    e.preventDefault();
    if (!item) return;
    setEditSaving(true);
    setEditMsg("");
    try {
      const payload: Record<string, unknown> = { id: item.id };
      if (canEditName && editNameAr.trim() !== String(item.nameAr || "")) payload.nameAr = editNameAr.trim();
      if (canEditPrice && editPrice !== Number(item.defaultSellPrice || 0)) payload.defaultSellPrice = editPrice;
      if (canEditQty && editQty !== Number(item.totalQty || 0)) payload.currentQty = editQty;
      if (canEditBarcode && editBarcode.trim() !== String(item.barcode || "")) payload.barcode = editBarcode.trim() || null;

      const res = await fetch("/api/items", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const d = await res.json();
      if (!res.ok) {
        beep("error");
        setEditMsg(d.error || "فشل حفظ التعديلات");
        return;
      }
      beep("save");
      setEditMsg("تم حفظ التعديلات ومزامنتها مع Joe Store بنجاح.");
      await Promise.all([loadData(), refreshSessionAndData(true)]);
    } finally {
      setEditSaving(false);
    }
  }

  const activeBatch = batches.find((b) => Number(b.remainingQty) > 0) || batches[0];
  const promoSim =
    item && activeBatch && showCosts
      ? simulatePromoOffer({
          totalBatchCost: Number(activeBatch.totalCost),
          revenueAlreadyCollected: Number(activeBatch.revenueCollected),
          remainingQty: Number(activeBatch.remainingQty),
          regularUnitPrice: Number(item.defaultSellPrice),
          proposedDiscountPct: promoDiscountPct,
          allocatedOverheadCost: allocatedOverhead,
        })
      : null;

  return (
    <AppShell pageKey="item_intel" title="ملف ذكاء المنتج وحركة الصنف">
      {!item ? (
        <div className="bg-white p-8 rounded-2xl text-center text-slate-500">جاري تحميل بيانات الصنف...</div>
      ) : (
        <div className="space-y-3">
          <SahlPageHeader title={`ملف الصنف: ${String(item.nameAr)}`} onRefresh={() => void loadData()} />
          {/* Header Banner */}
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Link href="/items" className="text-blue-700 hover:underline text-xs font-bold flex items-center gap-1">
                  <ArrowRight className="w-3.5 h-3.5" /> البضاعة
                </Link>
                <span className="text-slate-300">/</span>
                <span className="text-xs font-mono text-slate-500">#{String(item.itemNumber)}</span>
              </div>
              <h2 className="text-xl font-extrabold text-slate-900">{String(item.nameAr)}</h2>
              <p className="text-xs text-slate-500">
                التصنيف: <strong>{String(item.categoryName)}</strong> | الباركود:{" "}
                <strong className="font-mono">{String(item.barcode || "—")}</strong> | المتاح:{" "}
                <strong className="text-emerald-700">{fmtQty(Number(item.totalQty))}</strong>
              </p>
            </div>
            {Boolean(item.barcode) && (
              <div
                className="w-44 border rounded-xl p-2 bg-white"
                dangerouslySetInnerHTML={{ __html: buildBarcodeSvgString(String(item.barcode), 36) }}
              />
            )}
            {canEditAnyField && (
              <button
                onClick={() => setEditOpen((v) => !v)}
                className="px-3.5 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold flex items-center gap-1.5"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>{editOpen ? "إغلاق التعديل" : "تعديل الاسم / السعر / الكمية / الباركود"}</span>
              </button>
            )}
          </div>

          {editOpen && canEditAnyField && (
            <form onSubmit={(e) => void saveSingleItemEdits(e)} className="bg-white p-4 rounded-2xl border border-blue-200 shadow-xs space-y-3 text-xs">
              <h3 className="font-extrabold text-sm text-blue-950">تعديل بيانات المنتج الأساسية (يتزامن فورياً مع متجر Joe Store)</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="font-bold mb-1 flex items-center gap-1">
                    <span>الاسم</span>
                    {!canEditName && <Lock className="w-3 h-3 text-amber-600" />}
                  </label>
                  <input
                    type="text"
                    disabled={!canEditName}
                    value={editNameAr}
                    onChange={(e) => setEditNameAr(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 font-bold disabled:bg-slate-100"
                  />
                </div>
                <div>
                  <label className="font-bold mb-1 flex items-center gap-1">
                    <span>سعر البيع</span>
                    {!canEditPrice && <Lock className="w-3 h-3 text-amber-600" />}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    disabled={!canEditPrice}
                    value={editPrice}
                    onChange={(e) => setEditPrice(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 font-bold disabled:bg-slate-100"
                  />
                </div>
                <div>
                  <label className="font-bold mb-1 flex items-center gap-1">
                    <span>الكمية الحالية بالمخزن</span>
                    {!canEditQty && <Lock className="w-3 h-3 text-amber-600" />}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    disabled={!canEditQty}
                    value={editQty}
                    onChange={(e) => setEditQty(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 font-bold disabled:bg-slate-100"
                  />
                </div>
                <div>
                  <label className="font-bold mb-1 flex items-center gap-1">
                    <span>الباركود</span>
                    {!canEditBarcode && <Lock className="w-3 h-3 text-amber-600" />}
                  </label>
                  <input
                    type="text"
                    disabled={!canEditBarcode}
                    value={editBarcode}
                    onChange={(e) => setEditBarcode(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono disabled:bg-slate-100"
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                {editMsg && <span className="font-bold text-emerald-700">{editMsg}</span>}
                <button
                  type="submit"
                  disabled={editSaving}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold flex items-center gap-1 mr-auto"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{editSaving ? "جاري الحفظ..." : "حفظ التعديلات ومزامنة المتجر"}</span>
                </button>
              </div>
            </form>
          )}

          {/* Voice 2: Decision Recommendations & Product Intelligence */}
          {canTab("item_intel", "decision") && intel && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-5 bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-2.5">
                <h3 className="font-extrabold text-sm text-slate-900 flex items-center gap-1.5">
                  <TrendingUp className="w-4 h-4 text-blue-700" />
                  <span>خلاصة القرار التنفيذي لهذا المنتج</span>
                </h3>
                {((intel.recommendations as Array<{ level: string; title: string; detail: string }>) || []).map((rec, i) => (
                  <div
                    key={i}
                    className={`p-3 rounded-xl border text-xs space-y-1 ${
                      rec.level === "danger"
                        ? "bg-red-50 border-red-200 text-red-900"
                        : rec.level === "warning"
                          ? "bg-amber-50 border-amber-200 text-amber-900"
                          : rec.level === "success"
                            ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                            : "bg-blue-50 border-blue-200 text-blue-900"
                    }`}
                  >
                    <div className="font-extrabold flex items-center gap-1.5">
                      {rec.level === "success" ? <CheckCircle2 className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
                      <span>{rec.title}</span>
                    </div>
                    <p>{rec.detail}</p>
                  </div>
                ))}
              </div>

              <div className="lg:col-span-7 grid grid-cols-2 sm:grid-cols-3 gap-3">
                <div className="bg-white p-3.5 rounded-2xl border border-slate-200 text-xs">
                  <span className="text-slate-500">مبيعات آخر 30 يوم</span>
                  <div className="text-lg font-extrabold text-slate-900 mt-1">{fmtQty(Number(intel.soldLast30))} قطعة</div>
                  <div className="text-[11px] text-blue-700">معدل يومي: {String(intel.dailyVelocity)}</div>
                </div>
                <div className="bg-white p-3.5 rounded-2xl border border-slate-200 text-xs">
                  <span className="text-slate-500">عمر المخزون (Aging)</span>
                  <div className="text-lg font-extrabold text-slate-900 mt-1">{String(intel.agingDays)} يوم</div>
                  <div className="text-[11px] text-slate-500">
                    يكفي: {intel.daysOfStockLeft != null ? `${String(intel.daysOfStockLeft)} يوم` : "—"}
                  </div>
                </div>
                <div className="bg-white p-3.5 rounded-2xl border border-slate-200 text-xs">
                  <span className="text-slate-500">نسبة المرتجع والشكاوى</span>
                  <div className="text-lg font-extrabold text-rose-700 mt-1">{String(intel.returnRatePct)}%</div>
                  <div className="text-[11px] text-slate-500">شكاوى مسجلة: {String(intel.complaintsCount)}</div>
                </div>
                <div className="bg-white p-3.5 rounded-2xl border border-slate-200 text-xs">
                  <span className="text-slate-500">نسبة الإهلاك والتوالف</span>
                  <div className="text-lg font-extrabold text-amber-700 mt-1">{String(intel.damageRatePct)}%</div>
                  <div className="text-[11px] text-slate-500">إجمالي التالف: {fmtQty(Number(intel.totalDamagedQty))}</div>
                </div>
                {showCosts && (
                  <>
                    <div className="bg-white p-3.5 rounded-2xl border border-slate-200 text-xs">
                      <span className="text-slate-500">استرداد رأس المال</span>
                      <div className="text-lg font-extrabold text-emerald-700 mt-1">{String(intel.capitalRecoveryPct)}%</div>
                      <div className="text-[11px] text-slate-500">
                        {fmtCurrency(Number(intel.totalBatchRevenue))} / {fmtCurrency(Number(intel.totalInvestedCost))}
                      </div>
                    </div>
                    <div className="bg-white p-3.5 rounded-2xl border border-slate-200 text-xs">
                      <span className="text-slate-500">إجمالي الربح المحقق</span>
                      <div className="text-lg font-extrabold text-emerald-700 mt-1">{fmtCurrency(Number(intel.totalProfitAllTime))}</div>
                      <div className="text-[11px] text-slate-500">المتوسط: {fmtCurrency(Number(item.weightedAvgCost))}</div>
                    </div>
                  </>
                )}
              </div>
            </div>
          )}

          {/* Voice 1: Smart Promo Offer Simulator on Remaining Batch Stock */}
          {canTab("item_intel", "cashflow") && promoSim && activeBatch && (
            <div className="bg-white p-4 rounded-2xl border border-indigo-200 shadow-xs space-y-3 text-xs">
              <h3 className="font-extrabold text-sm text-indigo-900 flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-indigo-600" />
                <span>محاكي العروض الذكية وتغطية رأس المال (دفعة {fmtDate(String(activeBatch.receivedAt))})</span>
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
                <div>
                  <label className="block font-bold mb-1">نسبة الخصم المقترحة على المتبقي (%)</label>
                  <input
                    type="number"
                    min="0"
                    max="95"
                    value={promoDiscountPct}
                    onChange={(e) => setPromoDiscountPct(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 font-bold"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">مصاريف محملة (شحن/سبونسر)</label>
                  <input
                    type="number"
                    min="0"
                    value={allocatedOverhead}
                    onChange={(e) => setAllocatedOverhead(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 font-bold"
                  />
                </div>
                <div className="bg-slate-50 p-2.5 rounded-xl">
                  <div>سعر العرض للقطعة: <strong className="text-blue-800">{fmtCurrency(promoSim.promoUnitPrice)}</strong></div>
                  <div>إيراد المتبقي ({fmtQty(Number(activeBatch.remainingQty))}): <strong>{fmtCurrency(promoSim.projectedPromoRevenue)}</strong></div>
                </div>
                <div className={`p-2.5 rounded-xl font-bold ${promoSim.isLossFree ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-800"}`}>
                  <div>نقطة التعادل المستردة: {promoSim.recoveryPct}%</div>
                  <div>سعر الأمان الأدنى: {fmtCurrency(promoSim.minSafeUnitPrice)}</div>
                  <div>الصافي بعد العرض: {fmtCurrency(promoSim.netOutcomeAfterPromo)}</div>
                </div>
              </div>
            </div>
          )}

          {/* Video 3: Item Movement Report (كشف حركة الصنف) */}
          {canTab("item_intel", "ledger") && (
            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-extrabold text-sm text-slate-900">تقرير حركة الصنف (كشف تفصيلي)</h3>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <select
                    value={period}
                    onChange={(e) => setPeriod(e.target.value as "month" | "all" | "custom")}
                    className="rounded-xl border border-slate-300 px-2.5 py-1.5 font-bold"
                  >
                    <option value="all">الكل</option>
                    <option value="month">الشهر الحالي</option>
                    <option value="custom">فترة مخصصة</option>
                  </select>
                  {period === "custom" && (
                    <>
                      <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="rounded-xl border px-2 py-1" />
                      <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="rounded-xl border px-2 py-1" />
                    </>
                  )}
                  <button onClick={() => void loadData()} className="px-3 py-1.5 rounded-xl bg-blue-700 text-white font-bold">
                    عرض التقرير
                  </button>
                </div>
              </div>

              {Number(data?.priorQty || 0) !== 0 && (
                <div className="bg-blue-50 text-blue-900 px-3 py-2 rounded-xl text-xs font-bold">
                  رصيد سابق مرحّل قبل بداية الفترة: {fmtQty(Number(data?.priorQty))}
                </div>
              )}

              <div className="overflow-x-auto">
                <table className="w-full text-xs text-right">
                  <thead className="bg-slate-50 border-b text-slate-600 font-bold">
                    <tr>
                      <th className="p-2">التاريخ والوقت</th>
                      <th className="p-2">الحركة</th>
                      <th className="p-2">رقم المرجع</th>
                      <th className="p-2">الوارد</th>
                      <th className="p-2">الصادر</th>
                      <th className="p-2">الرصيد</th>
                      <th className="p-2">سعر البيع</th>
                      <th className="p-2">إجمالي البيع</th>
                      {showCosts && <th className="p-2">سعر الشراء</th>}
                      {showCosts && <th className="p-2">إجمالي الشراء</th>}
                      {showCosts && <th className="p-2">الربح</th>}
                      <th className="p-2">ملاحظات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {movements.map((m) => (
                      <tr key={String(m.id)} className="hover:bg-slate-50">
                        <td className="p-2 whitespace-nowrap">{fmtDateTime(String(m.movementDate))}</td>
                        <td className="p-2 font-bold">{String(m.movementType)}</td>
                        <td className="p-2 font-mono">{String(m.refNumber || "—")}</td>
                        <td className="p-2 text-emerald-700 font-bold">{Number(m.qtyIn) > 0 ? fmtQty(Number(m.qtyIn)) : "—"}</td>
                        <td className="p-2 text-rose-700 font-bold">{Number(m.qtyOut) > 0 ? fmtQty(Number(m.qtyOut)) : "—"}</td>
                        <td className="p-2 font-extrabold">{fmtQty(Number(m.balanceAfter))}</td>
                        <td className="p-2">{fmtCurrency(Number(m.unitSellPrice))}</td>
                        <td className="p-2 font-bold">{fmtCurrency(Number(m.totalSell))}</td>
                        {showCosts && <td className="p-2">{fmtCurrency(Number(m.unitCost))}</td>}
                        {showCosts && <td className="p-2">{fmtCurrency(Number(m.totalCost))}</td>}
                        {showCosts && <td className="p-2 font-bold text-emerald-700">{fmtCurrency(Number(m.profit))}</td>}
                        <td className="p-2 text-slate-500">{String(m.notes || "")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Price History & Damage/Complaints */}
          {canTab("item_intel", "damage_history") && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div className="bg-white p-4 rounded-2xl border border-slate-200 space-y-2">
                <h3 className="font-extrabold text-sm">سجل تغيرات الأسعار</h3>
                <div className="divide-y max-h-56 overflow-y-auto">
                  {priceHistory.map((h) => (
                    <div key={String(h.id)} className="py-2 flex justify-between">
                      <span>
                        <strong>{String(h.fieldChanged)}</strong>: {fmtCurrency(Number(h.oldValue))} ←{" "}
                        <strong className="text-blue-700">{fmtCurrency(Number(h.newValue))}</strong>
                      </span>
                      <span className="text-slate-400">{fmtDateTime(String(h.createdAt))}</span>
                    </div>
                  ))}
                  {priceHistory.length === 0 && <p className="text-slate-400 py-4">لا توجد تغيرات مسجلة بعد.</p>}
                </div>
              </div>
              <div className="bg-white p-4 rounded-2xl border border-slate-200 space-y-2">
                <h3 className="font-extrabold text-sm">سجل التوالف والشكاوى</h3>
                <div className="divide-y max-h-56 overflow-y-auto">
                  {damageRows.map((d) => (
                    <div key={String(d.id)} className="py-2 flex justify-between">
                      <span>
                        <strong>{d.entryType === "damage" ? "إهلاك/تلف" : "شكوى"}</strong> ({fmtQty(Number(d.quantity))}) — {String(d.reason)}
                      </span>
                      <span className="text-slate-400">{fmtDateTime(String(d.createdAt))}</span>
                    </div>
                  ))}
                  {damageRows.length === 0 && <p className="text-slate-400 py-4">لا توجد إهلاكات أو شكاوى.</p>}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </AppShell>
  );
}
