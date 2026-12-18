"use client";

import React, { useMemo, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { SahlPageHeader } from "@/components/SahlPageHeader";
import { useErp } from "@/context/ErpContext";
import { Save, Calculator, CheckCircle2 } from "lucide-react";

export default function BatchPricingPage() {
  const { bootstrap, canAction, fmtCurrency, refreshSessionAndData, beep } = useErp();
  const items = bootstrap?.items || [];
  const categories = bootstrap?.categories || [];
  const priceTiers = bootstrap?.priceTiers || [];
  const showCosts = canAction("items.view_cost");
  const canEditPrices = canAction("items.batch_price") && canAction("items.edit_price");

  const [categoryId, setCategoryId] = useState("all");
  const [search, setSearch] = useState("");
  const [calcType, setCalcType] = useState<"percent" | "fixed">("percent");
  const [sourceField, setSourceField] = useState("sell_price");
  const [targetField, setTargetField] = useState("sell_price");
  const [tierId, setTierId] = useState("tier-retail");
  const [deltaValue, setDeltaValue] = useState<number>(10);
  const [roundToInt, setRoundToInt] = useState(true);
  const [ignoreZero, setIgnoreZero] = useState(true);
  const [takeBackupFirst, setTakeBackupFirst] = useState(true);
  const [manualEdits, setManualEdits] = useState<Record<string, { defaultSellPrice?: number; minSellPrice?: number; defaultDiscountPct?: number }>>({});
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((i) => {
      if (categoryId !== "all" && i.categoryId !== categoryId) return false;
      if (q && !`${i.nameAr} ${i.barcode || ""} ${i.itemNumber}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [items, categoryId, search]);

  async function applyFormula() {
    if (!confirm(`سيتم تطبيق التعديل الجماعي على ${filtered.length} صنف${takeBackupFirst ? " بعد أخذ نسخة احتياطية" : ""}. هل أنت متأكد؟`)) return;
    setBusy(true);
    setMsg("");
    try {
      const res = await fetch("/api/items/batch-price", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "formula",
          calcType,
          sourceField,
          targetField,
          tierId,
          value: deltaValue,
          roundToInt,
          ignoreZero,
          categoryId,
          takeBackupFirst,
        }),
      });
      const d = await res.json();
      if (res.ok) {
        beep("save");
        setMsg(`تم تحديث أسعار ${d.updatedCount} صنف بنجاح.`);
        await refreshSessionAndData(true);
      } else {
        setMsg(d.error || "حدث خطأ");
      }
    } finally {
      setBusy(false);
    }
  }

  async function saveManualEdits() {
    const edits = Object.entries(manualEdits).map(([itemId, val]) => ({ itemId, ...val }));
    if (edits.length === 0) return;
    setBusy(true);
    try {
      const res = await fetch("/api/items/batch-price", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "manual", edits, takeBackupFirst }),
      });
      const d = await res.json();
      if (res.ok) {
        beep("save");
        setManualEdits({});
        setMsg(`تم حفظ ${d.updatedCount} تعديل يدوي ومزامنة الأسعار مع Joe Store.`);
        await refreshSessionAndData(true);
      } else {
        setMsg(d.error || "حدث خطأ");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <AppShell pageKey="pricing" title="شاشة تعديل أسعار البيع الجماعية">
      <div className="space-y-3">
        <SahlPageHeader title="تعديل أسعار البيع الجماعية" />
        {/* Formula Calculator Card (Video 9) */}
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-3 text-xs">
          <h2 className="font-extrabold text-sm text-slate-900 flex items-center gap-1.5">
            <Calculator className="w-4 h-4 text-blue-700" />
            <span>حاسبة تعديل الأسعار الجماعية (بنسبة % أو قيمة +/-)</span>
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
            <div>
              <label className="block font-bold mb-1">النطاق (التصنيف)</label>
              <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className="w-full rounded-xl border border-slate-300 px-2.5 py-2">
                <option value="all">جميع الأصناف</option>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.nameAr}</option>)}
              </select>
            </div>
            <div>
              <label className="block font-bold mb-1">1. نوع الحساب</label>
              <select value={calcType} onChange={(e) => setCalcType(e.target.value as "percent" | "fixed")} className="w-full rounded-xl border border-slate-300 px-2.5 py-2 font-bold">
                <option value="percent">نسبة مئوية (%)</option>
                <option value="fixed">قيمة ثابتة</option>
              </select>
            </div>
            <div>
              <label className="block font-bold mb-1">2. مبني على</label>
              <select value={sourceField} onChange={(e) => setSourceField(e.target.value)} className="w-full rounded-xl border border-slate-300 px-2.5 py-2">
                <option value="sell_price">سعر البيع الحالي</option>
                {showCosts && <option value="weighted_avg_cost">متوسط سعر الشراء</option>}
                {showCosts && <option value="last_purchase_price">آخر سعر شراء</option>}
                {showCosts && <option value="last_purchase_net_price">آخر سعر شراء صافي</option>}
              </select>
            </div>
            <div>
              <label className="block font-bold mb-1">3. تعديل في</label>
              <select value={targetField} onChange={(e) => setTargetField(e.target.value)} className="w-full rounded-xl border border-slate-300 px-2.5 py-2">
                <option value="sell_price">سعر البيع</option>
                <option value="min_sell_price">أقل سعر بيع</option>
                <option value="discount_pct">نسبة الخصم %</option>
              </select>
            </div>
            <div>
              <label className="block font-bold mb-1">مستوى السعر</label>
              <select value={tierId} onChange={(e) => setTierId(e.target.value)} className="w-full rounded-xl border border-slate-300 px-2.5 py-2">
                {priceTiers.map((t) => <option key={t.id} value={t.id}>{t.nameAr}</option>)}
              </select>
            </div>
            <div>
              <label className="block font-bold mb-1">القيمة (+/-)</label>
              <input type="number" step="any" value={deltaValue} onChange={(e) => setDeltaValue(Number(e.target.value))} className="w-full rounded-xl border border-slate-300 px-2.5 py-2 font-bold text-center" />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t">
            <div className="flex flex-wrap gap-4">
              <label className="flex items-center gap-1.5 font-semibold cursor-pointer">
                <input type="checkbox" checked={roundToInt} onChange={(e) => setRoundToInt(e.target.checked)} />
                <span>تقريب السعر إلى رقم صحيح</span>
              </label>
              <label className="flex items-center gap-1.5 font-semibold cursor-pointer">
                <input type="checkbox" checked={ignoreZero} onChange={(e) => setIgnoreZero(e.target.checked)} />
                <span>تجاهل حساب السعر في حالة الصفر</span>
              </label>
              <label className="flex items-center gap-1.5 font-semibold cursor-pointer text-emerald-800">
                <input type="checkbox" checked={takeBackupFirst} onChange={(e) => setTakeBackupFirst(e.target.checked)} />
                <span>أخذ لقطة Backup قبل التعديل</span>
              </label>
            </div>
            <button
              disabled={busy || !canEditPrices}
              onClick={() => void applyFormula()}
              className="px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold disabled:opacity-50"
            >
              تطبيق وحساب الأسعار ({filtered.length} صنف)
            </button>
          </div>
          {!canEditPrices && (
            <div className="bg-amber-50 border border-amber-200 text-amber-900 px-3 py-2 rounded-xl font-bold">
              مقفل: تعديل أسعار المنتجات مخصص للأدمن افتراضياً (يمكن فتح صلاحية «تعديل سعر البيع للمنتجات» من الإعدادات).
            </div>
          )}
          {msg && (
            <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-3 py-2 rounded-xl font-bold flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4" />
              <span>{msg}</span>
            </div>
          )}
        </div>

        {/* Manual Arrow-Key Table */}
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="بحث في الجدول للتعديل السريع..."
              className="w-64 rounded-xl border border-slate-300 px-3 py-1.5"
            />
            {Object.keys(manualEdits).length > 0 && (
              <button
                onClick={() => void saveManualEdits()}
                disabled={busy}
                className="px-4 py-2 rounded-xl bg-emerald-600 text-white font-bold flex items-center gap-1"
              >
                <Save className="w-4 h-4" />
                <span>حفظ التعديلات اليدوية ({Object.keys(manualEdits).length})</span>
              </button>
            )}
          </div>
          <div className="overflow-x-auto max-h-[60vh]">
            <table className="w-full text-right">
              <thead className="bg-slate-50 border-b text-slate-600 font-bold sticky top-0">
                <tr>
                  <th className="p-2">رقم</th>
                  <th className="p-2">الصنف</th>
                  {showCosts && <th className="p-2">متوسط الشراء</th>}
                  <th className="p-2">سعر البيع</th>
                  <th className="p-2">أقل سعر بيع</th>
                  <th className="p-2">نسبة الخصم %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.slice(0, 120).map((it) => {
                  const ed = manualEdits[it.id] || {};
                  return (
                    <tr key={it.id} className="hover:bg-slate-50">
                      <td className="p-2 font-mono text-slate-400">#{it.itemNumber}</td>
                      <td className="p-2 font-bold">{it.nameAr}</td>
                      {showCosts && <td className="p-2 text-slate-500">{fmtCurrency(it.weightedAvgCost)}</td>}
                      <td className="p-1.5">
                        <input
                          type="number"
                          step="any"
                          disabled={!canEditPrices}
                          value={ed.defaultSellPrice ?? it.defaultSellPrice}
                          onChange={(e) =>
                            setManualEdits((p) => ({ ...p, [it.id]: { ...p[it.id], defaultSellPrice: Number(e.target.value) } }))
                          }
                          className="w-24 rounded-lg border border-slate-300 px-2 py-1 font-bold text-center disabled:bg-slate-100"
                        />
                      </td>
                      <td className="p-1.5">
                        <input
                          type="number"
                          step="any"
                          disabled={!canEditPrices}
                          value={ed.minSellPrice ?? it.minSellPrice}
                          onChange={(e) =>
                            setManualEdits((p) => ({ ...p, [it.id]: { ...p[it.id], minSellPrice: Number(e.target.value) } }))
                          }
                          className="w-24 rounded-lg border border-slate-300 px-2 py-1 text-center disabled:bg-slate-100"
                        />
                      </td>
                      <td className="p-1.5">
                        <input
                          type="number"
                          step="any"
                          disabled={!canEditPrices}
                          value={ed.defaultDiscountPct ?? it.defaultDiscountPct}
                          onChange={(e) =>
                            setManualEdits((p) => ({ ...p, [it.id]: { ...p[it.id], defaultDiscountPct: Number(e.target.value) } }))
                          }
                          className="w-20 rounded-lg border border-slate-300 px-2 py-1 text-center disabled:bg-slate-100"
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
