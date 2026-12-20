"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { SahlPageHeader } from "@/components/SahlPageHeader";
import { useErp } from "@/context/ErpContext";
import { triggerSahlPrint } from "@/lib/sahl-print";
import {
  Plus,
  Trash2,
  Edit3,
  FileText,
  X,
  Printer,
  Share2,
  DollarSign,
  CalendarClock,
  Receipt,
  Package,
  Check,
} from "lucide-react";

export default function AccountsPage() {
  const router = useRouter();
  const { bootstrap, appSettings, sahlConfig, canAction, fmtCurrency, fmtDateTime, fmtNum, beep, refreshSessionAndData } = useErp();
  const priceTiers = bootstrap?.priceTiers || [];

  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [classificationFilter, setClassificationFilter] = useState("all");
  const [hideZero, setHideZero] = useState(false);
  const [onlyInactive, setOnlyInactive] = useState(false);
  const [reviewOnly, setReviewOnly] = useState(false);
  const [asOfDate, setAsOfDate] = useState("");
  const [refreshing, setRefreshing] = useState(false);

  const [accountsList, setAccountsList] = useState<Array<Record<string, unknown>>>([]);
  const [classifications, setClassifications] = useState<string[]>([]);
  const [summary, setSummary] = useState({ totalDebit: 0, totalCredit: 0 });
  const [selectedAccId, setSelectedAccId] = useState<string | null>(null);

  // Statement / Itemized / Credit Invoices / AsOfDate Modals
  const [statementModalMode, setStatementModalMode] = useState<"statement" | "items" | null>(null);
  const [statementPeriod, setStatementPeriod] = useState<"month" | "all">("all");
  const [statementData, setStatementData] = useState<Record<string, unknown> | null>(null);
  const [selectedEntryRefId, setSelectedEntryRefId] = useState<string | null>(null);

  const [creditModalOpen, setCreditModalOpen] = useState(false);
  const [creditModalTitle, setCreditModalTitle] = useState("الفواتير الآجلة والدفعات المستحقة");
  const [creditInvoices, setCreditInvoices] = useState<Array<Record<string, unknown>>>([]);
  const [asOfModalOpen, setAsOfModalOpen] = useState(false);
  const [asOfDraft, setAsOfDraft] = useState(() => new Date().toISOString().slice(0, 10));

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
      classification: classificationFilter,
      q: search,
      hideZero: hideZero ? "1" : "0",
      onlyInactive: onlyInactive ? "1" : "0",
      reviewOnly: reviewOnly ? "1" : "0",
    });
    if (asOfDate) qs.set("asOfDate", asOfDate);
    const res = await fetch(`/api/accounts?${qs.toString()}`, { cache: "no-store" });
    if (res.ok) {
      const d = await res.json();
      setAccountsList(d.accounts || []);
      setClassifications(d.classifications || []);
      setSummary(d.summary || { totalDebit: 0, totalCredit: 0 });
    }
  }, [typeFilter, classificationFilter, search, hideZero, onlyInactive, reviewOnly, asOfDate]);

  useEffect(() => {
    void loadAccounts();
  }, [loadAccounts]);

  const newParamHandledRef = useRef(false);
  useEffect(() => {
    if (newParamHandledRef.current || !bootstrap || typeof window === "undefined") return;
    const sp = new URLSearchParams(window.location.search);
    if (sp.get("new") === "1") {
      newParamHandledRef.current = true;
      if (canAction("accounts.create")) {
        openNew();
      }
    } else if (sp.get("view") === "statement" && accountsList.length > 0) {
      newParamHandledRef.current = true;
      setSelectedAccId(String(accountsList[0].id));
      setStatementModalMode("statement");
    } else if (sp.get("view") === "statement_items" && accountsList.length > 0) {
      newParamHandledRef.current = true;
      setSelectedAccId(String(accountsList[0].id));
      setStatementModalMode("items");
    } else if (sp.get("view") === "credit" || sp.get("view") === "checks") {
      newParamHandledRef.current = true;
      const isChecks = sp.get("view") === "checks";
      setCreditModalTitle(isChecks ? "متابعة سداد الشيكات والأقساط" : "متابعة سداد الفواتير الآجلة (كل الحسابات)");
      fetch(`/api/reports?report=${isChecks ? "checks_installments" : "credit_invoices"}`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          setCreditInvoices(d?.rows || []);
          setCreditModalOpen(true);
        });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bootstrap, accountsList]);

  const activeAcc = useMemo(
    () => accountsList.find((a) => String(a.id) === selectedAccId) || null,
    [accountsList, selectedAccId]
  );

  const loadStatement = useCallback(async (accId: string, per: string) => {
    const res = await fetch(`/api/accounts/${accId}?period=${per}`, { cache: "no-store" });
    if (res.ok) {
      setStatementData(await res.json());
    }
  }, []);

  useEffect(() => {
    if (selectedAccId && statementModalMode) {
      void loadStatement(selectedAccId, statementPeriod);
    }
  }, [selectedAccId, statementPeriod, statementModalMode, loadStatement]);

  async function openCreditInstallmentsModal() {
    if (!selectedAccId) return;
    const res = await fetch(`/api/invoices?accountId=${selectedAccId}`, { cache: "no-store" });
    if (res.ok) {
      const d = await res.json();
      setCreditInvoices((d.invoices || []).filter((i: Record<string, unknown>) => i.paymentMode !== "cash"));
    }
    setCreditModalOpen(true);
  }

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
      if (confirm(d.error)) await saveAccount(true);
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
    if (!confirmOpening && !confirm(`هل أنت متأكد من حذف الحساب «${String(acc.name)}»؟`)) return;
    const res = await fetch(`/api/accounts?id=${acc.id}${confirmOpening ? "&confirmOpening=1" : ""}`, {
      method: "DELETE",
    });
    const d = await res.json();
    if (res.status === 409 && d.requiresConfirm) {
      if (confirm(d.error)) await deleteAccount(acc, true);
      return;
    }
    if (!res.ok) {
      alert(d.error || "تعذر الحذف");
      return;
    }
    setSelectedAccId(null);
    await refreshSessionAndData(true);
    await loadAccounts();
  }

  async function exportExcel() {
    if (accountsList.length === 0) return;
    const writeXlsxFile = (await import("write-excel-file/browser")).default;
    const header = [
      { value: "رقم الحساب", fontWeight: "bold" as const },
      { value: "اسم الحساب", fontWeight: "bold" as const },
      { value: "عليه - مدين", fontWeight: "bold" as const },
      { value: "له - دائن", fontWeight: "bold" as const },
      { value: "طبيعة الحساب", fontWeight: "bold" as const },
      { value: "التصنيف", fontWeight: "bold" as const },
      { value: "كود الحساب", fontWeight: "bold" as const },
    ];
    const data = accountsList.map((a) => {
      const bal = Number(a.currentBalance);
      return [
        { value: String(a.accountNumber) },
        { value: String(a.name) },
        { value: bal > 0 ? String(bal) : "0" },
        { value: bal < 0 ? String(Math.abs(bal)) : "0" },
        { value: a.accountType === "supplier" ? "مورد" : a.accountType === "customer" ? "عميل" : String(a.accountType) },
        { value: String(a.classification || "") },
        { value: String(a.code || "") },
      ];
    });
    await writeXlsxFile([header, ...data], { rightToLeft: true }, { worker: false }).toFile("sahl-accounts.xlsx");
  }

  const entries = (statementData?.entries as Array<Record<string, unknown>>) || [];
  const invLinesMap =
    (statementData?.invoiceLinesMap as Record<string, Array<{ itemName: string; quantity: number; unitPrice: number; lineFinal: number }>>) || {};

  return (
    <AppShell pageKey="accounts" title="الحسابات">
      <div className="space-y-2 text-xs">
        <SahlPageHeader
          title="الحسابات"
          refreshing={refreshing}
          onRefresh={async () => {
            setRefreshing(true);
            await loadAccounts();
            setRefreshing(false);
          }}
        />

        {/* FILTER STRIP (Screenshot 2) */}
        <div className="no-print sahl-panel p-2.5 bg-white space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5 flex-1 min-w-[200px] max-w-sm">
              <span className="font-extrabold text-slate-700 whitespace-nowrap">بحث عن</span>
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="اسم الحساب / رقم الهاتف / الكود..."
                className="sahl-input flex-1 px-2.5 py-1.5 font-bold"
              />
            </div>

            <div className="flex items-center gap-1">
              <span className="font-extrabold text-slate-700 whitespace-nowrap">طبيعة الحساب</span>
              <select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value)}
                className="sahl-input px-2.5 py-1.5 font-bold"
              >
                <option value="all">جميع الحسابات</option>
                <option value="customer">عميل</option>
                <option value="supplier">مورد</option>
                <option value="sales_rep">مندوب بيع</option>
                <option value="other">حسابات أخرى</option>
              </select>
              {typeFilter !== "all" && (
                <button type="button" onClick={() => setTypeFilter("all")} className="sahl-tile p-1.5">
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-1">
              <span className="font-extrabold text-slate-700">التصنيف</span>
              <select
                value={classificationFilter}
                onChange={(e) => setClassificationFilter(e.target.value)}
                className="sahl-input px-2.5 py-1.5 font-bold min-w-[130px]"
              >
                <option value="all">الكل</option>
                {classifications.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
              {classificationFilter !== "all" && (
                <button type="button" onClick={() => setClassificationFilter("all")} className="sahl-tile p-1.5">
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {asOfDate && (
              <div className="bg-[#FFF8DF] border border-[#E5C547] px-2.5 py-1 rounded-[2px] flex items-center gap-1.5 font-extrabold text-amber-950">
                <span>أرصدة حتى تاريخ: {asOfDate}</span>
                <button type="button" onClick={() => setAsOfDate("")} className="text-red-700"><X className="w-3.5 h-3.5" /></button>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-4 text-[11px] font-bold text-slate-700">
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input type="checkbox" checked={reviewOnly} onChange={(e) => setReviewOnly(e.target.checked)} />
              <span>إظهار الحسابات تحت المراجعة فقط</span>
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input type="checkbox" checked={hideZero} onChange={(e) => setHideZero(e.target.checked)} />
              <span>إخفاء الأرصدة الصفرية</span>
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input type="checkbox" checked={onlyInactive} onChange={(e) => setOnlyInactive(e.target.checked)} />
              <span>إظهار الحسابات الغير نشطة فقط</span>
            </label>
          </div>
        </div>

        {/* MAIN SPLIT LAYOUT: CENTER SAHL DATA GRID + LEFT ACTION TILES DOCK */}
        <div className="no-print flex flex-col xl:flex-row gap-2.5 items-start">
          <div className="flex-1 w-full min-w-0 sahl-panel overflow-x-auto max-h-[70vh] overflow-y-auto">
            <table className="sahl-grid">
              <thead className="sticky top-0 z-10">
                <tr>
                  <th rowSpan={2} className="w-16 text-center">رقم الحساب</th>
                  <th rowSpan={2}>اسم الحساب</th>
                  <th colSpan={2} className="text-center bg-[#DCE1E8]">الرصيد الحالى</th>
                  <th rowSpan={2}>طبيعة الحساب</th>
                  <th rowSpan={2}>التصنيف</th>
                  <th rowSpan={2}>كود الحساب</th>
                  <th rowSpan={2}>الموبايل</th>
                </tr>
                <tr>
                  <th className="text-center">عليه - مدين</th>
                  <th className="text-center">له - دائن</th>
                </tr>
              </thead>
              <tbody>
                {accountsList.map((acc) => {
                  const id = String(acc.id);
                  const bal = Number(acc.currentBalance);
                  const debit = bal > 0 ? bal : 0;
                  const credit = bal < 0 ? Math.abs(bal) : 0;
                  const isSel = selectedAccId === id;
                  return (
                    <tr
                      key={id}
                      onClick={() => setSelectedAccId(id)}
                      onDoubleClick={() => {
                        setSelectedAccId(id);
                        setStatementModalMode("statement");
                      }}
                      className={`cursor-pointer h-7 ${isSel ? "sahl-row-selected font-bold" : ""}`}
                    >
                      <td className="text-center font-mono font-bold">{String(acc.accountNumber)}</td>
                      <td className="font-bold">
                        <span>{String(acc.name)}</span>
                        {!acc.isActive && (
                          <span className="mr-1.5 text-[10px] px-1 py-0.5 bg-slate-200 text-slate-700 rounded-[2px]">معطل</span>
                        )}
                      </td>
                      <td className="text-center font-extrabold">{debit > 0 ? fmtCurrency(debit) : "0"}</td>
                      <td className="text-center font-extrabold">{credit > 0 ? fmtCurrency(credit) : "0"}</td>
                      <td>
                        {acc.accountType === "supplier"
                          ? "مورد"
                          : acc.accountType === "customer"
                            ? "عميل"
                            : acc.accountType === "sales_rep"
                              ? "مندوب"
                              : "أخرى"}
                      </td>
                      <td>{String(acc.classification || "")}</td>
                      <td className="font-mono">{String(acc.code || "")}</td>
                      <td className="font-mono">{String(acc.phone || "")}</td>
                    </tr>
                  );
                })}
                {accountsList.length === 0 && (
                  <tr>
                    <td colSpan={8} className="p-8 text-center text-slate-400">لا توجد حسابات مطابقة.</td>
                  </tr>
                )}
              </tbody>
              <tfoot className="sticky bottom-0">
                <tr>
                  <td className="text-center">{fmtNum(accountsList.length)}</td>
                  <td className="font-black">الإجمالى</td>
                  <td className="text-center font-black">{fmtCurrency(summary.totalDebit)}</td>
                  <td className="text-center font-black">{fmtCurrency(summary.totalCredit)}</td>
                  <td colSpan={4} />
                </tr>
              </tfoot>
            </table>
          </div>

          {/* LEFT ACTION TILES PANEL (Screenshot 2) */}
          <aside className="w-full xl:w-56 shrink-0 space-y-1.5">
            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                disabled={!canAction("accounts.create_edit")}
                onClick={openNew}
                className="sahl-tile py-2.5 px-1 flex flex-col items-center gap-1"
              >
                <Plus className="w-5 h-5 text-[#26A9E0] stroke-[2.5]" />
                <span>جديد</span>
              </button>
              <button
                type="button"
                disabled={!canAction("accounts.create_edit") || !activeAcc}
                onClick={() => activeAcc && openEdit(activeAcc)}
                className="sahl-tile py-2.5 px-1 flex flex-col items-center gap-1"
              >
                <Edit3 className="w-5 h-5 text-[#D97706]" />
                <span>تعديل</span>
              </button>
              <button
                type="button"
                disabled={!canAction("accounts.create_edit") || !activeAcc}
                onClick={() => activeAcc && void deleteAccount(activeAcc)}
                className="sahl-tile py-2.5 px-1 flex flex-col items-center gap-1"
              >
                <Trash2 className="w-5 h-5 text-red-600" />
                <span>حذف</span>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                disabled={!canAction("treasury.voucher") || !activeAcc}
                onClick={() =>
                  activeAcc &&
                  router.push(`/treasury?tab=vouchers&voucherType=payment&accountId=${String(activeAcc.id)}`)
                }
                className="sahl-tile py-2.5 px-2 flex flex-col items-center gap-1"
              >
                <span className="w-7 h-7 rounded-full bg-[#19B250] text-white flex items-center justify-center">
                  <DollarSign className="w-4 h-4" />
                </span>
                <span>صرف</span>
              </button>

              <button
                type="button"
                disabled={!canAction("treasury.voucher") || !activeAcc}
                onClick={() =>
                  activeAcc &&
                  router.push(`/treasury?tab=vouchers&voucherType=receipt&accountId=${String(activeAcc.id)}`)
                }
                className="sahl-tile py-2.5 px-2 flex flex-col items-center gap-1"
              >
                <span className="w-7 h-7 rounded-full bg-[#19B250] text-white flex items-center justify-center">
                  <DollarSign className="w-4 h-4" />
                </span>
                <span>قبض</span>
              </button>
            </div>

            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => {
                  triggerSahlPrint(
                    {
                      kind: "account_statement",
                      titleAr: "قائمة الحسابات وأرصدتها",
                      docNumber: new Date().toISOString().slice(0, 10),
                      dateStr: new Date().toLocaleString("en-GB"),
                      lines: accountsList.map((a) => ({
                        code: String(a.accountNumber),
                        name: String(a.name),
                        unitName: a.accountType === "supplier" ? "مورد" : "عميل",
                        quantity: 1,
                        unitPrice: Number(a.currentBalance),
                        total: Number(a.currentBalance),
                      })),
                      total: Math.round((summary.totalDebit - summary.totalCredit) * 100) / 100,
                    },
                    {
                      businessName: appSettings?.businessName || "like sahl",
                      businessPhone: appSettings?.businessPhone,
                      businessAddress: appSettings?.businessAddress,
                      currencySymbol: appSettings?.currencySymbol,
                    },
                    sahlConfig
                  );
                }}
                className="sahl-tile flex-1 py-2 px-2 flex items-center justify-center gap-1.5"
              >
                <Printer className="w-4 h-4 text-slate-800" />
                <span>طباعة قائمة الحسابات</span>
              </button>
              <button
                type="button"
                onClick={() => void exportExcel()}
                title="تصدير Excel"
                className="sahl-tile px-2.5 py-2 flex items-center gap-1 text-[#15803D]"
              >
                <Share2 className="w-3.5 h-3.5 text-[#26A9E0]" />
                <span className="text-[10px]">Excel</span>
              </button>
            </div>

            <button
              type="button"
              disabled={!activeAcc}
              onClick={() => setStatementModalMode("statement")}
              className="sahl-tile w-full py-2 px-3 flex items-center justify-between"
            >
              <span>كشف حساب</span>
              <span className="w-5 h-5 rounded-[2px] bg-[#F3C832] flex items-center justify-center text-slate-900">
                <FileText className="w-3.5 h-3.5" />
              </span>
            </button>

            <button
              type="button"
              disabled={!activeAcc}
              onClick={() => setStatementModalMode("items")}
              className="sahl-tile w-full py-2 px-3 flex items-center justify-between"
            >
              <span>كشف حساب بالأصناف</span>
              <span className="w-5 h-5 rounded-[2px] bg-[#F3C832] flex items-center justify-center text-slate-900">
                <Package className="w-3.5 h-3.5" />
              </span>
            </button>

            <button
              type="button"
              disabled={!activeAcc}
              onClick={() => void openCreditInstallmentsModal()}
              className="sahl-tile w-full py-2 px-3 flex items-center justify-between"
            >
              <span>الشيكات والأقساط / الآجل</span>
              <span className="w-5 h-5 rounded-[2px] bg-[#F3C832] flex items-center justify-center text-slate-900">
                <Receipt className="w-3.5 h-3.5" />
              </span>
            </button>

            <button
              type="button"
              onClick={() => setAsOfModalOpen(true)}
              className="sahl-tile w-full py-2 px-3 flex items-center justify-between"
            >
              <span>أرصدة الحسابات بتاريخ سابق</span>
              <span className="w-5 h-5 rounded-[2px] bg-[#F3C832] flex items-center justify-center text-slate-900">
                <CalendarClock className="w-3.5 h-3.5" />
              </span>
            </button>
          </aside>
        </div>
      </div>

      {/* STATEMENT & ITEMIZED STATEMENT MODAL */}
      {statementModalMode && statementData && (
        <div className="no-print fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-[4px] border border-[#D4D8DF] shadow-2xl max-w-4xl w-full p-4 space-y-3 text-xs max-h-[88vh] flex flex-col">
            <div className="flex items-center justify-between border-b pb-2">
              <div>
                <h3 className="font-extrabold text-sm text-slate-900">
                  {statementModalMode === "items" ? "كشف حساب بالأصناف:" : "كشف حساب تفصيلي:"}{" "}
                  <span className="text-[#169F47]">{String((statementData.account as Record<string, unknown>).name)}</span>
                </h3>
                {Boolean((statementData.account as Record<string, unknown>).notes) && (
                  <p className="text-[11px] text-amber-800 bg-amber-50 px-2 py-0.5 rounded mt-0.5">
                    ملاحظة: {String((statementData.account as Record<string, unknown>).notes)}
                  </p>
                )}
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={statementPeriod}
                  onChange={(e) => setStatementPeriod(e.target.value as "month" | "all")}
                  className="sahl-input px-2.5 py-1 font-bold"
                >
                  <option value="all">كل الحركات</option>
                  <option value="month">الشهر الحالي (مع رصيد سابق)</option>
                </select>
                <button type="button" onClick={() => setStatementModalMode(null)}><X className="w-4 h-4" /></button>
              </div>
            </div>

            {Number(statementData.priorBalance || 0) !== 0 && (
              <div className="bg-[#E8FAEE] border border-[#8AD7A4] text-[#0E6D31] px-3 py-1.5 rounded-[2px] font-bold">
                رصيد سابق مرحّل: {fmtCurrency(Number(statementData.priorBalance))}
              </div>
            )}

            <div className="overflow-y-auto flex-1 space-y-3">
              {statementModalMode === "statement" ? (
                <>
                  <table className="sahl-grid">
                    <thead>
                      <tr>
                        <th>التاريخ</th>
                        <th>الحركة</th>
                        <th>عليه (مدين)</th>
                        <th>له (دائن)</th>
                        <th>الرصيد</th>
                      </tr>
                    </thead>
                    <tbody>
                      {entries.map((en) => (
                        <tr
                          key={String(en.id)}
                          onClick={() => setSelectedEntryRefId(String(en.refId))}
                          className={`cursor-pointer ${selectedEntryRefId === en.refId ? "sahl-row-selected font-bold" : ""}`}
                        >
                          <td>{fmtDateTime(String(en.entryDate))}</td>
                          <td className="font-bold">{String(en.notes || en.refType)}</td>
                          <td>{Number(en.debitAmount) > 0 ? fmtCurrency(Number(en.debitAmount)) : "—"}</td>
                          <td>{Number(en.creditAmount) > 0 ? fmtCurrency(Number(en.creditAmount)) : "—"}</td>
                          <td className="font-extrabold">{fmtCurrency(Number(en.balanceAfter))}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {selectedEntryRefId && invLinesMap[selectedEntryRefId] && (
                    <div className="sahl-panel p-2.5 bg-[#F5F6F8] space-y-1">
                      <p className="font-extrabold text-slate-800">أصناف الحركة المحددة:</p>
                      {invLinesMap[selectedEntryRefId].map((l, idx) => (
                        <div key={idx} className="flex justify-between">
                          <span>{l.itemName} (×{l.quantity} @ {fmtCurrency(l.unitPrice)})</span>
                          <strong>{fmtCurrency(l.lineFinal)}</strong>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <table className="sahl-grid">
                  <thead>
                    <tr>
                      <th>التاريخ</th>
                      <th>الحركة</th>
                      <th>الصنف</th>
                      <th>الكمية</th>
                      <th>السعر</th>
                      <th>الإجمالي</th>
                    </tr>
                  </thead>
                  <tbody>
                    {entries.flatMap((en) => {
                      const lines = invLinesMap[String(en.refId)] || [];
                      return lines.map((l, idx) => (
                        <tr key={`${en.id}-${idx}`}>
                          <td>{fmtDateTime(String(en.entryDate))}</td>
                          <td className="font-bold">{String(en.notes || en.refType)}</td>
                          <td className="font-bold">{l.itemName}</td>
                          <td>{l.quantity}</td>
                          <td>{fmtCurrency(l.unitPrice)}</td>
                          <td className="font-extrabold text-[#169F47]">{fmtCurrency(l.lineFinal)}</td>
                        </tr>
                      ));
                    })}
                    {Object.keys(invLinesMap).length === 0 && (
                      <tr><td colSpan={6} className="text-center p-6 text-slate-400">لا توجد فواتير أصناف مسجلة لهذا الحساب في الفترة.</td></tr>
                    )}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}

      {/* CREDIT / INSTALLMENTS INVOICES MODAL */}
      {creditModalOpen && (
        <div className="no-print fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-[4px] border border-[#D4D8DF] shadow-xl max-w-2xl w-full p-4 space-y-3 text-xs">
            <div className="flex justify-between items-center border-b pb-2">
              <h3 className="font-extrabold text-sm">{creditModalTitle}{activeAcc ? ` — ${String(activeAcc.name)}` : ""}</h3>
              <button type="button" onClick={() => setCreditModalOpen(false)}><X className="w-4 h-4" /></button>
            </div>
            <table className="sahl-grid">
              <thead>
                <tr>
                  <th>رقم الفاتورة</th>
                  <th>التاريخ</th>
                  <th>النوع</th>
                  <th>الإجمالي</th>
                  <th>المدفوع</th>
                  <th>المتبقي</th>
                </tr>
              </thead>
              <tbody>
                {creditInvoices.map((inv) => {
                  const tot = Number(inv.total || 0);
                  const paid = Number(inv.paidAmount || 0);
                  return (
                    <tr key={String(inv.id)}>
                      <td className="font-bold">#{String(inv.invoiceNumber)}</td>
                      <td>{fmtDateTime(String(inv.invoiceDate))}</td>
                      <td>{String(inv.invoiceType)}</td>
                      <td className="font-bold">{fmtCurrency(tot)}</td>
                      <td>{fmtCurrency(paid)}</td>
                      <td className="font-black text-rose-700">{fmtCurrency(Math.max(0, tot - paid))}</td>
                    </tr>
                  );
                })}
                {creditInvoices.length === 0 && (
                  <tr><td colSpan={6} className="text-center p-6 text-slate-400">لا توجد فواتير آجلة مفتوحة لهذا الحساب.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* AS OF HISTORICAL DATE BALANCES MODAL */}
      {asOfModalOpen && (
        <div className="no-print fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-[4px] border border-[#D4D8DF] shadow-xl max-w-sm w-full p-4 space-y-3 text-xs">
            <div className="flex justify-between items-center border-b pb-2">
              <h3 className="font-extrabold text-sm">عرض أرصدة الحسابات بتاريخ سابق</h3>
              <button type="button" onClick={() => setAsOfModalOpen(false)}><X className="w-4 h-4" /></button>
            </div>
            <div>
              <label className="block font-bold mb-1">اختر التاريخ المطلوب حساب الأرصدة حتى نهايته:</label>
              <input
                type="date"
                value={asOfDraft}
                onChange={(e) => setAsOfDraft(e.target.value)}
                className="sahl-input w-full px-3 py-2 font-bold"
              />
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setAsOfDate(asOfDraft);
                  setAsOfModalOpen(false);
                }}
                className="sahl-btn-yellow flex-1 py-2"
              >
                عرض الأرصدة بهذا التاريخ
              </button>
              <button
                type="button"
                onClick={() => {
                  setAsOfDate("");
                  setAsOfModalOpen(false);
                }}
                className="sahl-tile px-3 py-2"
              >
                الرصيد الحالي
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ACCOUNT CREATE/EDIT VIBRANT GREEN SAHL MODAL (13_account_card.png) */}
      {modalOpen && (
        <div className="no-print fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-3">
          <div className="sahl-modal-green rounded-[3px] border border-[#0E873A] shadow-2xl max-w-3xl w-full overflow-hidden text-xs max-h-[92vh] flex flex-col">
            <div className="flex justify-between items-center px-4 py-2 bg-[#149F47] border-b border-[#0E873A]">
              <h3 className="font-black text-sm text-white">
                {editId ? "تعديل بيانات الحساب" : "كارت حساب جديد"}
              </h3>
              <button onClick={() => setModalOpen(false)} className="p-1 text-white hover:bg-white/15 rounded-[2px]">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3 overflow-y-auto">
              {/* Top Row: Name + 4 Radio Type Pills (عميل | مورد | مندوب بيع | أخرى) */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                <div className="sm:col-span-6">
                  <label className="block font-extrabold mb-1 text-white">اسم الحساب *</label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="اكتب اسم العميل أو المورد..."
                    className="w-full px-3 py-1.5 bg-white text-slate-900 font-extrabold rounded-[2px] outline-none focus:ring-2 focus:ring-[#F5D23B]"
                  />
                </div>
                <div className="sm:col-span-6">
                  <label className="block font-extrabold mb-1 text-white">طبيعة الحساب</label>
                  <div className="grid grid-cols-4 gap-1 bg-[#149F47] p-1 rounded-[2px] border border-[#0E873A]">
                    {[
                      { id: "customer", label: "عميل" },
                      { id: "supplier", label: "مورد" },
                      { id: "sales_rep", label: "مندوب بيع" },
                      { id: "other", label: "أخرى" },
                    ].map((tp) => (
                      <button
                        key={tp.id}
                        type="button"
                        onClick={() => setAccountType(tp.id)}
                        className={`py-1.5 rounded-[2px] font-extrabold text-[11px] transition ${
                          accountType === tp.id
                            ? "bg-[#F5D23B] text-slate-950 shadow-xs"
                            : "text-white hover:bg-white/10"
                        }`}
                      >
                        {tp.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* 4 Sahl Emerald Sub-Groups */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {/* Group 1: رصيد الحساب الإفتتاحى & فواتير البيع */}
                <div className="sahl-group-green rounded-[2px] p-3 space-y-2.5">
                  <div className="font-extrabold text-center text-white border-b border-white/20 pb-1">
                    رصيد الحساب الإفتتاحى وفواتير البيع
                  </div>
                  {!editId && (
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block font-bold mb-1 text-white/95">الرصيد الافتتاحي</label>
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={openingBalance}
                          onChange={(e) => setOpeningBalance(Number(e.target.value))}
                          className="w-full px-2.5 py-1.5 bg-white text-slate-900 rounded-[2px] font-black text-center"
                        />
                      </div>
                      <div>
                        <label className="block font-bold mb-1 text-white/95">نوع الرصيد</label>
                        <select
                          value={openingSide}
                          onChange={(e) => setOpeningSide(e.target.value as "debit" | "credit")}
                          className="w-full px-2 py-1.5 bg-white text-slate-900 rounded-[2px] font-bold"
                        >
                          <option value="debit">عليه (مدين)</option>
                          <option value="credit">له (دائن)</option>
                        </select>
                      </div>
                    </div>
                  )}
                  <div>
                    <label className="block font-bold mb-1 text-white/95">سعر البيع الافتراضي للعميل</label>
                    <select
                      value={defaultTier}
                      onChange={(e) => setDefaultTier(e.target.value)}
                      className="w-full px-2.5 py-1.5 bg-white text-slate-900 rounded-[2px] font-bold"
                    >
                      <option value="">الافتراضي (سعر البيع / قطاعي)</option>
                      {priceTiers.map((t) => (
                        <option key={t.id} value={t.id}>{t.nameAr}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-bold mb-1 text-white/95">التصنيف (منطقة / مجموعة)</label>
                    <input
                      type="text"
                      value={classification}
                      onChange={(e) => setClassification(e.target.value)}
                      className="w-full px-2.5 py-1.5 bg-white text-slate-900 rounded-[2px]"
                    />
                  </div>
                </div>

                {/* Group 2: بيانات الاتصال وأكواد وتصنيفات */}
                <div className="sahl-group-green rounded-[2px] p-3 space-y-2">
                  <div className="font-extrabold text-center text-white border-b border-white/20 pb-1">
                    بيانات الاتصال والأكواد
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block font-bold mb-1 text-white/95">الموبايل</label>
                      <input type="text" value={phone} onChange={(e) => setPhone(e.target.value)} className="w-full px-2.5 py-1.5 bg-white text-slate-900 rounded-[2px]" />
                    </div>
                    <div>
                      <label className="block font-bold mb-1 text-white/95">كود الحساب</label>
                      <input type="text" value={code} onChange={(e) => setCode(e.target.value)} className="w-full px-2.5 py-1.5 bg-white text-slate-900 rounded-[2px] font-mono" />
                    </div>
                    <div>
                      <label className="block font-bold mb-1 text-white/95">العنوان ١</label>
                      <input type="text" value={address1} onChange={(e) => setAddress1(e.target.value)} className="w-full px-2.5 py-1.5 bg-white text-slate-900 rounded-[2px]" />
                    </div>
                    <div>
                      <label className="block font-bold mb-1 text-white/95">العنوان ٢</label>
                      <input type="text" value={address2} onChange={(e) => setAddress2(e.target.value)} className="w-full px-2.5 py-1.5 bg-white text-slate-900 rounded-[2px]" />
                    </div>
                    <div>
                      <label className="block font-bold mb-1 text-white/95">الرقم الضريبي</label>
                      <input type="text" value={taxNumber} onChange={(e) => setTaxNumber(e.target.value)} className="w-full px-2.5 py-1.5 bg-white text-slate-900 rounded-[2px]" />
                    </div>
                    <div>
                      <label className="block font-bold mb-1 text-white/95">البريد الإلكتروني</label>
                      <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="w-full px-2.5 py-1.5 bg-white text-slate-900 rounded-[2px]" />
                    </div>
                  </div>
                </div>
              </div>

              {/* Group 3: أخرى وملاحظات */}
              <div className="sahl-group-green rounded-[2px] p-3 grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
                <div className="sm:col-span-9">
                  <label className="block font-bold mb-1 text-white/95">ملاحظات الحساب (تظهر مع الحسابات تحت المراجعة)</label>
                  <input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} className="w-full px-2.5 py-1.5 bg-white text-slate-900 rounded-[2px]" />
                </div>
                <label className="sm:col-span-3 flex items-center gap-2 font-extrabold text-white cursor-pointer pt-4">
                  <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
                  <span>الحساب نشط</span>
                </label>
              </div>

              {formErr && <p className="bg-[#F5D23B] text-slate-950 px-3 py-1.5 rounded-[2px] font-extrabold">{formErr}</p>}

              <div className="flex items-center justify-between pt-2 border-t border-white/25">
                <button
                  type="button"
                  onClick={() => void saveAccount(false)}
                  className="bg-[#F5D23B] hover:bg-[#E7BE1E] text-slate-950 font-black px-8 py-2 rounded-[2px] flex flex-col items-center leading-tight shadow-xs"
                >
                  <span className="flex items-center gap-1 text-xs"><Check className="w-4 h-4 text-[#00A8E8] stroke-[3]" /> حفظ</span>
                  <span className="text-[9px] text-slate-700 font-bold">ENTER</span>
                </button>
                <button type="button" onClick={() => setModalOpen(false)} className="bg-[#E2E5EA] hover:bg-white text-slate-900 font-extrabold px-6 py-2.5 rounded-[2px]">
                  تراجع
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
