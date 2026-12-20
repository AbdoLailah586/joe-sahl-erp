"use client";

import React from "react";
import Link from "next/link";
import { AppShell } from "@/components/AppShell";
import { useErp } from "@/context/ErpContext";
import type { SahlModalId } from "@/components/SahlMenuModals";
import {
  Users,
  FolderOpen,
  KeyRound,
  Headphones,
  Handshake,
  LayoutGrid,
} from "lucide-react";

/** Crisp custom white vector glyphs matching real Sahl v17.03 Metro tiles in Image 1 */
function IconHandTruckUp() {
  return (
    <svg viewBox="0 0 64 64" className="w-12 h-12 text-white" fill="currentColor">
      <path d="M12 10h6l10 34h16v5H24L13.5 15H12z" />
      <rect x="24" y="14" width="22" height="22" rx="1.5" fill="#fff" />
      <path d="M35 19l-6 7h4v6h4v-6h4z" fill="#1AB353" />
      <circle cx="24" cy="49" r="5" />
    </svg>
  );
}

function IconMoneyBag() {
  return (
    <svg viewBox="0 0 64 64" className="w-12 h-12 text-white" fill="currentColor">
      <path d="M24 12h16l-3 8H27z" />
      <path d="M23 22h18c9 5 14 14 14 22 0 7-6 11-23 11S9 51 9 44c0-8 5-17 14-22z" />
      <text x="32" y="45" textAnchor="middle" fill="#1AB353" fontSize="20" fontWeight="900" fontFamily="Arial">$</text>
    </svg>
  );
}

function IconPresenter() {
  return (
    <svg viewBox="0 0 64 64" className="w-12 h-12 text-white" fill="currentColor">
      <rect x="8" y="14" width="32" height="22" rx="1.5" fill="none" stroke="currentColor" strokeWidth="3.5" />
      <circle cx="48" cy="18" r="5.5" />
      <path d="M41 26h14l2 14h-4l-1-9h-2v23h-4V39h-2v15h-4V31l-12-5 1.5-3.5L41 26z" />
    </svg>
  );
}

function IconClipboardPencil() {
  return (
    <svg viewBox="0 0 64 64" className="w-12 h-12 text-white" fill="none" stroke="currentColor" strokeWidth="3.2">
      <rect x="14" y="12" width="30" height="40" rx="2" />
      <path d="M22 12V9h14v3" />
      <path d="M20 26l4 4 8-8" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M36 42l14-14 4 4-14 14-6 2z" fill="currentColor" stroke="none" />
    </svg>
  );
}

function IconTableGrid() {
  return (
    <svg viewBox="0 0 64 64" className="w-12 h-12 text-white" fill="currentColor">
      <rect x="10" y="10" width="44" height="44" rx="2" fill="none" stroke="currentColor" strokeWidth="3.5" />
      <rect x="16" y="17" width="32" height="6" />
      <rect x="16" y="26" width="8" height="6" />
      <rect x="27" y="26" width="21" height="6" />
      <rect x="16" y="35" width="8" height="6" />
      <rect x="27" y="35" width="21" height="6" />
      <rect x="16" y="44" width="8" height="5" />
      <rect x="27" y="44" width="21" height="5" />
    </svg>
  );
}

function IconPeopleLines() {
  return (
    <svg viewBox="0 0 64 64" className="w-12 h-12 text-white" fill="currentColor">
      {[18, 32, 46].map((y) => (
        <g key={y}>
          <circle cx="48" cy={y - 2} r="3.5" />
          <path d="M42 4v0" />
          <path d={`M42 ${y + 5}a6 4 0 0 1 12 0z`} />
          <rect x="12" y={y - 3} width="24" height="3" />
          <rect x="12" y={y + 2} width="18" height="3" />
        </g>
      ))}
    </svg>
  );
}

