"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { SahlPageHeader } from "@/components/SahlPageHeader";
import { useErp } from "@/context/ErpContext";
import { triggerSahlPrint } from "@/lib/sahl-print";
import {
  Wallet,
  ArrowDownCircle,
  ArrowUpCircle,
  CalendarClock,
  Plus,
  Search,
  Printer,
  Share2,
  Pin,
  X,
  ArrowLeftRight,
  FileSpreadsheet,
  FileText,
} from "lucide-react";

export default function TreasuryPage() {
  const { bootstrap, appSettings, sahlConfig, canAction, canTab, fmtCurrency, fmtDateTime, fmtNum, beep, refreshSessionAndData } = useErp();
  const accounts = bootstrap?.accounts || [];
  const treasuries = bootstrap?.treasuries || [];
  const items = bootstrap?.items || [];

  const [tab, setTab] = useState<"transactions" | "summary" | "recurring">("transactions");
  const [filterTreasury, setFilterTreasury] = useState("all");
  const [treasuryPinned, setTreasuryPinned] = useState(true);
  const [datePreset, setDatePreset] = useState<"today" | "yesterday" | "week" | "month" | "custom">("today");
  const [fromDate, setFromDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [toDate, setToDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [fromHour, setFromHour] = useState("00:00");
  const [toHour, setToHour] = useState("23:59");
  const [noteQuery, setNoteQuery] = useState("");
  const [selectedTxId, setSelectedTxId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const [data, setData] = useState<{
    summary: Array<Record<string, unknown>>;
    transactions: Array<Record<string, unknown>>;
    vouchers: Array<Record<string, unknown>>;
    expenseCategories: Array<Record<string, unknown>>;
    categoryBreakdown: Array<{ id: string; name: string; kind: string; costGroup: string; totalAmount: number; count: number }>;
    recurringExpenses: Array<Record<string, unknown>>;
    monthKey: string;
  }>({
    summary: [],
    transactions: [],
    vouchers: [],
    expenseCategories: [],
    categoryBreakdown: [],
    recurringExpenses: [],
    monthKey: "",
  });

  // Voucher Modal
  const [voucherModalOpen, setVoucherModalOpen] = useState(false);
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

  // Transfer Between Treasuries Modal
  const [transferModalOpen, setTransferModalOpen] = useState(false);
  const [trFromId, setTrFromId] = useState(treasuries[0]?.id || "tr-cash");
  const [trToId, setTrToId] = useState(treasuries[1]?.id || treasuries[0]?.id || "");
  const [trAmount, setTrAmount] = useState<number>(0);
  const [trNotes, setTrNotes] = useState("تحويل نقدية بين الخزائن");
  const [trMsg, setTrMsg] = useState("");

  // Breakdown Analytics Modal ("تحليل المصروفات" / "تحليل المقبوضات") & Direction filter
  const [analysisModalKind, setAnalysisModalKind] = useState<"payment" | "receipt" | null>(null);
  const [directionFilter, setDirectionFilter] = useState<"all" | "receipt" | "payment">("all");
  const [dailyEntryOpen, setDailyEntryOpen] = useState(false);
  const [dailyRows, setDailyRows] = useState<Array<{ type: "receipt" | "payment"; accountId: string; amount: number; notes: string }>>([
    { type: "receipt", accountId: "", amount: 0, notes: "" },
    { type: "payment", accountId: "", amount: 0, notes: "" },
  ]);
  const [dailySaving, setDailySaving] = useState(false);

  // Sync URL params when navigated from Home Metro tiles, Top Menus, or Accounts screen
  useEffect(() => {
    if (typeof window === "undefined") return;
    const sp = new URLSearchParams(window.location.search);
    const vType = sp.get("voucherType");
    const newKind = sp.get("new");
    const viewKind = sp.get("view");
    const filterKind = sp.get("filter");
    const analysisKind = sp.get("analysis");
    const accId = sp.get("accountId");
    if (vType === "receipt" || vType === "payment") {
      setVoucherType(vType);
      setTargetKind("account");
      if (accId) setVAccountId(accId);
      setVoucherModalOpen(true);
    } else if (newKind === "receipt" || newKind === "expense") {
      setVoucherType(newKind === "receipt" ? "receipt" : "payment");
      setTargetKind("account");
      setVoucherModalOpen(true);
    } else if (viewKind === "transfer") {
      setTransferModalOpen(true);
    } else if (viewKind === "daily_entry") {
      setDailyEntryOpen(true);
    } else if (viewKind === "daily") {
      setTab("transactions");
    }
    if (filterKind === "receipt" || filterKind === "payment") {
      setDirectionFilter(filterKind);
      setTab("transactions");
    }
    if (analysisKind === "receipt" || analysisKind === "payment") {
      setAnalysisModalKind(analysisKind);
    }
  }, []);

  useEffect(() => {
    if (treasuries[0] && !treasuries.some((t) => t.id === vTreasuryId)) {
      setVTreasuryId(treasuries[0].id);
    }
    if (treasuries.length >= 2 && !trToId) {
      setTrFromId(treasuries[0].id);
      setTrToId(treasuries[1].id);
    }
  }, [treasuries, vTreasuryId, trToId]);

  function applyDatePreset(preset: "today" | "yesterday" | "week" | "month" | "custom") {
    setDatePreset(preset);
    const now = new Date();
    const fmt = (d: Date) => d.toISOString().slice(0, 10);
    if (preset === "today") {
      setFromDate(fmt(now));
      setToDate(fmt(now));
    } else if (preset === "yesterday") {
      const y = new Date(now);
      y.setDate(y.getDate() - 1);
      setFromDate(fmt(y));
      setToDate(fmt(y));
    } else if (preset === "week") {
      const w = new Date(now);
      w.setDate(w.getDate() - 7);
      setFromDate(fmt(w));
      setToDate(fmt(now));
    } else if (preset === "month") {
      const m = new Date(now.getFullYear(), now.getMonth(), 1);
      setFromDate(fmt(m));
      setToDate(fmt(now));
    }
  }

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
    if (sahlConfig.voucherCloseAfterSave && !sahlConfig.voucherNewAfterSave) {
      setVoucherModalOpen(false);
    } else if (!sahlConfig.voucherNewAfterSave) {
      setVoucherModalOpen(false);
    }
    await refreshSessionAndData(true);
    await loadData();
  }

  async function submitTransfer(e: React.FormEvent) {
    e.preventDefault();
    setTrMsg("");
    const res = await fetch("/api/treasury", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "transfer",
        fromTreasuryId: trFromId,
        toTreasuryId: trToId,
        amount: trAmount,
        notes: trNotes,
      }),
    });
    const d = await res.json();
    if (!res.ok) {
      setTrMsg(d.error || "تعذر التحويل");
      beep("error");
      return;
    }
    beep("save");
    setTrAmount(0);
    setTransferModalOpen(false);
    await refreshSessionAndData(true);
    await loadData();
  }

  async function exportExcel() {
    if (data.transactions.length === 0) return;
    const writeXlsxFile = (await import("write-excel-file/browser")).default;
    const header = [
      { value: "الحركة", fontWeight: "bold" as const },
      { value: "التاريخ والوقت", fontWeight: "bold" as const },
      { value: "الخزينة", fontWeight: "bold" as const },
      { value: "وارد", fontWeight: "bold" as const },
      { value: "منصرف", fontWeight: "bold" as const },
      { value: "الرصيد بعد", fontWeight: "bold" as const },
      { value: "رقم الحركة", fontWeight: "bold" as const },
      { value: "الحساب / ملاحظات", fontWeight: "bold" as const },
    ];
    const rows = data.transactions.map((tx) => [
      { value: String(tx.refType) },
      { value: fmtDateTime(String(tx.txDate)) },
      { value: String(tx.treasuryName) },
      { value: String(tx.amountIn || 0) },
      { value: String(tx.amountOut || 0) },
      { value: String(tx.balanceAfter || 0) },
      { value: String(tx.refNumber || "") },
      { value: `${String(tx.accountName || "")} ${String(tx.notes || "")}`.trim() },
    ]);
    await writeXlsxFile([header, ...rows], { rightToLeft: true }, { worker: false }).toFile("sahl-treasury.xlsx");
  }

  const refTypeLabel: Record<string, string> = {
    sale: "بيع",
    sale_return: "مرتجع بيع",
    purchase: "شراء",
    purchase_return: "مرتجع شراء",
    receipt_voucher: "قبض",
    payment_voucher: "صرف",
    transfer_in: "تحويل وارد",
    transfer_out: "تحويل صادر",
  };

  // Summary metrics matching Screenshot 3 Green & Yellow KPI blocks
  const activeSummaries = useMemo(() => {
    if (filterTreasury === "all") return data.summary;
    return data.summary.filter((s) => String(s.id) === filterTreasury);
  }, [data.summary, filterTreasury]);

  const currentTreasuryBalance = useMemo(
    () => activeSummaries.reduce((sum, s) => sum + Number(s.balance || 0), 0),
    [activeSummaries]
  );
  const previousTreasuryBalance = useMemo(
    () => activeSummaries.reduce((sum, s) => sum + Number(s.previousBalance || 0), 0),
    [activeSummaries]
  );
  const totalInPeriod = useMemo(
    () => activeSummaries.reduce((sum, s) => sum + Number(s.totalIn || 0), 0),
    [activeSummaries]
  );
  const totalOutPeriod = useMemo(
    () => activeSummaries.reduce((sum, s) => sum + Number(s.totalOut || 0), 0),
    [activeSummaries]
  );
  const netPeriodMovement = totalInPeriod - totalOutPeriod;

  return (
    <AppShell pageKey="treasury" title="حركة الخزينة">
      <div className="space-y-2 text-xs">
        <SahlPageHeader
          title="حركة الخزينة"
          refreshing={refreshing}
          onRefresh={async () => {
            setRefreshing(true);
            await loadData();
            setRefreshing(false);
          }}
        />

        {/* MAIN SPLIT LAYOUT: RIGHT FILTER+GRID + LEFT KPI & ACTION DOCK (Screenshot 3) */}
        <div className="no-print flex flex-col xl:flex-row gap-2.5 items-start">
          {/* Right / Main Workspace */}
          <div className="flex-1 w-full min-w-0 space-y-2">
            {/* Filters Bar matching Screenshot 3 */}
            <div className="sahl-panel p-2.5 bg-white space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1">
                  <span className="font-extrabold text-slate-700">الخزينة</span>
                  <select
                    value={filterTreasury}
                    onChange={(e) => setFilterTreasury(e.target.value)}
                    className="sahl-input px-2.5 py-1.5 font-bold min-w-[140px]"
                  >
                    <option value="all">كل الخزائن</option>
                    {treasuries.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </select>
                  {filterTreasury !== "all" && (
                    <button type="button" onClick={() => setFilterTreasury("all")} className="sahl-tile p-1.5">
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setTreasuryPinned((v) => !v)}
                    className={`p-1.5 rounded-[2px] border ${treasuryPinned ? "bg-[#E8FAEE] border-[#19B250] text-[#169F47]" : "sahl-tile"}`}
                    title="تثبيت الخزينة"
                  >
                    <Pin className="w-3.5 h-3.5" />
                  </button>
                </div>

                <select
                  value={datePreset}
                  onChange={(e) => applyDatePreset(e.target.value as "today" | "yesterday" | "week" | "month" | "custom")}
                  className="sahl-input px-2.5 py-1.5 font-bold"
                >
                  <option value="today">اليوم</option>
                  <option value="yesterday">أمس</option>
                  <option value="week">آخر 7 أيام</option>
                  <option value="month">هذا الشهر</option>
                  <option value="custom">فترة مخصصة</option>
                </select>

                <div className="flex items-center gap-1">
                  <input
                    type="date"
                    value={fromDate}
                    onChange={(e) => {
                      setDatePreset("custom");
                      setFromDate(e.target.value);
                    }}
                    className="sahl-input px-2 py-1 font-bold"
                  />
                  <input
                    type="time"
                    value={fromHour}
                    onChange={(e) => setFromHour(e.target.value)}
                    className="sahl-input px-1.5 py-1"
                  />
                  <span className="font-bold text-slate-600 px-0.5">إلى التاريخ</span>
                  <input
                    type="date"
                    value={toDate}
                    onChange={(e) => {
                      setDatePreset("custom");
                      setToDate(e.target.value);
                    }}
                    className="sahl-input px-2 py-1 font-bold"
                  />
                  <input
                    type="time"
                    value={toHour}
                    onChange={(e) => setToHour(e.target.value)}
                    className="sahl-input px-1.5 py-1"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 flex-1">
                  <div className="flex items-center gap-1.5 flex-1 min-w-[200px] max-w-md">
                    <span className="font-extrabold text-slate-700 whitespace-nowrap">رقم الحركة / ملاحظات</span>
                    <input
                      type="text"
                      value={noteQuery}
                      onChange={(e) => setNoteQuery(e.target.value)}
                      placeholder="رقم السند أو الفاتورة أو ملاحظة..."
                      className="sahl-input flex-1 px-2.5 py-1.5"
                    />
                    {noteQuery && (
                      <button type="button" onClick={() => setNoteQuery("")} className="sahl-tile p-1.5">
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <button type="button" onClick={() => void exportExcel()} title="تصدير Excel" className="sahl-tile px-2.5 py-1.5 flex items-center gap-1 text-[#15803D]">
                    <Share2 className="w-3.5 h-3.5 text-[#26A9E0]" />
                    <span>Excel</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      triggerSahlPrint(
                        {
                          kind: "daily_report",
                          titleAr: "تقرير حركة الخزينة",
                          docNumber: fromDate,
                          dateStr: `${fromDate} - ${toDate}`,
                          treasuryName: filterTreasury === "all" ? "كل الخزائن" : treasuries.find((t) => t.id === filterTreasury)?.name,
                          lines: data.transactions
                            .filter((tx) => directionFilter === "all" || (directionFilter === "receipt" ? Number(tx.amountIn) > 0 : Number(tx.amountOut) > 0))
                            .map((tx) => ({
                              code: String(tx.refNumber || "-"),
                              name: `${refTypeLabel[String(tx.refType)] || String(tx.refType)} - ${String(tx.accountName || tx.notes || "")}`,
                              quantity: 1,
                              unitPrice: Number(tx.amountIn) > 0 ? Number(tx.amountIn) : -Number(tx.amountOut),
                              total: Number(tx.balanceAfter),
                            })),
                          total: currentTreasuryBalance,
                        },
                        {
                          businessName: appSettings?.businessName || "like sahl",
                          businessPhone: appSettings?.businessPhone,
                          businessAddress: appSettings?.businessAddress,
                          currencySymbol: appSettings?.currencySymbol,
                        },
                        sahlConfig
                      )
                    }
                    className="sahl-tile px-3 py-1.5 flex items-center gap-1.5"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>طباعة</span>
                  </button>
                  <button type="button" onClick={() => void loadData()} className="sahl-btn-yellow px-4 py-1.5 flex items-center gap-1.5">
                    <Search className="w-3.5 h-3.5" />
                    <span>عرض التقرير</span>
                  </button>
                </div>
              </div>
            </div>

            {directionFilter !== "all" && (
              <div className="no-print bg-[#FFF8DF] border border-[#E5C547] px-3 py-1 flex items-center justify-between font-bold text-amber-950 rounded-[2px]">
                <span>عرض {directionFilter === "receipt" ? "المقبوضات (الوارد) فقط" : "المصروفات (المنصرف) فقط"}</span>
                <button type="button" onClick={() => setDirectionFilter("all")} className="sahl-tile px-2 py-0.5 text-[11px]">إظهار الكل</button>
              </div>
            )}

            {/* Sub-Tabs Directly Above Grid matching Screenshot 3 ("ملخص" / "حركات" Cyan / "مصاريف ثابتة") */}
            <div className="flex items-end gap-1 border-b border-[#C5CBD4] px-1">
              {canTab("treasury", "transactions") && (
                <button
                  type="button"
                  onClick={() => setTab("transactions")}
                  className={`px-5 py-1.5 rounded-t-[3px] border border-b-0 font-extrabold transition ${
                    tab === "transactions"
                      ? "bg-[#26A9E0] border-[#1B90C2] text-white"
                      : "bg-[#EAECEF] border-[#D4D8DF] text-slate-700 hover:bg-white"
                  }`}
                >
                  حركات
                </button>
              )}
              {canTab("treasury", "summary") && (
                <button
                  type="button"
                  onClick={() => setTab("summary")}
                  className={`px-5 py-1.5 rounded-t-[3px] border border-b-0 font-extrabold transition ${
                    tab === "summary"
                      ? "bg-[#26A9E0] border-[#1B90C2] text-white"
                      : "bg-[#EAECEF] border-[#D4D8DF] text-slate-700 hover:bg-white"
                  }`}
                >
                  ملخص
                </button>
              )}
              {canTab("treasury", "recurring") && (
                <button
                  type="button"
                  onClick={() => setTab("recurring")}
                  className={`px-4 py-1.5 rounded-t-[3px] border border-b-0 font-extrabold transition ${
                    tab === "recurring"
                      ? "bg-[#26A9E0] border-[#1B90C2] text-white"
                      : "bg-[#EAECEF] border-[#D4D8DF] text-slate-700 hover:bg-white"
                  }`}
                >
                  المصاريف الثابتة والـ Sponsor
                </button>
              )}
            </div>

            {/* TAB 1: TRANSACTIONS GRID (Screenshot 3!) */}
            {tab === "transactions" && (
              <div className="sahl-panel overflow-x-auto max-h-[58vh] overflow-y-auto pb-0.5">
                <table className="sahl-grid">
                  <thead className="sticky top-0 z-10">
                    <tr>
                      <th>الحركة</th>
                      <th>التاريخ</th>
                      <th>الوقت</th>
                      <th>وارد</th>
                      <th>منصرف</th>
                      <th>الرصيد</th>
                      <th>رقم الحركة</th>
                      <th>الحساب / الخزينة</th>
                      <th>ملاحظات</th>
                    </tr>
                  </thead>
                  <tbody>
                    {/* Previous Balance Green Row */}
                    <tr className="sahl-row-selected font-extrabold h-7">
                      <td>رصيد سابق</td>
                      <td>{fromDate}</td>
                      <td>{fromHour}</td>
                      <td className="font-black">{fmtCurrency(previousTreasuryBalance)}</td>
                      <td>0</td>
                      <td className="font-black">{fmtCurrency(previousTreasuryBalance)}</td>
                      <td>—</td>
                      <td>كل الخزائن المحددة</td>
                      <td>الرصيد المرحل قبل بداية الفترة</td>
                    </tr>
                    {data.transactions
                      .filter((tx) => directionFilter === "all" || (directionFilter === "receipt" ? Number(tx.amountIn) > 0 : Number(tx.amountOut) > 0))
                      .map((tx) => {
                      const id = String(tx.id);
                      const dt = new Date(String(tx.txDate));
                      const datePart = dt.toLocaleDateString("en-GB");
                      const timePart = dt.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" });
                      return (
                        <tr
                          key={id}
                          onClick={() => setSelectedTxId(id)}
                          className={`cursor-pointer h-7 ${selectedTxId === id ? "sahl-row-selected font-bold" : ""}`}
                        >
                          <td className="font-bold">{refTypeLabel[String(tx.refType)] || String(tx.refType)}</td>
                          <td className="whitespace-nowrap">{datePart}</td>
                          <td className="whitespace-nowrap font-mono text-[11px]">{timePart}</td>
                          <td className="font-extrabold text-[#15803D]">
                            {Number(tx.amountIn) > 0 ? fmtCurrency(Number(tx.amountIn)) : "0"}
                          </td>
                          <td className="font-extrabold text-rose-700">
                            {Number(tx.amountOut) > 0 ? fmtCurrency(Number(tx.amountOut)) : "0"}
                          </td>
                          <td className="font-black">{fmtCurrency(Number(tx.balanceAfter))}</td>
                          <td className="font-mono">{String(tx.refNumber || "—")}</td>
                          <td className="font-bold">
                            {String(tx.accountName || tx.treasuryName || "—")}
                          </td>
                          <td className="text-slate-600">{String(tx.notes || "")}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot className="sticky bottom-0">
                    <tr>
                      <td className="font-black">{fmtNum(data.transactions.length)} حركة</td>
                      <td colSpan={2}>الإجمالى خلال الفترة</td>
                      <td className="font-black">{fmtCurrency(totalInPeriod)}</td>
                      <td className="font-black">{fmtCurrency(totalOutPeriod)}</td>
                      <td className="font-black">{fmtCurrency(currentTreasuryBalance)}</td>
                      <td colSpan={3} />
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}

            {/* TAB 2: TREASURIES SUMMARY CARDS */}
            {tab === "summary" && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                {data.summary.map((s) => (
                  <div key={String(s.id)} className="sahl-panel p-3.5 space-y-2 bg-white">
                    <div className="flex items-center justify-between border-b pb-1.5">
                      <h3 className="font-extrabold text-sm text-slate-900 flex items-center gap-1.5">
                        <Wallet className="w-4 h-4 text-[#19B250]" />
                        <span>{String(s.name)}</span>
                      </h3>
                      <span className="text-[10px] px-2 py-0.5 bg-[#EAECEF] font-bold rounded-[2px]">{String(s.treasuryType)}</span>
                    </div>
                    <div className="space-y-1 text-slate-700">
                      <div className="flex justify-between"><span>الرصيد السابق:</span><strong>{fmtCurrency(Number(s.previousBalance))}</strong></div>
                      <div className="flex justify-between text-[#169F47]"><span>الوارد:</span><strong>+ {fmtCurrency(Number(s.totalIn))}</strong></div>
                      <div className="flex justify-between text-rose-700"><span>المنصرف:</span><strong>- {fmtCurrency(Number(s.totalOut))}</strong></div>
                      <div className="flex justify-between border-t pt-1.5 text-sm font-black bg-[#E8FAEE] px-2 py-1 rounded-[2px]">
                        <span>الرصيد الحالى:</span>
                        <span className="text-[#0E6D31]">{fmtCurrency(Number(s.balance))}</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* TAB 3: FIXED RECURRING MONTHLY EXPENSES */}
            {tab === "recurring" && (
              <div className="sahl-panel p-3.5 space-y-3 bg-white">
                <h3 className="font-extrabold text-sm flex items-center gap-1.5">
                  <CalendarClock className="w-4 h-4 text-[#19B250]" />
                  <span>المصاريف الثابتة الشهرية التلقائية — شهر {data.monthKey}</span>
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {data.recurringExpenses.map((r) => (
                    <div key={String(r.id)} className="border border-[#D4D8DF] rounded-[3px] p-3 flex items-center justify-between bg-[#F9FAFB]">
                      <div>
                        <div className="font-extrabold text-slate-900">{String(r.categoryName)}</div>
                        <div className="text-[11px] text-slate-500">
                          القيمة الافتراضية: {fmtCurrency(Number(r.expectedAmount))} — الحالة:{" "}
                          <strong className={r.status === "paid" ? "text-[#169F47]" : "text-amber-700"}>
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
                          className="sahl-btn-green px-3 py-1.5 text-xs"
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

          {/* LEFT KPI BLOCKS + ACTION TILES DOCK (Screenshot 3!) */}
          <aside className="w-full xl:w-64 shrink-0 space-y-2">
            {/* Dual KPI Cards (Emerald Green + Sahl Gold) */}
            <div className="grid grid-cols-2 gap-1.5">
              <div className="bg-[#19B250] text-white border border-[#138C3E] rounded-[3px] p-2.5 text-center">
                <div className="text-[10px] font-bold opacity-95">رصيد الخزينة الحالى</div>
                <div className="text-base font-black mt-0.5">{fmtCurrency(currentTreasuryBalance)}</div>
              </div>
              <div className="bg-[#F3C832] text-slate-950 border border-[#DBB01E] rounded-[3px] p-2.5 text-center">
                <div className="text-[10px] font-extrabold">صافى حركة الفترة</div>
                <div className="text-base font-black mt-0.5">{fmtCurrency(netPeriodMovement)}</div>
              </div>
            </div>

            {/* 2x2 Action Tiles Grid */}
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                disabled={!canAction("treasury.voucher")}
                onClick={() => {
                  setVoucherType("receipt");
                  setVoucherModalOpen(true);
                }}
                className="sahl-tile py-3 px-2 flex flex-col items-center gap-1"
              >
                <Plus className="w-6 h-6 text-[#26A9E0] stroke-[2.5]" />
                <span>قبض</span>
              </button>

              <button
                type="button"
                disabled={!canAction("treasury.voucher")}
                onClick={() => {
                  setVoucherType("payment");
                  setVoucherModalOpen(true);
                }}
                className="sahl-tile py-3 px-2 flex flex-col items-center gap-1"
              >
                <Plus className="w-6 h-6 text-[#26A9E0] stroke-[2.5]" />
                <span>صرف</span>
              </button>

              <button
                type="button"
                onClick={() => setTab("recurring")}
                className="sahl-tile py-2.5 px-2 flex flex-col items-center gap-1 text-[11px]"
              >
                <CalendarClock className="w-5 h-5 text-[#D97706]" />
                <span>مصاريف ثابتة</span>
              </button>

              <button
                type="button"
                onClick={() => setTab("summary")}
                className="sahl-tile py-2.5 px-2 flex flex-col items-center gap-1 text-[11px]"
              >
                <Wallet className="w-5 h-5 text-[#19B250]" />
                <span>ملخص الخزائن</span>
              </button>
            </div>

            {/* Transfer Between Treasuries */}
            <button
              type="button"
              disabled={!canAction("treasury.voucher") || treasuries.length < 2}
              onClick={() => setTransferModalOpen(true)}
              className="sahl-tile w-full py-2.5 px-3 flex items-center justify-center gap-2"
            >
              <ArrowLeftRight className="w-4 h-4 text-[#26A9E0]" />
              <span>تحويل من خزينة لأخرى</span>
            </button>

            {/* Quick Daily Treasury Entry */}
            <button
              type="button"
              disabled={!canAction("treasury.voucher")}
              onClick={() => {
                setTargetKind("category");
                setVoucherType("payment");
                setVoucherModalOpen(true);
              }}
              className="sahl-tile w-full py-2.5 px-3 flex items-center justify-center gap-2"
            >
              <FileSpreadsheet className="w-4 h-4 text-slate-800" />
              <span>إدخال حركة الخزينة اليومية</span>
            </button>

            {/* Expense & Receipt Analytics Buttons */}
            <button
              type="button"
              onClick={() => setAnalysisModalKind("payment")}
              className="sahl-tile w-full py-2 px-3 flex items-center justify-between"
            >
              <span>تحليل المصروفات</span>
              <span className="w-5 h-5 rounded-[2px] bg-[#F3C832] flex items-center justify-center text-slate-900">
                <FileText className="w-3.5 h-3.5" />
              </span>
            </button>

            <button
              type="button"
              onClick={() => setAnalysisModalKind("receipt")}
              className="sahl-tile w-full py-2 px-3 flex items-center justify-between"
            >
              <span>تحليل المقبوضات</span>
              <span className="w-5 h-5 rounded-[2px] bg-[#F3C832] flex items-center justify-center text-slate-900">
                <FileText className="w-3.5 h-3.5" />
              </span>
            </button>
          </aside>
        </div>
      </div>

      {/* REAL SAHL DEDICATED RECEIPT / EXPENSE VOUCHER SCREEN MODAL (15_voucher_receipt & 28_voucher_expense) */}
      {voucherModalOpen && (
        <div className="no-print fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-3">
          <form onSubmit={submitVoucher} className="bg-[#F4F5F7] rounded-[3px] border border-[#CFD5DE] shadow-2xl max-w-4xl w-full overflow-hidden text-xs">
            <div className="flex flex-col md:flex-row">
              {/* Right Sahl Dock inside Voucher (Matching 15_voucher_receipt.png) */}
              <div className="md:w-40 bg-white border-l border-[#D4D8DF] p-2 flex md:flex-col gap-1.5 shrink-0">
                <div className="bg-[#1AB353] text-white rounded-[2px] p-2 text-center font-black text-base">سهل</div>
                <button
                  type="button"
                  onClick={() => setVoucherType(voucherType === "receipt" ? "payment" : "receipt")}
                  className={`py-2 px-2 rounded-[2px] text-white font-black text-sm transition ${
                    voucherType === "receipt" ? "bg-[#30D276]" : "bg-[#FF6F6F]"
                  }`}
                >
                  {voucherType === "receipt" ? "قبض" : "صرف"}
                </button>
                <button
                  type="submit"
                  className="bg-[#F5D23B] hover:bg-[#E7BE1E] border border-[#D8B41D] rounded-[2px] flex-1 md:flex-none md:h-28 p-2 flex flex-col items-center justify-center gap-1 font-black text-slate-950"
                >
                  <span className="w-8 h-8 rounded-full bg-[#00A8E8] text-white flex items-center justify-center text-base">✓</span>
                  <span>حفظ | إغلاق</span>
                  <span className="text-[10px] text-slate-700">ENTER / F12</span>
                </button>
                <button
                  type="button"
                  onClick={() => setVoucherModalOpen(false)}
                  className="sahl-tile py-2 px-2 text-center"
                >
                  تراجع
                </button>
              </div>

              {/* Left Main Voucher Fields */}
              <div className="flex-1 p-4 bg-white space-y-3">
                <div className="flex items-center justify-between border-b pb-2">
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => setVoucherType("receipt")}
                      className={`px-4 py-1.5 rounded-[2px] font-extrabold flex items-center gap-1 ${
                        voucherType === "receipt" ? "bg-[#30D276] text-white" : "sahl-tile"
                      }`}
                    >
                      <ArrowDownCircle className="w-3.5 h-3.5" /> قبض (وارد)
                    </button>
                    <button
                      type="button"
                      onClick={() => setVoucherType("payment")}
                      className={`px-4 py-1.5 rounded-[2px] font-extrabold flex items-center gap-1 ${
                        voucherType === "payment" ? "bg-[#FF6F6F] text-white" : "sahl-tile"
                      }`}
                    >
                      <ArrowUpCircle className="w-3.5 h-3.5" /> صرف (منصرف)
                    </button>
                  </div>
                  <button type="button" onClick={() => setVoucherModalOpen(false)}><X className="w-4 h-4 text-slate-500" /></button>
                </div>

                {/* Amount Top Field + Kind Toggle */}
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
                  <div className="sm:col-span-5">
                    <label className="block font-extrabold text-slate-700 mb-1">المبلغ *</label>
                    <input
                      type="number"
                      min="0.01"
                      step="any"
                      required
                      autoFocus
                      value={vAmount || ""}
                      onChange={(e) => setVAmount(Number(e.target.value))}
                      placeholder="0.00"
                      className="sahl-input w-full px-3 py-2 text-xl font-black text-center border-2 border-[#00A8E8]"
                    />
                  </div>
                  <div className="sm:col-span-7 space-y-1">
                    <label className="block font-extrabold text-slate-700">توجيه السند</label>
                    <div className="flex gap-2">
                      <label className="flex-1 flex items-center gap-1.5 bg-[#F4F5F7] border border-[#CFD5DE] px-3 py-2 rounded-[2px] cursor-pointer font-bold">
                        <input type="radio" checked={targetKind === "account"} onChange={() => setTargetKind("account")} />
                        <span>الحساب (عميل / مورد)</span>
                      </label>
                      <label className="flex-1 flex items-center gap-1.5 bg-[#F4F5F7] border border-[#CFD5DE] px-3 py-2 rounded-[2px] cursor-pointer font-bold">
                        <input type="radio" checked={targetKind === "category"} onChange={() => setTargetKind("category")} />
                        <span>{voucherType === "receipt" ? "بند الإيراد" : "بند المصروف"}</span>
                      </label>
                    </div>
                  </div>
                </div>

                {targetKind === "account" ? (
                  <div>
                    <label className="block font-bold mb-1">الحساب</label>
                    <select value={vAccountId} onChange={(e) => setVAccountId(e.target.value)} required className="sahl-input w-full px-3 py-2 font-bold">
                      <option value="">-- اختر عميل أو مورد --</option>
                      {accounts.map((a) => (
                        <option key={a.id} value={a.id}>{a.name} (رصيد: {fmtCurrency(a.currentBalance)})</option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div className="space-y-2 bg-[#F8FAFC] p-2.5 border border-[#E2E6EC] rounded-[2px]">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div>
                        <label className="block font-bold mb-1">{voucherType === "receipt" ? "بند الإيراد" : "بند المصروف"}</label>
                        <select value={vCategoryId} onChange={(e) => setVCategoryId(e.target.value)} className="sahl-input w-full px-3 py-1.5">
                          <option value="">-- اختر بند أو اكتب جديداً --</option>
                          {data.expenseCategories
                            .filter((c) => (voucherType === "receipt" ? c.kind === "revenue" : c.kind === "expense"))
                            .map((c) => <option key={String(c.id)} value={String(c.id)}>{String(c.name)}</option>)}
                        </select>
                      </div>
                      <div>
                        <label className="block font-bold mb-1">تصنيف البند</label>
                        <select value={costGroup} onChange={(e) => setCostGroup(e.target.value)} className="sahl-input w-full px-2 py-1.5">
                          <option value="operating">تشغيلي (إيجار/كهرباء)</option>
                          <option value="shipping">شحن ونقل بضاعة</option>
                          <option value="sponsor">دعاية و Sponsor</option>
                          <option value="admin">إداري</option>
                          <option value="other_income">إيراد خدمة/صيانة</option>
                        </select>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input type="text" value={newCatName} onChange={(e) => setNewCatName(e.target.value)} placeholder="مثال: إيجارات، صيانة، كهرباء، شحن..." className="sahl-input px-3 py-1.5" />
                      <select value={vLinkedItemId} onChange={(e) => setVLinkedItemId(e.target.value)} className="sahl-input px-3 py-1.5">
                        <option value="">-- مصروف عام (أو تحميل على صنف) --</option>
                        {items.slice(0, 200).map((it) => <option key={it.id} value={it.id}>{it.nameAr}</option>)}
                      </select>
                    </div>
                  </div>
                )}

                <div>
                  <label className="block font-bold mb-1">ملاحظات</label>
                  <input type="text" value={vNotes} onChange={(e) => setVNotes(e.target.value)} placeholder="ملاحظة السند..." className="sahl-input w-full px-3 py-1.5" />
                </div>

                {/* Cyan Tab Section matching Sahl Voucher bottom half */}
                <div className="border-t-2 border-[#00A8E8] pt-2 grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <span className="inline-block bg-[#00A8E8] text-white px-4 py-1 rounded-t-[2px] font-extrabold text-[11px] mb-1.5">
                      عام · بيانات الخزينة
                    </span>
                    <select value={vTreasuryId} onChange={(e) => setVTreasuryId(e.target.value)} className="sahl-input w-full px-3 py-2 font-bold">
                      {treasuries.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                    </select>
                  </div>
                  <div className="flex items-end">
                    <button type="submit" className="w-full py-2 sahl-btn-green text-xs">
                      حفظ المستند وتحديث الخزينة الآن
                    </button>
                  </div>
                </div>
                {msg && <p className="text-rose-700 font-bold bg-rose-50 px-3 py-1.5 rounded-[2px]">{msg}</p>}
              </div>
            </div>
          </form>
        </div>
      )}

      {/* TREASURY-TO-TREASURY TRANSFER MODAL */}
      {transferModalOpen && (
        <div className="no-print fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form onSubmit={submitTransfer} className="bg-white rounded-[4px] border border-[#D4D8DF] shadow-xl max-w-md w-full p-4 space-y-3 text-xs">
            <div className="flex justify-between items-center border-b pb-2">
              <h3 className="font-extrabold text-sm">تحويل نقدية من خزينة لأخرى</h3>
              <button type="button" onClick={() => setTransferModalOpen(false)}><X className="w-4 h-4" /></button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-bold mb-1">من خزينة (المصدر)</label>
                <select value={trFromId} onChange={(e) => setTrFromId(e.target.value)} className="sahl-input w-full px-2.5 py-2 font-bold">
                  {treasuries.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              </div>
              <div>
                <label className="block font-bold mb-1">إلى خزينة (المستلم)</label>
                <select value={trToId} onChange={(e) => setTrToId(e.target.value)} className="sahl-input w-full px-2.5 py-2 font-bold">
                  {treasuries.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              </div>
            </div>
            <div>
              <label className="block font-bold mb-1">مبلغ التحويل</label>
              <input type="number" min="0.01" step="any" required value={trAmount} onChange={(e) => setTrAmount(Number(e.target.value))} className="sahl-input w-full px-3 py-2 font-black" />
            </div>
            <input type="text" value={trNotes} onChange={(e) => setTrNotes(e.target.value)} placeholder="ملاحظة التحويل..." className="sahl-input w-full px-3 py-2" />
            {trMsg && <p className="text-red-600 font-bold">{trMsg}</p>}
            <button type="submit" className="w-full py-2 sahl-btn-yellow">تنفيذ التحويل فوراً</button>
          </form>
        </div>
      )}

      {/* BATCH DAILY TREASURY ENTRY ("إدخال حركة الخزينة اليومية") */}
      {dailyEntryOpen && (
        <div className="no-print fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-[4px] border-2 border-[#1AB353] shadow-2xl max-w-3xl w-full p-4 space-y-3 text-xs">
            <div className="flex justify-between items-center border-b pb-2">
              <h3 className="font-extrabold text-sm text-[#169F47]">إدخال حركة الخزينة اليومية (دفعة واحدة)</h3>
              <button type="button" onClick={() => setDailyEntryOpen(false)}><X className="w-4 h-4" /></button>
            </div>
            <div className="space-y-1.5 max-h-[55vh] overflow-y-auto">
              {dailyRows.map((row, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-1.5 items-center">
                  <select
                    value={row.type}
                    onChange={(e) => setDailyRows((p) => p.map((r, i) => (i === idx ? { ...r, type: e.target.value as "receipt" | "payment" } : r)))}
                    className="col-span-2 sahl-input px-1.5 py-1.5 font-bold"
                  >
                    <option value="receipt">قبض (+)</option>
                    <option value="payment">صرف (-)</option>
                  </select>
                  <select
                    value={row.accountId}
                    onChange={(e) => setDailyRows((p) => p.map((r, i) => (i === idx ? { ...r, accountId: e.target.value } : r)))}
                    className="col-span-4 sahl-input px-1.5 py-1.5 font-bold"
                  >
                    <option value="">-- اختر الحساب --</option>
                    {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={row.amount}
                    onChange={(e) => setDailyRows((p) => p.map((r, i) => (i === idx ? { ...r, amount: Number(e.target.value) } : r)))}
                    placeholder="المبلغ"
                    className="col-span-2 sahl-input px-2 py-1.5 font-black text-center"
                  />
                  <input
                    type="text"
                    value={row.notes}
                    onChange={(e) => setDailyRows((p) => p.map((r, i) => (i === idx ? { ...r, notes: e.target.value } : r)))}
                    placeholder="بيان / ملاحظة..."
                    className="col-span-3 sahl-input px-2 py-1.5"
                  />
                  <button
                    type="button"
                    onClick={() => setDailyRows((p) => p.filter((_, i) => i !== idx))}
                    className="col-span-1 sahl-tile py-1.5 text-red-700"
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
            <div className="flex justify-between items-center border-t pt-2">
              <button
                type="button"
                onClick={() => setDailyRows((p) => [...p, { type: "receipt", accountId: "", amount: 0, notes: "" }])}
                className="sahl-tile px-3 py-1.5 font-bold"
              >
                + إضافة سطر حركة
              </button>
              <button
                type="button"
                disabled={dailySaving}
                onClick={async () => {
                  const valid = dailyRows.filter((r) => r.amount > 0 && r.accountId);
                  if (!valid.length) return;
                  setDailySaving(true);
                  for (const r of valid) {
                    await fetch("/api/treasury", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        voucherType: r.type,
                        targetKind: "account",
                        accountId: r.accountId,
                        treasuryId: vTreasuryId,
                        amount: r.amount,
                        notes: r.notes || "حركة خزينة يومية",
                      }),
                    });
                  }
                  setDailySaving(false);
                  setDailyEntryOpen(false);
                  beep("save");
                  await loadData();
                  await refreshSessionAndData(true);
                }}
                className="sahl-btn-green px-6 py-1.5"
              >
                {dailySaving ? "جاري الحفظ..." : "حفظ كل الحركات"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* EXPENSE / RECEIPT ANALYTICS MODAL */}
      {analysisModalKind && (
        <div className="no-print fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-[4px] border border-[#D4D8DF] shadow-xl max-w-xl w-full p-4 space-y-3 text-xs">
            <div className="flex justify-between items-center border-b pb-2">
              <h3 className="font-extrabold text-sm">
                {analysisModalKind === "payment" ? "تحليل المصروفات حسب البند" : "تحليل المقبوضات حسب البند"}
              </h3>
              <button type="button" onClick={() => setAnalysisModalKind(null)}><X className="w-4 h-4" /></button>
            </div>
            <table className="sahl-grid">
              <thead>
                <tr>
                  <th>البند</th>
                  <th>التصنيف</th>
                  <th>عدد السندات</th>
                  <th>الإجمالي</th>
                </tr>
              </thead>
              <tbody>
                {data.categoryBreakdown
                  .filter((b) => b.kind === analysisModalKind)
                  .map((b) => (
                    <tr key={`${b.kind}-${b.id}`}>
                      <td className="font-bold">{b.name}</td>
                      <td>{b.costGroup}</td>
                      <td className="text-center">{b.count}</td>
                      <td className="font-black text-[#169F47]">{fmtCurrency(b.totalAmount)}</td>
                    </tr>
                  ))}
                {data.categoryBreakdown.filter((b) => b.kind === analysisModalKind).length === 0 && (
                  <tr>
                    <td colSpan={4} className="p-6 text-center text-slate-400">
                      لا توجد سندات بنود مسجلة في الفترة المختارة.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </AppShell>
  );
}
