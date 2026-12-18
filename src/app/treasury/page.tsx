"use client";

import React, { useCallback, useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { useErp } from "@/context/ErpContext";
import { Wallet, ArrowDownCircle, ArrowUpCircle, CalendarClock } from "lucide-react";

export default function TreasuryPage() {
  const { bootstrap, canAction, canTab, fmtCurrency, fmtDateTime, beep, refreshSessionAndData } = useErp();
  const accounts = bootstrap?.accounts || [];
  const treasuries = bootstrap?.treasuries || [];
  const items = bootstrap?.items || [];

  const [tab, setTab] = useState<"summary" | "transactions" | "vouchers" | "recurring">("summary");
  const [filterTreasury, setFilterTreasury] = useState("all");
  const [fromDate, setFromDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [toDate, setToDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [fromHour, setFromHour] = useState("00:00");
  const [toHour, setToHour] = useState("23:59");
  const [noteQuery, setNoteQuery] = useState("");

  const [data, setData] = useState<{
    summary: Array<Record<string, unknown>>;
    transactions: Array<Record<string, unknown>>;
    vouchers: Array<Record<string, unknown>>;
    expenseCategories: Array<Record<string, unknown>>;
    recurringExpenses: Array<Record<string, unknown>>;
    monthKey: string;
  }>({ summary: [], transactions: [], vouchers: [], expenseCategories: [], recurringExpenses: [], monthKey: "" });

  // Voucher form
  const [voucherType, setVoucherType] = useState<"receipt" | "payment">("receipt");
  const [targetKind, setTargetKind] = useState<"account" | "category">("account");
  const [vAccountId, setVAccountId] = useState("");
  const [vCategoryId, setVCategoryId] = useState("");
  const [newCatName, setNewCatName] = useState("");
  const [costGroup, setCostGroup] = useState("operating");
  const [vTreasuryId, setVTreasuryId] = useState(treasuries[0]?.id || "tr-cash");
  const [vAmount, setVAmount] = useState<number>(0);
  const [vLinkedItemId, setVLinkedItemId] = useState("");
  const [vNotes, setVNotes] = useState("");
  const [msg, setMsg] = useState("");

  const loadData = useCallback(async () => {
    const qs = new URLSearchParams({
      treasuryId: filterTreasury,
      from: fromDate,
      to: toDate,
      fromHour,
      toHour,
      q: noteQuery,
    });
    const res = await fetch(`/api/treasury?${qs.toString()}`, { cache: "no-store" });
    if (res.ok) setData(await res.json());
  }, [filterTreasury, fromDate, toDate, fromHour, toHour, noteQuery]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function submitVoucher(e: React.FormEvent) {
    e.preventDefault();
    setMsg("");
    const res = await fetch("/api/treasury", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        voucherType,
        targetKind,
        accountId: targetKind === "account" ? vAccountId : null,
        categoryId: targetKind === "category" && !newCatName ? vCategoryId : null,
        newCategoryName: targetKind === "category" ? newCatName : undefined,
        costGroup,
        treasuryId: vTreasuryId,
        amount: vAmount,
        linkedItemId: vLinkedItemId || null,
        notes: vNotes,
      }),
    });
    const d = await res.json();
    if (!res.ok) {
      setMsg(d.error || "فشل الحفظ");
      beep("error");
      return;
    }
    beep("save");
    setVAmount(0);
    setNewCatName("");
    setVNotes("");
    setMsg("تم حفظ السند وتحديث الخزينة بنجاح.");
    await refreshSessionAndData(true);
    await loadData();
  }

  return (
    <AppShell pageKey="treasury" title="الخزينة، القبض والصرف، والمصاريف">
      <div className="space-y-4 text-xs">
        {/* Tabs */}
        <div className="flex flex-wrap gap-2">
          {canTab("treasury", "summary") && (
            <button onClick={() => setTab("summary")} className={`px-4 py-2 rounded-xl font-bold ${tab === "summary" ? "bg-cyan-700 text-white" : "bg-white border"}`}>
              ملخص الخزائن
            </button>
          )}
          {canTab("treasury", "transactions") && (
            <button onClick={() => setTab("transactions")} className={`px-4 py-2 rounded-xl font-bold ${tab === "transactions" ? "bg-cyan-700 text-white" : "bg-white border"}`}>
              حركات الخزينة (بالساعة والدقيقة)
            </button>
          )}
          {canTab("treasury", "vouchers") && (
            <button onClick={() => setTab("vouchers")} className={`px-4 py-2 rounded-xl font-bold ${tab === "vouchers" ? "bg-cyan-700 text-white" : "bg-white border"}`}>
              سندات القبض والصرف
            </button>
          )}
          {canTab("treasury", "recurring") && (
            <button onClick={() => setTab("recurring")} className={`px-4 py-2 rounded-xl font-bold ${tab === "recurring" ? "bg-cyan-700 text-white" : "bg-white border"}`}>
              المصاريف الشهرية الثابتة والـ Sponsor
            </button>
          )}
        </div>

        {/* Time & Date Filters (Video 5) */}
        <div className="bg-white p-3 rounded-2xl border border-slate-200 flex flex-wrap gap-2 items-end">
          <div>
            <label className="block font-bold mb-1">الخزينة</label>
            <select value={filterTreasury} onChange={(e) => setFilterTreasury(e.target.value)} className="rounded-xl border border-slate-300 px-2.5 py-1.5 font-bold">
              <option value="all">كل الخزائن</option>
              {treasuries.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </div>
          <div>
            <label className="block font-bold mb-1">من تاريخ</label>
            <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="rounded-xl border px-2.5 py-1.5" />
          </div>
          <div>
            <label className="block font-bold mb-1">من ساعة</label>
            <input type="time" value={fromHour} onChange={(e) => setFromHour(e.target.value)} className="rounded-xl border px-2.5 py-1.5" />
          </div>
          <div>
            <label className="block font-bold mb-1">إلى تاريخ</label>
            <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="rounded-xl border px-2.5 py-1.5" />
          </div>
          <div>
            <label className="block font-bold mb-1">إلى ساعة</label>
            <input type="time" value={toHour} onChange={(e) => setToHour(e.target.value)} className="rounded-xl border px-2.5 py-1.5" />
          </div>
          <div className="flex-1 min-w-[160px]">
            <label className="block font-bold mb-1">بحث في الملاحظات / الرقم</label>
            <input type="text" value={noteQuery} onChange={(e) => setNoteQuery(e.target.value)} placeholder="ملاحظة أو رقم فاتورة..." className="w-full rounded-xl border px-2.5 py-1.5" />
          </div>
          <button onClick={() => void loadData()} className="px-4 py-1.5 rounded-xl bg-blue-700 text-white font-bold">
            عرض التقرير
          </button>
        </div>

        {tab === "summary" && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {data.summary.map((s) => (
              <div key={String(s.id)} className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="font-extrabold text-sm text-slate-900 flex items-center gap-1.5">
                    <Wallet className="w-4 h-4 text-cyan-700" />
                    <span>{String(s.name)}</span>
                  </h3>
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-100">{String(s.treasuryType)}</span>
                </div>
                <div className="space-y-1 text-slate-600">
                  <div className="flex justify-between"><span>الرصيد السابق:</span><strong>{fmtCurrency(Number(s.previousBalance))}</strong></div>
                  <div className="flex justify-between text-emerald-700"><span>الوارد:</span><strong>+ {fmtCurrency(Number(s.totalIn))}</strong></div>
                  <div className="flex justify-between text-rose-700"><span>المنصرف:</span><strong>- {fmtCurrency(Number(s.totalOut))}</strong></div>
                  <div className="flex justify-between border-t pt-1.5 text-sm font-extrabold text-blue-900">
                    <span>الرصيد الحالي:</span>
                    <span>{fmtCurrency(Number(s.balance))}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {tab === "transactions" && (
          <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-right">
              <thead className="bg-slate-50 border-b font-bold text-slate-600">
                <tr>
                  <th className="p-2.5">التاريخ والتوقيت</th>
                  <th className="p-2.5">الخزينة</th>
                  <th className="p-2.5">نوع الحركة</th>
                  <th className="p-2.5">الرقم</th>
                  <th className="p-2.5">الحساب</th>
                  <th className="p-2.5">الوارد</th>
                  <th className="p-2.5">المنصرف</th>
                  <th className="p-2.5">الرصيد بعد</th>
                  <th className="p-2.5">ملاحظات</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {data.transactions.map((tx) => (
                  <tr key={String(tx.id)} className="hover:bg-slate-50">
                    <td className="p-2 whitespace-nowrap">{fmtDateTime(String(tx.txDate))}</td>
                    <td className="p-2 font-bold">{String(tx.treasuryName)}</td>
                    <td className="p-2">{String(tx.refType)}</td>
                    <td className="p-2 font-mono">{String(tx.refNumber || "—")}</td>
                    <td className="p-2">{String(tx.accountName || "—")}</td>
                    <td className="p-2 text-emerald-700 font-bold">{Number(tx.amountIn) > 0 ? fmtCurrency(Number(tx.amountIn)) : "—"}</td>
                    <td className="p-2 text-rose-700 font-bold">{Number(tx.amountOut) > 0 ? fmtCurrency(Number(tx.amountOut)) : "—"}</td>
                    <td className="p-2 font-extrabold">{fmtCurrency(Number(tx.balanceAfter))}</td>
                    <td className="p-2 text-slate-500">{String(tx.notes || "")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === "vouchers" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {canAction("treasury.voucher") && (
              <form onSubmit={submitVoucher} className="lg:col-span-5 bg-white p-4 rounded-2xl border border-slate-200 space-y-3 h-fit">
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setVoucherType("receipt")}
                    className={`flex-1 py-2 rounded-xl font-bold flex items-center justify-center gap-1 ${
                      voucherType === "receipt" ? "bg-emerald-600 text-white" : "bg-slate-100"
                    }`}
                  >
                    <ArrowDownCircle className="w-4 h-4" /> مستند قبض (وارد)
                  </button>
                  <button
                    type="button"
                    onClick={() => setVoucherType("payment")}
                    className={`flex-1 py-2 rounded-xl font-bold flex items-center justify-center gap-1 ${
                      voucherType === "payment" ? "bg-rose-600 text-white" : "bg-slate-100"
                    }`}
                  >
                    <ArrowUpCircle className="w-4 h-4" /> مستند صرف (منصرف)
                  </button>
                </div>

                {/* Video 22 rule: either Account OR Category, never both */}
                <div className="flex gap-2">
                  <label className="flex-1 flex items-center gap-1.5 bg-slate-50 px-3 py-2 rounded-xl cursor-pointer font-bold">
                    <input type="radio" checked={targetKind === "account"} onChange={() => setTargetKind("account")} />
                    <span>على حساب (عميل / مورد)</span>
                  </label>
                  <label className="flex-1 flex items-center gap-1.5 bg-slate-50 px-3 py-2 rounded-xl cursor-pointer font-bold">
                    <input type="radio" checked={targetKind === "category"} onChange={() => setTargetKind("category")} />
                    <span>على بند (إيراد / مصروف)</span>
                  </label>
                </div>

                {targetKind === "account" ? (
                  <div>
                    <label className="block font-bold mb-1">اختر الحساب</label>
                    <select value={vAccountId} onChange={(e) => setVAccountId(e.target.value)} required className="w-full rounded-xl border border-slate-300 px-3 py-2">
                      <option value="">-- اختر عميل أو مورد --</option>
                      {accounts.map((a) => (
                        <option key={a.id} value={a.id}>{a.name} (رصيد: {fmtCurrency(a.currentBalance)})</option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div>
                      <label className="block font-bold mb-1">اختر البند المسجل</label>
                      <select value={vCategoryId} onChange={(e) => setVCategoryId(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2">
                        <option value="">-- اختر بند --</option>
                        {data.expenseCategories
                          .filter((c) => (voucherType === "receipt" ? c.kind === "revenue" : c.kind === "expense"))
                          .map((c) => <option key={String(c.id)} value={String(c.id)}>{String(c.name)}</option>)}
                      </select>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <input type="text" value={newCatName} onChange={(e) => setNewCatName(e.target.value)} placeholder="أو اكتب اسم بند جديد..." className="rounded-xl border border-slate-300 px-3 py-2" />
                      <select value={costGroup} onChange={(e) => setCostGroup(e.target.value)} className="rounded-xl border border-slate-300 px-2 py-2">
                        <option value="operating">تشغيلي (إيجار/كهرباء)</option>
                        <option value="shipping">شحن ونقل بضاعة</option>
                        <option value="sponsor">دعاية و Sponsor</option>
                        <option value="admin">إداري</option>
                        <option value="other_income">إيراد خدمة/صيانة</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-bold mb-1">تحميل المصروف على صنف محدد (اختياري للسبونسر/الشحن)</label>
                      <select value={vLinkedItemId} onChange={(e) => setVLinkedItemId(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2">
                        <option value="">-- مصروف عام على المحل --</option>
                        {items.slice(0, 200).map((it) => <option key={it.id} value={it.id}>{it.nameAr}</option>)}
                      </select>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block font-bold mb-1">المبلغ</label>
                    <input type="number" min="0.01" step="any" required value={vAmount} onChange={(e) => setVAmount(Number(e.target.value))} className="w-full rounded-xl border border-slate-300 px-3 py-2 font-extrabold" />
                  </div>
                  <div>
                    <label className="block font-bold mb-1">الخزينة</label>
                    <select value={vTreasuryId} onChange={(e) => setVTreasuryId(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2">
                      {treasuries.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                    </select>
                  </div>
                </div>
                <input type="text" value={vNotes} onChange={(e) => setVNotes(e.target.value)} placeholder="ملاحظات..." className="w-full rounded-xl border border-slate-300 px-3 py-2" />
                {msg && <p className="text-emerald-700 font-bold">{msg}</p>}
                <button type="submit" className="w-full py-2.5 rounded-xl bg-blue-700 text-white font-bold">
                  حفظ المستند
                </button>
              </form>
            )}

            <div className="lg:col-span-7 bg-white p-4 rounded-2xl border border-slate-200 space-y-2">
              <h3 className="font-extrabold text-sm">آخر سندات القبض والصرف</h3>
              <table className="w-full text-right">
                <thead className="bg-slate-50 border-b font-bold">
                  <tr>
                    <th className="p-2">#</th>
                    <th className="p-2">التاريخ</th>
                    <th className="p-2">النوع</th>
                    <th className="p-2">الحساب / البند</th>
                    <th className="p-2">المبلغ</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {data.vouchers.map((v) => (
                    <tr key={String(v.id)}>
                      <td className="p-2 font-mono">#{String(v.voucherNumber)}</td>
                      <td className="p-2">{fmtDateTime(String(v.voucherDate))}</td>
                      <td className={`p-2 font-bold ${v.voucherType === "receipt" ? "text-emerald-700" : "text-rose-700"}`}>
                        {v.voucherType === "receipt" ? "قبض" : "صرف"}
                      </td>
                      <td className="p-2 font-bold">{String(v.accountName || v.categoryName)}</td>
                      <td className="p-2 font-extrabold">{fmtCurrency(Number(v.amount))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === "recurring" && (
          <div className="bg-white p-4 rounded-2xl border border-slate-200 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-extrabold text-sm flex items-center gap-1.5">
                <CalendarClock className="w-4 h-4 text-blue-700" />
                <span>المصاريف الثابتة الشهرية التلقائية — شهر {data.monthKey}</span>
              </h3>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {data.recurringExpenses.map((r) => (
                <div key={String(r.id)} className="border rounded-xl p-3 flex items-center justify-between bg-slate-50">
                  <div>
                    <div className="font-extrabold text-slate-900">{String(r.categoryName)}</div>
                    <div className="text-[11px] text-slate-500">
                      القيمة الافتراضية: {fmtCurrency(Number(r.expectedAmount))} — الحالة:{" "}
                      <strong className={r.status === "paid" ? "text-emerald-700" : "text-amber-700"}>
                        {r.status === "paid" ? "تم الصرف" : "قيد الانتظار لهذا الشهر"}
                      </strong>
                    </div>
                  </div>
                  {r.status !== "paid" && canAction("treasury.voucher") && (
                    <button
                      onClick={async () => {
                        const amt = Number(prompt(`أدخل قيمة ${String(r.categoryName)} لهذا الشهر:`, String(r.expectedAmount || 0)) || "0");
                        if (amt <= 0) return;
                        await fetch("/api/treasury", {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({
                            voucherType: "payment",
                            targetKind: "category",
                            categoryId: r.categoryId,
                            treasuryId: vTreasuryId,
                            amount: amt,
                            recurringExpenseLogId: r.id,
                            notes: `مصروف شهري ثابت (${data.monthKey})`,
                          }),
                        });
                        await loadData();
                      }}
                      className="px-3 py-1.5 rounded-xl bg-blue-700 text-white font-bold"
                    >
                      اعتماد وصرف الآن
                    </button>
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