function IconChecklistNavy() {
  return (
    <svg viewBox="0 0 64 64" className="w-12 h-12 text-white" fill="none" stroke="currentColor" strokeWidth="3">
      <rect x="16" y="8" width="32" height="48" rx="3" />
      {[20, 30, 40, 49].map((y) => (
        <g key={y}>
          <path d={`M22 ${y}l2.5 2.5 4.5-4.5`} strokeLinecap="round" strokeLinejoin="round" />
          <line x1="33" y1={y} x2="42" y2={y} strokeLinecap="round" />
        </g>
      ))}
    </svg>
  );
}

function IconChartSearch() {
  return (
    <svg viewBox="0 0 64 64" className="w-12 h-12 text-white" fill="currentColor">
      <rect x="10" y="34" width="7" height="18" />
      <rect x="20" y="24" width="7" height="28" />
      <rect x="30" y="30" width="7" height="22" />
      <rect x="8" y="52" width="44" height="3" />
      <circle cx="38" cy="24" r="10" fill="#003B66" stroke="currentColor" strokeWidth="3.5" />
      <text x="38" y="29" textAnchor="middle" fill="#fff" fontSize="13" fontWeight="900">$</text>
      <path d="M45 31l9 9" stroke="currentColor" strokeWidth="4.5" strokeLinecap="round" />
    </svg>
  );
}

function IconSaleBag() {
  return (
    <svg viewBox="0 0 72 64" className="w-14 h-12 text-white" fill="currentColor">
      <path d="M24 20v-4a12 12 0 0 1 24 0v4" fill="none" stroke="currentColor" strokeWidth="4" />
      <path d="M16 20h40l4 36H12z" rx="2" />
      <text x="36" y="42" textAnchor="middle" fill="#00B85C" fontSize="15" fontWeight="900" fontFamily="Arial">SALE</text>
    </svg>
  );
}

function IconPersonPushBox({ flipped = false }: { flipped?: boolean }) {
  return (
    <svg viewBox="0 0 72 64" className={`w-14 h-12 text-white ${flipped ? "scale-x-[-1]" : ""}`} fill="currentColor">
      <circle cx="24" cy="14" r="5.5" />
      <path d="M18 22h10l6 10h-4l-4-6v12l6 18h-5l-5-14-5 14h-5l6-20V28l-5 6-3-3z" />
      <path d="M35 28l18 20" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" />
      <rect x="42" y="26" width="16" height="16" rx="1" transform="rotate(-22 50 34)" />
      <circle cx="53" cy="50" r="4.5" />
    </svg>
  );
}

function IconExpenseCircle() {
  return (
    <svg viewBox="0 0 64 64" className="w-12 h-12 text-white" fill="none" stroke="currentColor" strokeWidth="3.5">
      <circle cx="30" cy="30" r="20" />
      <text x="27" y="38" textAnchor="middle" fill="currentColor" stroke="none" fontSize="24" fontWeight="900" fontFamily="Arial">$</text>
      <path d="M39 38l11 10-4 2 2 6-4 1-2-6-4 2z" fill="currentColor" stroke="none" />
    </svg>
  );
}

