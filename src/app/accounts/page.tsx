"use client";

import React, { useCallback, useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { useErp } from "@/context/ErpContext";
import { Plus, Trash2, Edit3, FileText, X } from "lucide-react";

export default function AccountsPage() {
  const { bootstrap, canAction, fmtCurrency, fmtDateTime, beep, refreshSessionAndData } = useErp();
  const priceTiers = bootstrap?.priceTiers || [];

  const [typeFilter, setTypeFilter] = useState("all");
  const [hideZero, setHideZero] = useState(false);
  const [includeInactive, setIncludeInactive] = useState(false);
  const [accountsList, setAccountsList] = useState<Array<Record<string, unknown>>>([]);
  const [summary, setSummary] = useState({ totalDebit: 0, totalCredit: 0 });

  // Statement drawer/split
  const [selectedAccId, setSelectedAccId] = useState<string | null>(null);
  const [statementPeriod, setStatementPeriod] = useState<"month" | "all">("all");
  const [statementData, setStatementData] = useState<Record<string, unknown> | null>(null);
  const [selectedEntryRefId, setSelectedEntryRefId] = useState<string | null>(null);

  // Create/Edit Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [accountType, setAccountType] = useState("customer");
  const [openingBalance, setOpeningBalance] = useState(0);
  const [openingSide, setOpeningSide] = useState<"debit" | "credit">("debit");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [address1, setAddress1] = useState("");
  const [address2, setAddress2] = useState("");
  const [code, setCode] = useState("");
  const [taxNumber, setTaxNumber] = useState("");
  const [classification, setClassification] = useState("");
  const [defaultTier, setDefaultTier] = useState("");
  const [notes, setNotes] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [formErr, setFormErr] = useState("");

  const loadAccounts = useCallback(async () => {
    const qs = new URLSearchParams({
      type: typeFilter,
      hideZero: hideZero ? "1" : "0",
      includeInactive: includeInactive ? "1" : "0",
    });
    const res = await fetch(`/api/accounts?${qs.toString()}`, { cache: "no-store" });
    if (res.ok) {
      const d = await res.json();
      setAccountsList(d.accounts || []);
      setSummary(d.summary || { totalDebit: 0, totalCredit: 0 });
    }
  }, [typeFilter, hideZero, includeInactive]);

  useEffect(() => {
    void loadAccounts();
  }, [loadAccounts]);

  const loadStatement = useCallback(async (accId: string, per: string) => {
    const res = await fetch(`/api/accounts/${accId}?period=${per}`, { cache: "no-store" });
    if (res.ok) {
      setStatementData(await res.json());
    }
  }, []);

  useEffect(() => {
    if (selectedAccId) void loadStatement(selectedAccId, statementPeriod);
  }, [selectedAccId, statementPeriod, loadStatement]);

  function openNew() {
    setEditId(null);
    setName("");
    setAccountType("customer");
    setOpeningBalance(0);
    setOpeningSide("debit");
    setPhone("");
    setEmail("");
    setAddress1("");
    setAddress2("");
    setCode("");
    setTaxNumber("");
    setClassification("");
    setDefaultTier("");
    setNotes("");
    setIsActive(true);
    setFormErr("");
    setModalOpen(true);
  }

  function openEdit(acc: Record<string, unknown>) {
    setEditId(String(acc.id));
    setName(String(acc.name || ""));
    setAccountType(String(acc.accountType || "customer"));
    setPhone(String(acc.phone || ""));
    setEmail(String(acc.email || ""));
    setAddress1(String(acc.address1 || ""));
    setAddress2(String(acc.address2 || ""));
    setCode(String(acc.code || ""));
    setTaxNumber(String(acc.taxNumber || ""));
    setClassification(String(acc.classification || ""));
    setDefaultTier(String(acc.defaultPriceTierId || ""));
    setNotes(String(acc.notes || ""));
    setIsActive(Boolean(acc.isActive ?? true));
    setFormErr("");
    setModalOpen(true);
  }

  async function saveAccount(confirmDuplicate = false) {
    setFormErr("");
    const payload = {
      id: editId || undefined,
      name,
      accountType,
      openingBalance,
      openingSide,
      phone,
      email,
      address1,
      address2,
      code,
      taxNumber,
      classification,
      defaultPriceTierId: defaultTier || null,
      notes,
      isActive,
      confirmDuplicate,
    };
    const res = await fetch("/api/accounts", {
      method: editId ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const d = await res.json();
    if (res.status === 409 && d.requiresConfirm) {
      if (confirm(d.error)) {
        await saveAccount(true);
      }
      return;
    }
    if (!res.ok) {
      setFormErr(d.error || "حدث خطأ");
      return;
    }
    beep("save");
    setModalOpen(false);
    await refreshSessionAndData(true);
    await loadAccounts();
  }

  async function deleteAccount(acc: Record<string, unknown>, confirmOpening = false) {
    const res = await fetch(`/api/accounts?id=${acc.id}${confirmOpening ? "&confirmOpening=1" : ""}`, {
      method: "DELETE",
    });
    const d = await res.json();
    if (res.status === 409 && d.requiresConfirm) {
      if (confirm(d.error)) {
        await deleteAccount(acc, true);
      }
      return;
    }
    if (!res.ok) {
      alert(d.error || "تعذر الحذف");
      return;
    }
    await refreshSessionAndData(true);
    await loadAccounts();
  }

  const entries = (statementData?.entries as Array<Record<string, unknown>>) || [];
  const invLinesMap = (statementData?.invoiceLinesMap as Record<string, Array<{ itemName: string; quantity: number; unitPrice: number; lineFinal: number }>>) || {};

  return (
    <AppShell pageKey="accounts" title="إدارة الحسابات (العملاء والموردون)">
      <div className="space-y-4">
        {/* Top Filter & Summary Bar */}
        <div className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            {[
              { k: "all", l: "جميع الحسابات" },
              { k: "customer", l: "العملاء فقط" },
              { k: "supplier", l: "الموردون فقط" },
              { k: "sales_rep", l: "مناديب البيع" },
              { k: "other", l: "حسابات أخرى" },
            ].map((t) => (
              <button
                key={t.k}
                onClick={() => setTypeFilter(t.k)}
                className={`px-3 py-1.5 rounded-xl font-bold ${
                  typeFilter === t.k ? "bg-blue-700 text-white" : "bg-slate-100 text-slate-700"
                }`}
              >
                {t.l}
              </button>
            ))}
            <label className="flex items-center gap-1 mr-2 font-semibold">
              <input type="checkbox" checked={hideZero} onChange={(e) => setHideZero(e.target.checked)} />
              <span>إخفاء الصفري</span>
            </label>
            <label className="flex items-center gap-1 font-semibold">
              <input type="checkbox" checked={includeInactive} onChange={(e) => setIncludeInactive(e.target.checked)} />
              <span>إظهار المعطل</span>
            </label>
          </div>

          <div className="flex items-center gap-3">
            <div className="text-left">
              <span className="text-slate-500">عليه (مدين): </span>
              <strong className="text-blue-800">{fmtCurrency(summary.totalDebit)}</strong>
              <span className="mx-2 text-slate-300">|</span>
              <span className="text-slate-500">له (دائن): </span>
              <strong className="text-rose-700">{fmtCurrency(summary.totalCredit)}</strong>
            </div>
            {canAction("accounts.create_edit") && (
              <button onClick={openNew} className="px-3.5 py-2 rounded-xl bg-blue-700 text-white font-bold flex items-center gap-1">
                <Plus className="w-4 h-4" />
                <span>حساب جديد</span>
              </button>
            )}
          </div>
        </div>

        {/* Split Accounts List + Statement */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 text-xs">
          <div className="lg:col-span-6 bg-white rounded-2xl border border-slate-200 shadow-xs overflow-x-auto">
            <table className="w-full text-right">
              <thead className="bg-slate-50 border-b text-slate-600 font-bold">
                <tr>
                  <th className="p-2.5">#</th>
                  <th className="p-2.5">الاسم</th>
                  <th className="p-2.5">الطبيعة</th>
                  <th className="p-2.5">التصنيف</th>
                  <th className="p-2.5">الهاتف</th>
                  <th className="p-2.5">الرصيد</th>
                  <th className="p-2.5 text-center">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {accountsList.map((acc) => {
                  const bal = Number(acc.currentBalance);
                  return (
                    <tr
                      key={String(acc.id)}
                      onClick={() => setSelectedAccId(String(acc.id))}
                      className={`cursor-pointer ${selectedAccId === acc.id ? "bg-blue-50/70" : "hover:bg-slate-50"}`}
                    >
                      <td className="p-2 font-mono text-slate-400">#{String(acc.accountNumber)}</td>
                      <td className="p-2 font-bold text-slate-900">{String(acc.name)}</td>
                      <td className="p-2">{acc.accountType === "supplier" ? "مورد" : acc.accountType === "customer" ? "عميل" : String(acc.accountType)}</td>
                      <td className="p-2">{String(acc.classification || "—")}</td>
                      <td className="p-2 font-mono">{String(acc.phone || "—")}</td>
                      <td className={`p-2 font-extrabold ${bal > 0 ? "text-blue-800" : bal < 0 ? "text-rose-700" : "text-slate-500"}`}>
                        {fmtCurrency(Math.abs(bal))} {bal > 0 ? "(عليه)" : bal < 0 ? "(له)" : ""}
                      </td>
                      <td className="p-2 text-center">
                        <div className="flex justify-center gap-1" onClick={(e) => e.stopPropagation()}>
                          <button onClick={() => setSelectedAccId(String(acc.id))} title="كشف حساب" className="p-1 text-indigo-700">
                            <FileText className="w-3.5 h-3.5" />
                          </button>
                          {canAction("accounts.create_edit") && (
                            <>
                              <button onClick={() => openEdit(acc)} title="تعديل" className="p-1 text-blue-700">
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button onClick={() => void deleteAccount(acc)} title="حذف" className="p-1 text-red-600">
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {accountsList.length === 0 && (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-slate-400">لا توجد حسابات مسجلة حالياً.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Account Statement Panel (Videos 17-21) */}
          <div className="lg:col-span-6 bg-white rounded-2xl border border-slate-200 shadow-xs p-4 space-y-3">
            {!selectedAccId || !statementData ? (
              <div className="p-10 text-center text-slate-400 font-semibold">
                اختر أي حساب من الجدول لعرض كشف حسابه التفصيلي وأصناف فواتيره.
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between border-b pb-2">
                  <div>
                    <h3 className="font-extrabold text-sm text-slate-900">
                      كشف حساب: {String((statementData.account as Record<string, unknown>).name)}
                    </h3>
                    {Boolean((statementData.account as Record<string, unknown>).notes) && (
                      <p className="text-[11px] text-amber-800 bg-amber-50 px-2 py-0.5 rounded mt-1">
                        ملاحظة: {String((statementData.account as Record<string, unknown>).notes)}
                      </p>
                    )}
                  </div>
                  <select
                    value={statementPeriod}
                    onChange={(e) => setStatementPeriod(e.target.value as "month" | "all")}
                    className="rounded-xl border border-slate-300 px-2.5 py-1.5 font-bold"
                  >
                    <option value="all">كل الحركات</option>
                    <option value="month">الشهر الحالي (مع رصيد سابق)</option>
                  </select>
                </div>

                {Number(statementData.priorBalance || 0) !== 0 && (
                  <div className="bg-blue-50 text-blue-900 px-3 py-1.5 rounded-xl font-bold">
                    رصيد سابق مرحّل: {fmtCurrency(Number(statementData.priorBalance))}
                  </div>
                )}

                <div className="overflow-x-auto max-h-72">
                  <table className="w-full text-right">
                    <thead className="bg-slate-50 border-b font-bold">
                      <tr>
                        <th className="p-2">التاريخ</th>
                        <th className="p-2">الحركة</th>
                        <th className="p-2">عليه (مدين)</th>
                        <th className="p-2">له (دائن)</th>
                        <th className="p-2">الرصيد</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {entries.map((en) => (
                        <tr
                          key={String(en.id)}
                          onClick={() => setSelectedEntryRefId(String(en.refId))}
                          className={`cursor-pointer ${selectedEntryRefId === en.refId ? "bg-indigo-50" : "hover:bg-slate-50"}`}
                        >
                          <td className="p-2">{fmtDateTime(String(en.entryDate))}</td>
                          <td className="p-2 font-bold">{String(en.notes || en.refType)}</td>
                          <td className="p-2 text-blue-800">{Number(en.debitAmount) > 0 ? fmtCurrency(Number(en.debitAmount)) : "—"}</td>
                          <td className="p-2 text-rose-700">{Number(en.creditAmount) > 0 ? fmtCurrency(Number(en.creditAmount)) : "—"}</td>
                          <td className="p-2 font-extrabold">{fmtCurrency(Number(en.balanceAfter))}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Bottom Invoice Items Breakdown (Video 17) */}
                {selectedEntryRefId && invLinesMap[selectedEntryRefId] && (
                  <div className="border-t pt-2 space-y-1">
                    <p className="font-bold text-slate-700">أصناف الفاتورة المحددة:</p>
                    <div className="bg-slate-50 rounded-xl p-2 space-y-1">
                      {invLinesMap[selectedEntryRefId].map((l, idx) => (
                        <div key={idx} className="flex justify-between">
                          <span>{l.itemName} (×{l.quantity} @ {fmtCurrency(l.unitPrice)})</span>
                          <strong>{fmtCurrency(l.lineFinal)}</strong>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {/* Account Create/Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full p-5 space-y-3 text-xs max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center border-b pb-2">
              <h3 className="font-extrabold text-base">{editId ? "تعديل بيانات الحساب" : "تسجيل حساب جديد"}</h3>
              <button onClick={() => setModalOpen(false)}><X className="w-5 h-5" /></button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-bold mb-1">اسم الحساب * (رقم الهاتف ينسخ تلقائياً)</label>
                <input type="text" value={name} onChange={(e) => setName(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 font-bold" />
              </div>
              <div>
                <label className="block font-bold mb-1">طبيعة الحساب</label>
                <select value={accountType} onChange={(e) => setAccountType(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 font-bold">
                  <option value="customer">عميل</option>
                  <option value="supplier">مورد</option>
                  <option value="sales_rep">مندوب بيع</option>
                  <option value="other">أخرى</option>
                </select>
              </div>
              {!editId && (
                <>
                  <div>
                    <label className="block font-bold mb-1">الرصيد الافتتاحي</label>
                    <input type="number" min="0" step="any" value={openingBalance} onChange={(e) => setOpeningBalance(Number(e.target.value))} className="w-full rounded-xl border border-slate-300 px-3 py-2 font-bold" />
                  </div>
                  <div>
                    <label className="block font-bold mb-1">نوع الرصيد الافتتاحي</label>
                    <select value={openingSide} onChange={(e) => setOpeningSide(e.target.value as "debit" | "credit")} className="w-full rounded-xl border border-slate-300 px-3 py-2 font-bold">
                      <option value="debit">عليه / مدين (لنا عنده)</option>
                      <option value="credit">له / دائن (له عندنا)</option>
                    </select>
                  </div>
                </>
              )}
              <div>
                <label className="block font-bold mb-1">الموبايل</label>
                <input type="text" value={phone} onChange={(e) => setPhone(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2" />
              </div>
              <div>
                <label className="block font-bold mb-1">البريد الإلكتروني</label>
                <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2" />
              </div>
              <div>
                <label className="block font-bold mb-1">العنوان 1 (المحافظة)</label>
                <input type="text" value={address1} onChange={(e) => setAddress1(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2" />
              </div>
              <div>
                <label className="block font-bold mb-1">العنوان 2 / الرمز البريدي</label>
                <input type="text" value={address2} onChange={(e) => setAddress2(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2" />
              </div>
              <div>
                <label className="block font-bold mb-1">التصنيف (منطقة / أهمية)</label>
                <input type="text" value={classification} onChange={(e) => setClassification(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2" />
              </div>
              <div>
                <label className="block font-bold mb-1">كود الحساب اليدوي</label>
                <input type="text" value={code} onChange={(e) => setCode(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono" />
              </div>
              <div>
                <label className="block font-bold mb-1">الرقم الضريبي</label>
                <input type="text" value={taxNumber} onChange={(e) => setTaxNumber(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2" />
              </div>
              <div>
                <label className="block font-bold mb-1">سعر البيع الافتراضي لهذا الحساب</label>
                <select value={defaultTier} onChange={(e) => setDefaultTier(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2">
                  <option value="">الافتراضي (قطاعي)</option>
                  {priceTiers.map((t) => <option key={t.id} value={t.id}>{t.nameAr}</option>)}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block font-bold mb-1">ملاحظات ثابتة على الحساب (مثل: لا يُسمح بالبيع الآجل)</label>
                <input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2" />
              </div>
              <label className="flex items-center gap-2 font-bold">
                <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
                <span>الحساب نشط</span>
              </label>
            </div>
            {formErr && <p className="text-red-600 font-bold">{formErr}</p>}
            <div className="flex justify-end gap-2 border-t pt-3">
              <button onClick={() => setModalOpen(false)} className="px-4 py-2 rounded-xl bg-slate-100 font-bold">إلغاء</button>
              <button onClick={() => void saveAccount(false)} className="px-5 py-2 rounded-xl bg-blue-700 text-white font-bold">حفظ</button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
