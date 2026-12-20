"use client";

import React, { useMemo, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { SahlPageHeader } from "@/components/SahlPageHeader";
import { useErp } from "@/context/ErpContext";
import { Save, Calculator, CheckCircle2 } from "lucide-react";
import { formatCategoryLabel } from "@/lib/format";
import { searchErpItems } from "@/lib/nlp-search";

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
    const q = search.trim();
    const byCat = categoryId === "all" ? items : items.filter((i) => i.categoryId === categoryId);
    if (!q) return byCat;
    return searchErpItems(items, q, { categoryFilter: categoryId, topK: items.length }).results.map((h) => h.item);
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
    <AppShell pageKey="pricing" title="تعديل أسعار البيع">
      <div className="space-y-2 text-xs">
        <SahlPageHeader
          title="تعديل أسعار البيع"
          onRefresh={() => void refreshSessionAndData(true)}
          leftActions={
            Object.keys(manualEdits).length > 0 ? (
              <button
                type="button"
                onClick={() => void saveManualEdits()}
                disabled={busy}
                className="sahl-btn-green px-4 py-1.5 text-xs flex items-center gap-1.5"
              >
                <Save className="w-3.5 h-3.5" />
                <span>حفظ ({Object.keys(manualEdits).length})</span>
              </button>
            ) : null
          }
        />

        {/* Signature Green Instruction Bar (33c_batch_pricing_real.png) */}
        <div className="bg-[#1AB353] text-white px-4 py-2 rounded-[2px] border border-[#149643] font-extrabold text-center text-xs">
          يمكنك تعديل أسعار البيع مباشرة أمام كل صنف، أو حسابها تلقائياً بإضافة نسبة أو قيمة
        </div>

        {/* Manual Arrow-Key Grid with Sahl Gold Editable Columns */}
        <div className="sahl-panel p-2.5 bg-white space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="بحث بالاسم أو الباركود للتعديل المباشر..."
                className="sahl-input w-64 px-2.5 py-1.5 font-bold"
              />
              <select
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="sahl-input px-2.5 py-1.5 font-bold"
              >
                <option value="all">التصنيف: جميع الأصناف</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>{formatCategoryLabel(c.nameAr)}</option>
                ))}
              </select>
            </div>
            <span className="text-[11px] font-bold text-slate-500">عرض {Math.min(120, filtered.length)} من {filtered.length} صنف</span>
          </div>

          <div className="overflow-x-auto max-h-[50vh] border border-[#D4D8DF]">
            <table className="sahl-grid">
              <thead>
                <tr>
                  <th>رقم الصنف</th>
                  <th>اسم الصنف</th>
                  {showCosts && <th>متوسط سعر الشراء</th>}
                  {showCosts && <th>آخر سعر شراء</th>}
                  <th className="bg-[#F5D23B]/45">سعر البيع</th>
                  <th className="bg-[#F5D23B]/45">نسبة الخصم %</th>
                  <th className="bg-[#F5D23B]/45">أقل سعر بيع</th>
                  <th>الكمية</th>
                </tr>
              </thead>
              <tbody>
                {filtered.slice(0, 120).map((it) => {
                  const ed = manualEdits[it.id] || {};
                  return (
                    <tr key={it.id}>
                      <td className="font-mono font-bold">#{it.itemNumber}</td>
                      <td className="font-extrabold">{it.nameAr}</td>
                      {showCosts && <td>{fmtCurrency(it.weightedAvgCost)}</td>}
                      {showCosts && <td>{fmtCurrency(it.lastPurchasePrice || 0)}</td>}
                      <td className="bg-[#FEF3C7]/60 p-1">
                        <input
                          type="number"
                          step="any"
                          disabled={!canEditPrices}
                          value={ed.defaultSellPrice ?? it.defaultSellPrice}
                          onChange={(e) =>
                            setManualEdits((p) => ({ ...p, [it.id]: { ...p[it.id], defaultSellPrice: Number(e.target.value) } }))
                          }
                          className="sahl-input w-24 px-2 py-1 font-black text-center disabled:bg-slate-100"
                        />
                      </td>
                      <td className="bg-[#FEF3C7]/60 p-1">
                        <input
                          type="number"
                          step="any"
                          disabled={!canEditPrices}
                          value={ed.defaultDiscountPct ?? it.defaultDiscountPct}
                          onChange={(e) =>
                            setManualEdits((p) => ({ ...p, [it.id]: { ...p[it.id], defaultDiscountPct: Number(e.target.value) } }))
                          }
                          className="sahl-input w-20 px-2 py-1 text-center font-bold disabled:bg-slate-100"
                        />
                      </td>
                      <td className="bg-[#FEF3C7]/60 p-1">
                        <input
                          type="number"
                          step="any"
                          disabled={!canEditPrices}
                          value={ed.minSellPrice ?? it.minSellPrice}
                          onChange={(e) =>
                            setManualEdits((p) => ({ ...p, [it.id]: { ...p[it.id], minSellPrice: Number(e.target.value) } }))
                          }
                          className="sahl-input w-24 px-2 py-1 text-center font-bold disabled:bg-slate-100"
                        />
                      </td>
                      <td className="font-bold text-slate-600">{it.quantity}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Bottom 4-Step Formula Wizard Panel (matching bottom half of 33c_batch_pricing_real.png) */}
        <div className="bg-[#EAECEF] border border-[#CFD5DE] rounded-[2px] p-3 space-y-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-start">
            {/* Step 1: طريقة الحساب */}
            <div className="lg:col-span-2 space-y-1.5">
              <div className="flex items-center gap-1.5 font-black text-slate-800">
                <span className="w-5 h-5 bg-[#F5D23B] text-slate-950 flex items-center justify-center rounded-[2px] text-[11px]">1</span>
                <span>طريقة الحساب</span>
              </div>
              <div className="space-y-1 bg-white p-2 rounded-[2px] border border-[#CFD5DE]">
                <label className="flex items-center gap-1.5 font-bold cursor-pointer">
                  <input type="radio" checked={calcType === "percent"} onChange={() => setCalcType("percent")} />
                  <span>إضافة نسبة مئوية</span>
                </label>
                <label className="flex items-center gap-1.5 font-bold cursor-pointer">
                  <input type="radio" checked={calcType === "fixed"} onChange={() => setCalcType("fixed")} />
                  <span>إضافة قيمة ثابتة</span>
                </label>
              </div>
            </div>

            {/* Step 2: إلى */}
            <div className="lg:col-span-3 space-y-1.5">
              <div className="flex items-center gap-1.5 font-black text-slate-800">
                <span className="w-5 h-5 bg-[#F5D23B] text-slate-950 flex items-center justify-center rounded-[2px] text-[11px]">2</span>
                <span>إلى (المصدر)</span>
              </div>
              <div className="grid grid-cols-2 gap-1 bg-white p-2 rounded-[2px] border border-[#CFD5DE]">
                {[
                  { id: "sell_price", label: "سعر البيع الحالى", show: true },
                  { id: "weighted_avg_cost", label: "متوسط الشراء", show: showCosts },
                  { id: "last_purchase_net_price", label: "آخر شراء صافي", show: showCosts },
                  { id: "last_purchase_price", label: "آخر سعر شراء", show: showCosts },
                ]
                  .filter((o) => o.show)
                  .map((opt) => (
                    <label key={opt.id} className="flex items-center gap-1 font-bold cursor-pointer">
                      <input type="radio" checked={sourceField === opt.id} onChange={() => setSourceField(opt.id)} />
                      <span>{opt.label}</span>
                    </label>
                  ))}
              </div>
            </div>

            {/* Step 3: حدد الحقول والقيمة */}
            <div className="lg:col-span-4 space-y-1.5">
              <div className="flex items-center gap-1.5 font-black text-slate-800">
                <span className="w-5 h-5 bg-[#F5D23B] text-slate-950 flex items-center justify-center rounded-[2px] text-[11px]">3</span>
                <span>حدد الحقول والقيمة (+/-)</span>
              </div>
              <div className="grid grid-cols-3 gap-2 bg-white p-2 rounded-[2px] border border-[#CFD5DE]">
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 mb-0.5">الحقل المستهدف</label>
                  <select value={targetField} onChange={(e) => setTargetField(e.target.value)} className="sahl-input w-full px-1.5 py-1 font-bold">
                    <option value="sell_price">سعر البيع</option>
                    <option value="min_sell_price">أقل سعر</option>
                    <option value="discount_pct">نسبة الخصم %</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 mb-0.5">قائمة الأسعار</label>
                  <select value={tierId} onChange={(e) => setTierId(e.target.value)} className="sahl-input w-full px-1.5 py-1 font-bold">
                    {priceTiers.map((t) => <option key={t.id} value={t.id}>{t.nameAr}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 mb-0.5">النسبة / القيمة</label>
                  <input
                    type="number"
                    step="any"
                    value={deltaValue}
                    onChange={(e) => setDeltaValue(Number(e.target.value))}
                    className="sahl-input w-full px-2 py-1 font-black text-center"
                  />
                </div>
              </div>
            </div>

            {/* Step 4: خيارات أخرى + زر حساب أسعار البيع */}
            <div className="lg:col-span-3 space-y-1.5">
              <div className="font-black text-slate-800">خيارات أخرى</div>
              <div className="space-y-1 text-[11px]">
                <label className="flex items-center gap-1.5 font-bold cursor-pointer">
                  <input type="checkbox" checked={roundToInt} onChange={(e) => setRoundToInt(e.target.checked)} />
                  <span>تقريب السعر إلى رقم صحيح</span>
                </label>
                <label className="flex items-center gap-1.5 font-bold cursor-pointer">
                  <input type="checkbox" checked={ignoreZero} onChange={(e) => setIgnoreZero(e.target.checked)} />
                  <span>تجاهل حساب السعر في حالة الصفر</span>
                </label>
                <label className="flex items-center gap-1.5 font-bold cursor-pointer text-[#169F47]">
                  <input type="checkbox" checked={takeBackupFirst} onChange={(e) => setTakeBackupFirst(e.target.checked)} />
                  <span>أخذ Backup قبل التعديل</span>
                </label>
                <button
                  disabled={busy || !canEditPrices}
                  onClick={() => void applyFormula()}
                  className="sahl-tile w-full py-2 px-3 mt-1 bg-[#D8DCE3] hover:bg-[#F5D23B] text-slate-950 font-black flex items-center justify-center gap-2 border border-slate-400"
                >
                  <Calculator className="w-4 h-4" />
                  <span>حساب أسعار البيع ({filtered.length} صنف)</span>
                </button>
              </div>
            </div>
          </div>

          {!canEditPrices && (
            <div className="bg-amber-50 border border-amber-300 text-amber-900 px-3 py-1.5 rounded-[2px] font-bold">
              مقفل: تعديل أسعار المنتجات مخصص للأدمن افتراضياً (يمكن فتح صلاحية «تعديل سعر البيع للمنتجات» من الإعدادات).
            </div>
          )}
          {msg && (
            <div className="bg-[#E8FAEE] border border-[#8AD7A4] text-[#0E6D31] px-3 py-1.5 rounded-[2px] font-extrabold flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4" />
              <span>{msg}</span>
            </div>
          )}
        </div>
      </div>
    </AppShell>
  );
}