function IconStocktakeBoard() {
  return (
    <svg viewBox="0 0 64 64" className="w-13 h-13 text-white" fill="currentColor">
      <rect x="24" y="6" width="16" height="8" rx="2" />
      <path d="M14 10h36a2 2 0 0 1 2 2v42a2 2 0 0 1-2 2H14a2 2 0 0 1-2-2V12a2 2 0 0 1 2-2z" />
      {[23, 33, 43].map((y) => (
        <g key={y}>
          <path d={`M19 ${y}l2.5 2.5 4.5-4.5`} fill="none" stroke="#00838F" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
          <rect x="29" y={y - 1.5} width="15" height="3.5" fill="#00838F" />
        </g>
      ))}
      <circle cx="48" cy="46" r="10" fill="#00838F" stroke="#fff" strokeWidth="3" />
      <path d="M43 46l3 3 6-6" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function IconCalculatorOps() {
  return (
    <svg viewBox="0 0 64 64" className="w-12 h-12 text-white" fill="none" stroke="currentColor" strokeWidth="3.2">
      <rect x="10" y="10" width="44" height="44" rx="2" />
      <line x1="32" y1="10" x2="32" y2="54" />
      <line x1="10" y1="32" x2="54" y2="32" />
      <path d="M21 16v10M16 21h10" strokeLinecap="round" />
      <path d="M38 21h10" strokeLinecap="round" />
      <path d="M17 39l8 8M25 39l-8 8" strokeLinecap="round" />
      <path d="M38 43h10" strokeLinecap="round" />
      <circle cx="43" cy="38.5" r="1.4" fill="currentColor" stroke="none" />
      <circle cx="43" cy="47.5" r="1.4" fill="currentColor" stroke="none" />
    </svg>
  );
}

function IconSolidBarChart() {
  return (
    <svg viewBox="0 0 64 64" className="w-12 h-12 text-white" fill="currentColor">
      <rect x="10" y="34" width="10" height="18" rx="1" />
      <rect x="24" y="24" width="10" height="28" rx="1" />
      <rect x="38" y="14" width="10" height="38" rx="1" />
      <rect x="8" y="52" width="46" height="3" />
    </svg>
  );
}

function IconReceiptHand() {
  return (
    <svg viewBox="0 0 64 64" className="w-12 h-12 text-white" fill="currentColor">
      {/* Banknotes fanned at top-right */}
      <g transform="rotate(-14 34 22)">
        <rect x="22" y="8" width="24" height="16" rx="1.5" fill="#fff" />
        <rect x="25" y="11" width="18" height="10" rx="1" fill="none" stroke="#2ECC5E" strokeWidth="1.8" />
        <circle cx="34" cy="16" r="2.8" fill="#2ECC5E" />
      </g>
      <g transform="rotate(14 38 24)">
        <rect x="26" y="12" width="24" height="15" rx="1.5" fill="#fff" />
        <rect x="29" y="15" width="18" height="9" rx="1" fill="none" stroke="#2ECC5E" strokeWidth="1.8" />
        <circle cx="38" cy="19.5" r="2.5" fill="#2ECC5E" />
      </g>
      {/* Hand gripping banknotes */}
      <path d="M18 32c0-2.5 2-4 5-4h13c2.5 0 4 1.5 4 3.5s-1.5 3-3.5 3H29v2.5h12c2.5 0 4.5 1.8 4.5 4s-2 4-4.5 4H26c-4 0-8-2.5-8-7v-6z" />
      <rect x="11" y="32" width="6" height="13" rx="1.5" />
    </svg>
  );
}

function IconTruck() {
  return (
    <svg viewBox="0 0 64 64" className="w-13 h-12 text-white" fill="currentColor">
      <rect x="10" y="18" width="28" height="22" rx="1.5" />
      <path d="M38 24h10l7 9v7H38z" />
      <circle cx="20" cy="44" r="5" />
      <circle cx="46" cy="44" r="5" />
    </svg>
  );
}

function IconAdjustExclamations() {
  return (
    <svg viewBox="0 0 64 64" className="w-12 h-12 text-white" fill="currentColor">
      <rect x="13" y="11" width="7" height="27" rx="1.5" />
      <circle cx="16.5" cy="48" r="4.2" />
      <rect x="28.5" y="18" width="7" height="20" rx="1.5" />
      <circle cx="32" cy="48" r="4.2" />
      <rect x="44" y="11" width="7" height="27" rx="1.5" />
      <circle cx="47.5" cy="48" r="4.2" />
    </svg>
  );
}

function openGlobalModal(id: SahlModalId) {
  window.dispatchEvent(new CustomEvent("sahl-open-modal", { detail: id }));
}

export default function DashboardPage() {
  const { appSettings, sahlConfig, updateSahlConfig, isOffline, offlineQueue, featureFlags, canPage, isFlag } = useErp();

  const theme = sahlConfig.homeTheme || "woven";
  const canvasClass =
    theme === "purple"
      ? "sahl-metro-purple text-white"
      : theme === "cyan"
        ? "sahl-metro-cyan text-white"
        : theme === "light"
          ? "sahl-metro-light text-slate-900"
          : "sahl-metro-woven text-white";

  const mutedHeading = theme === "light" ? "text-slate-700" : "text-[#C8C8C8]";

  const topModules = [
    { key: "items", label: "البضاعة", href: "/items", icon: <IconHandTruckUp /> },
    { key: "accounts", label: "الحسابات", href: "/accounts", icon: <Users className="w-12 h-12 stroke-[1.6]" /> },
    { key: "treasury", label: "الخزينة", href: "/treasury", icon: <IconMoneyBag /> },
    { key: "invoices", label: "الفواتير", href: "/invoices", icon: <FolderOpen className="w-12 h-12 stroke-[1.7]" /> },
    { key: "reports", label: "تقارير", href: "/reports", icon: <IconSolidBarChart /> },
  ].filter((t) => canPage(t.key));

  const usagePct =
    Object.keys(featureFlags).length > 0
      ? Math.round((Object.values(featureFlags).filter(Boolean).length / Object.keys(featureFlags).length) * 100)
      : 0;

  return (
    <AppShell pageKey="dashboard" title="ابدأ مع سهل" flushSurface hideFooter>
      <div className={`flex-1 flex flex-col justify-between min-h-[calc(100vh-84px)] select-none transition-colors ${canvasClass}`}>
        <div className="w-full">
          {/* BAND 1: Full-width Darker Header Strip matching Image 1 */}
          <div
            className={`w-full px-3 py-2.5 flex flex-wrap items-center justify-start gap-4 md:gap-5 ${
              theme === "light" ? "bg-[#DCDFE4] border-b border-slate-300" : "bg-black/45 border-b border-white/5"
            }`}
          >
            {/* Rightmost: Green rounded Sahl logo + White title directly on dark strip */}
            <div className="flex items-center gap-3 shrink-0">
              <div className="w-[104px] h-[108px] rounded-[8px] bg-[#19B354] flex flex-col items-center justify-center shadow-md shrink-0">
                <svg viewBox="0 0 64 64" className="w-14 h-14 text-white" fill="none" stroke="currentColor" strokeWidth="2.8">
                  <path d="M8 10h10l6 32h28" strokeLinecap="round" strokeLinejoin="round" />
                  <circle cx="27" cy="50" r="4" fill="currentColor" />
                  <rect x="30" y="10" width="12" height="12" rx="1.5" />
                  <rect x="44" y="10" width="12" height="12" rx="1.5" />
                  <rect x="30" y="24" width="12" height="12" rx="1.5" />
                  <rect x="44" y="24" width="12" height="12" rx="1.5" />
                </svg>
                <span className="text-xl font-black text-white leading-none -mt-0.5">سهل</span>
              </div>

              <div className="w-[190px] sm:w-[208px]">
                <h1 className={`text-[22px] font-bold leading-tight ${theme === "light" ? "text-slate-900" : "text-white"}`}>
                  سهل لإدارة الأعمال
                </h1>
                <p className={`text-[11px] mt-1 leading-relaxed ${theme === "light" ? "text-slate-600" : "text-[#BDBDBD]"}`}>
                  أسهل برنامج لإدارة المحلات والمخازن في العالم العربي
                </p>
              </div>
            </div>

            {/* 5 Equal Square Green Tiles (#1AB353, sharp 0px corners, ~104x104px) */}
            <div className="flex flex-wrap items-center gap-[8px]">
              {topModules.map((mod) => (
                <Link
                  key={mod.key}
                  href={mod.href}
                  className="group w-[96px] h-[96px] sm:w-[106px] sm:h-[106px] bg-[#1AB353] hover:bg-[#23C25E] text-white p-2 flex flex-col items-center justify-between transition"
                >
                  <div className="flex-1 flex items-center justify-center group-hover:scale-105 transition">
                    {mod.icon}
                  </div>
                  <span className="text-[12px] font-semibold">{mod.label}</span>
                </Link>
              ))}
            </div>
          </div>

          {/* BAND 2 & BAND 3: Exact 7-Slot Metro Grid anchored right (matching Image 1!) */}
          <div className="px-3 pt-3 pb-4 w-full overflow-x-auto">
            <div className="w-fit grid grid-cols-7 gap-[8px]" style={{ minWidth: "790px" }}>
              {/* BAND 2 RIGHT (Slots 1-4): ابدأ بمشاهدة الجولة السريعة */}
              <div className="col-span-4 space-y-1.5">
                <p className={`text-[12px] font-semibold ${mutedHeading}`}>ابدأ بمشاهدة الجولة السريعة</p>
                <div className="grid grid-cols-4 gap-[8px]">
                  <button
                    type="button"
                    onClick={() => openGlobalModal("tour")}
                    className="group w-[106px] h-[106px] bg-[#00A2E8] hover:bg-[#19B5F1] text-white p-2 flex flex-col items-center justify-between transition"
                  >
                    <div className="flex-1 flex items-center justify-center group-hover:scale-105 transition">
                      <IconPresenter />
                    </div>
                    <span className="text-[12px] font-semibold">أهلا بكم</span>
                  </button>

                  {canPage("settings") ? (
                    <Link
                      href="/settings?tab=business"
                      className="group w-[106px] h-[106px] bg-[#00A2E8] hover:bg-[#19B5F1] text-white p-2 flex flex-col items-center justify-between transition"
                    >
                      <div className="flex-1 flex items-center justify-center group-hover:scale-105 transition">
                        <IconClipboardPencil />
                      </div>
                      <span className="text-[12px] font-semibold">إعداد سهل</span>
                    </Link>
                  ) : (
                    <div className="w-[106px] h-[106px]" />
                  )}

                  {canPage("items") ? (
                    <Link
                      href="/items?new=1"
                      className="group w-[106px] h-[106px] bg-[#00A2E8] hover:bg-[#19B5F1] text-white p-2 flex flex-col items-center justify-between transition"
                    >
                      <div className="flex-1 flex items-center justify-center group-hover:scale-105 transition">
                        <IconTableGrid />
                      </div>
                      <span className="text-[12px] font-semibold">إدخال الأصناف</span>
                    </Link>
                  ) : (
                    <div className="w-[106px] h-[106px]" />
                  )}

                  {canPage("accounts") ? (
                    <Link
                      href="/accounts?new=1"
                      className="group w-[106px] h-[106px] bg-[#00A2E8] hover:bg-[#19B5F1] text-white p-2 flex flex-col items-center justify-between transition"
                    >
                      <div className="flex-1 flex items-center justify-center group-hover:scale-105 transition">
                        <IconPeopleLines />
                      </div>
                      <span className="text-[12px] font-semibold">إدخال الحسابات</span>
                    </Link>
                  ) : (
                    <div className="w-[106px] h-[106px]" />
                  )}
                </div>
              </div>

              {/* SLOT 5: EXACT EMPTY 1-TILE GAP */}
              <div className="col-span-1" />

              {/* BAND 2 LEFT (Slots 6-7): تقارير (ONLY 2 navy tiles matching Image 1!) */}
              <div className="col-span-2 space-y-1.5">
                <p className={`text-[12px] font-semibold ${mutedHeading}`}>تقارير</p>
                <div className="grid grid-cols-2 gap-[8px]">
                  {canPage("reports") ? (
                    <>
                      <Link
                        href="/reports?tab=daily"
                        className="group w-[106px] h-[106px] bg-[#003B66] hover:bg-[#054D82] text-white p-2 flex flex-col items-center justify-between transition"
                      >
                        <div className="flex-1 flex items-center justify-center group-hover:scale-105 transition">
                          <IconChecklistNavy />
                        </div>
                        <span className="text-[12px] font-semibold">الحركة اليومية</span>
                      </Link>
                      <Link
                        href="/reports?tab=sales_analysis"
                        className="group w-[106px] h-[106px] bg-[#003B66] hover:bg-[#054D82] text-white p-2 flex flex-col items-center justify-between transition"
                      >
                        <div className="flex-1 flex items-center justify-center group-hover:scale-105 transition">
                          <IconChartSearch />
                        </div>
                        <span className="text-[12px] font-semibold">تحليل المبيعات</span>
                      </Link>
                    </>
                  ) : null}
                </div>
              </div>

              {/* BAND 3 HEADING */}
              <div className="col-span-7 pt-2">
                <p className={`text-[12px] font-semibold ${mutedHeading}`}>حدد نوع المستند</p>
              </div>

              {/* BAND 3 ROW 1: بيع (2) | شراء (2) | صرف (1) | جرد مخزن (2) */}
              {canPage("pos") ? (
                <Link
                  href="/pos"
                  className="col-span-2 group h-[106px] w-[220px] bg-[#00B85C] hover:bg-[#05C967] text-white p-2 flex flex-col items-center justify-between transition"
                >
                  <div className="flex-1 flex items-center justify-center group-hover:scale-105 transition">
                    <IconSaleBag />
                  </div>
                  <span className="text-[12px] font-semibold">بيع</span>
                </Link>
              ) : (
                <div className="col-span-2 h-[106px]" />
              )}

              {canPage("purchases") ? (
                <Link
                  href="/purchases"
                  className="col-span-2 group h-[106px] w-[220px] bg-[#D94326] hover:bg-[#E34D30] text-white p-2 flex flex-col items-center justify-between transition"
                >
                  <div className="flex-1 flex items-center justify-center group-hover:scale-105 transition">
                    <IconPersonPushBox />
                  </div>
                  <span className="text-[12px] font-semibold">شراء</span>
                </Link>
              ) : (
                <div className="col-span-2 h-[106px]" />
              )}

              {canPage("treasury") ? (
                <Link
                  href="/treasury?new=expense"
                  className="col-span-1 group h-[106px] w-[106px] bg-[#FF7878] hover:bg-[#FF8A8A] text-white p-2 flex flex-col items-center justify-between transition"
                >
                  <div className="flex-1 flex items-center justify-center group-hover:scale-105 transition">
                    <IconExpenseCircle />
                  </div>
                  <span className="text-[12px] font-semibold">صرف</span>
                </Link>
              ) : (
                <div className="col-span-1 h-[106px]" />
              )}

              {canPage("stocktake") ? (
                <Link
                  href="/stocktake"
                  className="col-span-2 group h-[106px] w-[220px] bg-[#00838F] hover:bg-[#0594A1] text-white p-2 flex flex-col items-center justify-between transition"
                >
                  <div className="flex-1 flex items-center justify-center group-hover:scale-105 transition">
                    <IconStocktakeBoard />
                  </div>
                  <span className="text-[12px] font-semibold">جرد مخزن</span>
                </Link>
              ) : (
                <div className="col-span-2 h-[106px]" />
              )}

              {/* BAND 3 ROW 2: مرتجع بيع | عرض أسعار | مرتجع شراء | EMPTY GAP | قبض | تحويل لمخزن | تسوية مخزن */}
              {canPage("returns") ? (
                <Link
                  href="/returns?mode=sale_return"
                  className="col-span-1 group h-[106px] w-[106px] bg-[#00A86B] hover:bg-[#05BA78] text-white p-2 flex flex-col items-center justify-between transition"
                >
                  <div className="flex-1 flex items-center justify-center group-hover:scale-105 transition">
                    <IconPersonPushBox flipped />
                  </div>
                  <span className="text-[12px] font-semibold">مرتجع بيع</span>
                </Link>
              ) : (
                <div className="col-span-1 h-[106px]" />
              )}

              {canPage("quotes") && isFlag("quotes_and_reservations") ? (
                <Link
                  href="/quotes"
                  className="col-span-1 group h-[106px] w-[106px] bg-[#007D75] hover:bg-[#059188] text-white p-2 flex flex-col items-center justify-between transition"
                >
                  <div className="flex-1 flex items-center justify-center group-hover:scale-105 transition">
                    <IconCalculatorOps />
                  </div>
                  <span className="text-[12px] font-semibold">عرض أسعار</span>
                </Link>
              ) : (
                <div className="col-span-1 h-[106px]" />
              )}

              {canPage("returns") ? (
                <Link
                  href="/returns?mode=purchase_return"
                  className="col-span-1 group h-[106px] w-[106px] bg-[#8C2D52] hover:bg-[#A1365F] text-white p-2 flex flex-col items-center justify-between transition"
                >
                  <div className="flex-1 flex items-center justify-center group-hover:scale-105 transition">
                    <IconPersonPushBox />
                  </div>
                  <span className="text-[12px] font-semibold">مرتجع شراء</span>
                </Link>
              ) : (
                <div className="col-span-1 h-[106px]" />
              )}

              {/* SLOT 4: EXACT EMPTY GAP (NO extra orange تعديل الأسعار button!) */}
              <div className="col-span-1 h-[106px] w-[106px]" />

              {canPage("treasury") ? (
                <Link
                  href="/treasury?new=receipt"
                  className="col-span-1 group h-[106px] w-[106px] bg-[#2ECC5E] hover:bg-[#38DA69] text-white p-2 flex flex-col items-center justify-between transition"
                >
                  <div className="flex-1 flex items-center justify-center group-hover:scale-105 transition">
                    <IconReceiptHand />
                  </div>
                  <span className="text-[12px] font-semibold">قبض</span>
                </Link>
              ) : (
                <div className="col-span-1 h-[106px]" />
              )}

              {canPage("stocktake") ? (
                <Link
                  href="/stocktake?tab=transfer"
                  className="col-span-1 group h-[106px] w-[106px] bg-[#009688] hover:bg-[#05AB9B] text-white p-2 flex flex-col items-center justify-between transition"
                >
                  <div className="flex-1 flex items-center justify-center group-hover:scale-105 transition">
                    <IconTruck />
                  </div>
                  <span className="text-[12px] font-semibold">تحويل لمخزن</span>
                </Link>
              ) : (
                <div className="col-span-1 h-[106px]" />
              )}

              {canPage("stocktake") ? (
                <Link
                  href="/stocktake?tab=adjust"
                  className="col-span-1 group h-[106px] w-[106px] bg-[#009E8E] hover:bg-[#05B3A1] text-white p-2 flex flex-col items-center justify-between transition"
                >
                  <div className="flex-1 flex items-center justify-center group-hover:scale-105 transition">
                    <IconAdjustExclamations />
                  </div>
                  <span className="text-[12px] font-semibold">تسوية مخزن</span>
                </Link>
              ) : (
                <div className="col-span-1 h-[106px]" />
              )}
            </div>
          </div>
        </div>

        {/* BAND 4 & BAND 5: Bottom Action Strip + Yellow Status Strip matching Image 1 */}
        <div className="w-full">
          {/* Band 4 */}
          <div className="px-3 pb-1.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => openGlobalModal("subscription")}
                className="bg-[#1E4F9A] hover:bg-[#275EB3] text-white h-[32px] w-[124px] px-3 text-[12px] font-semibold flex items-center justify-center gap-2 transition"
              >
                <KeyRound className="w-4 h-4" />
                <span>اشتراكي</span>
              </button>
              <button
                type="button"
                onClick={() => openGlobalModal("support")}
                className="bg-[#1E4F9A] hover:bg-[#275EB3] text-white h-[32px] w-[124px] px-3 text-[12px] font-semibold flex items-center justify-center gap-2 transition"
              >
                <Headphones className="w-4 h-4" />
                <span>خدمة العملاء</span>
              </button>
              <button
                type="button"
                onClick={() => openGlobalModal("distributors")}
                className="bg-[#1E4F9A] hover:bg-[#275EB3] text-white h-[32px] w-[124px] px-3 text-[12px] font-semibold flex items-center justify-center gap-2 transition"
              >
                <Handshake className="w-4 h-4" />
                <span>الموزعين</span>
              </button>

              <button
                type="button"
                onClick={() => openGlobalModal("support")}
                title="Facebook"
                className="w-[30px] h-[30px] bg-[#3B5998] hover:brightness-110 text-white font-black text-base flex items-center justify-center"
              >
                f
              </button>
              <button
                type="button"
                onClick={() => openGlobalModal("tour")}
                title="YouTube"
                className="w-[30px] h-[30px] bg-[#CC181E] hover:brightness-110 text-white font-bold text-[8px] leading-tight flex flex-col items-center justify-center"
              >
                <span>You</span>
                <span>Tube</span>
              </button>
              <button
                type="button"
                onClick={() => openGlobalModal("about")}
                title="الموقع الإلكتروني"
                className="w-[30px] h-[30px] bg-[#DC4E41] hover:brightness-110 text-white font-bold text-[9px] flex items-center justify-center"
              >
                www
              </button>
            </div>

            <div className="flex items-center gap-2">
              <span className={`text-[11px] font-semibold ${mutedHeading}`}>17.03</span>
              <div className="flex items-center gap-1" title="تغيير مظهر الخلفية">
                {(
                  [
                    { id: "woven", color: "#1C1C1C", label: "داكن منسوج" },
                    { id: "light", color: "#E5E7EB", label: "فاتح" },
                    { id: "cyan", color: "#56B4E9", label: "أزرق سماوي" },
                    { id: "purple", color: "#CE6DC1", label: "بنفسجي" },
                  ] as const
                ).map((sw) => (
                  <button
                    key={sw.id}
                    type="button"
                    title={sw.label}
                    onClick={() => void updateSahlConfig({ homeTheme: sw.id })}
                    style={{ backgroundColor: sw.color }}
                    className={`w-[18px] h-[18px] border transition ${
                      theme === sw.id ? "border-[#F7D138] ring-1 ring-[#F7D138]" : "border-white/40 hover:scale-105"
                    }`}
                  />
                ))}
              </div>
              <button
                type="button"
                onClick={() => openGlobalModal("other_tools")}
                title="وظائف أخرى"
                className={`p-0.5 hover:opacity-100 opacity-85 ${theme === "light" ? "text-slate-700" : "text-white"}`}
              >
                <LayoutGrid className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Band 5: Signature Yellow Bottom Status Strip matching Image 1 */}
          <div className="w-full h-[28px] bg-[#F7D138] border-t border-[#D8B41D] px-3 flex items-center justify-between text-[11px] font-bold text-slate-900">
            <div className="truncate">
              {appSettings?.businessName || "like sahl"} — سهل لإدارة الأعمال السحابي{" "}
              {isOffline
                ? "(وضع الأوفلاين نشط — الحفظ محلياً)"
                : offlineQueue.length > 0
                  ? `(عمليات بانتظار المزامنة: ${offlineQueue.length})`
                  : "— متصل لحظياً بالسحابة"}
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => openGlobalModal("subscription")}
                className="bg-[#EAECEF] hover:bg-white border border-slate-400/60 px-6 h-[20px] text-[10px] font-semibold flex items-center"
              >
                اشتراكي
              </button>
              <div className="flex items-center gap-1.5">
                <span className="text-[10px] font-bold">نسبة الاستخدام</span>
                <span className="w-6 h-6 rounded-full bg-white border border-slate-400 flex items-center justify-center text-[9px] font-black">
                  {usagePct}%
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
