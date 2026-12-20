"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AppShell } from "@/components/AppShell";
import { useErp } from "@/context/ErpContext";
import {
  ShoppingCart,
  Package,
  Users,
  Wallet,
  ClipboardCheck,
  TrendingUp,
  ScanBarcode,
  AlertCircle,
  RefreshCw,
  FileSpreadsheet,
  RotateCcw,
  Tag,
  FileText,
  Settings,
  AlertTriangle,
  ArrowRightLeft,
  SlidersHorizontal,
  ArrowDownToLine,
  ArrowUpFromLine,
  Sliders,
  Presentation,
  FilePlus2,
  UserPlus,
  BarChart3,
  Eye,
  X,
} from "lucide-react";

type HomeTheme = "woven" | "purple" | "navy" | "light";
const HOME_THEME_KEY = "sahl_home_theme_v1";

export default function DashboardPage() {
  const {
    bootstrap,
    canPage,
    canTab,
    canAction,
    isFlag,
    fmtCurrency,
    fmtQty,
    fmtNum,
    effectiveUser,
    refreshSessionAndData,
  } = useErp();

  const [theme, setTheme] = useState<HomeTheme>(() => {
    if (typeof window !== "undefined") {
      return (localStorage.getItem(HOME_THEME_KEY) as HomeTheme) || "woven";
    }
    return "woven";
  });
  const [showLiveKpis, setShowLiveKpis] = useState(false);
  const [welcomeOpen, setWelcomeOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    if (typeof window !== "undefined") {
      localStorage.setItem(HOME_THEME_KEY, theme);
    }
  }, [theme]);

  const stats = useMemo(() => {
    const items = bootstrap?.items || [];
    const accounts = bootstrap?.accounts || [];
    const totalItems = items.length;
    const totalUnits = items.reduce((s, i) => s + Number(i.quantity || 0), 0);
    const outOfStock = items.filter((i) => Number(i.quantity || 0) <= 0).length;
    const lowStock = items.filter((i) => Number(i.quantity || 0) > 0 && Number(i.quantity || 0) <= 3).length;
    const totalStockSellVal = items.reduce((s, i) => s + Number(i.quantity || 0) * Number(i.defaultSellPrice || 0), 0);
    const totalStockBuyVal = items.reduce((s, i) => s + Number(i.quantity || 0) * Number(i.weightedAvgCost || 0), 0);
    const customerDebt = accounts.filter((a) => Number(a.currentBalance) > 0).reduce((s, a) => s + Number(a.currentBalance), 0);
    const supplierCredit = accounts
      .filter((a) => Number(a.currentBalance) < 0)
      .reduce((s, a) => s + Math.abs(Number(a.currentBalance)), 0);

    return { totalItems, totalUnits, outOfStock, lowStock, totalStockSellVal, totalStockBuyVal, customerDebt, supplierCredit };
  }, [bootstrap]);

  const canvasClass =
    theme === "purple"
      ? "sahl-metro-purple text-white"
      : theme === "navy"
        ? "sahl-metro-navy text-white"
        : theme === "light"
          ? "sahl-metro-light text-slate-900"
          : "sahl-metro-woven text-white";

  const mutedHeading = theme === "light" ? "text-slate-600" : "text-slate-300";

  // Row 1: Top 5 Master Module Squares (#31BB68 matching DevExpress $0068BB31)
  const topModules = [
    { key: "items", label: "البضاعة", href: "/items", icon: <Package className="w-11 h-11 stroke-[1.7]" /> },
    { key: "accounts", label: "الحسابات", href: "/accounts", icon: <Users className="w-11 h-11 stroke-[1.7]" /> },
    { key: "treasury", label: "الخزينة", href: "/treasury", icon: <Wallet className="w-11 h-11 stroke-[1.7]" /> },
    { key: "invoices", label: "الفواتير", href: "/invoices", icon: <FileText className="w-11 h-11 stroke-[1.7]" /> },
    { key: "reports", label: "تقارير", href: "/reports", icon: <BarChart3 className="w-11 h-11 stroke-[1.7]" /> },
  ].filter((t) => canPage(t.key));

  // Document Metro Grid Row 1 & Row 2 with exact Sahl BGR->RGB hex colors
  const docRow1 = [
    { key: "pos", label: "بيع", href: "/pos", wide: true, bg: "#00C167", icon: <ShoppingCart className="w-11 h-11 stroke-[1.8]" /> },
    { key: "purchases", label: "شراء", href: "/purchases", wide: true, bg: "#D8432E", icon: <Package className="w-11 h-11 stroke-[1.8]" /> },
    { key: "treasury", label: "صرف", href: "/treasury?new=expense", wide: false, bg: "#FF6F6F", icon: <ArrowUpFromLine className="w-10 h-10 stroke-[1.9]" /> },
    { key: "stocktake", label: "جرد مخزن", href: "/stocktake", wide: true, bg: "#028090", icon: <ClipboardCheck className="w-11 h-11 stroke-[1.8]" /> },
  ].filter((d) => canPage(d.key));

  const docRow2 = [
    { key: "returns", label: "مرتجع بيع", href: "/returns?mode=sale_return", bg: "#00A86D", icon: <RotateCcw className="w-10 h-10 stroke-[1.8]" /> },
    { key: "quotes", label: "عرض أسعار", href: "/quotes", flag: "quotes_and_reservations", bg: "#008E7B", icon: <FileSpreadsheet className="w-10 h-10 stroke-[1.8]" /> },
    { key: "returns", label: "مرتجع شراء", href: "/returns?mode=purchase_return", bg: "#983352", icon: <RotateCcw className="w-10 h-10 stroke-[1.8]" /> },
    { key: "pricing", label: "تعديل الأسعار", href: "/pricing", flag: "batch_price_editor", bg: "#D97706", icon: <Tag className="w-10 h-10 stroke-[1.8]" /> },
    { key: "treasury", label: "قبض", href: "/treasury?new=receipt", bg: "#30D276", icon: <ArrowDownToLine className="w-10 h-10 stroke-[1.9]" /> },
    { key: "stocktake", label: "تحويل لمخزن", href: "/stocktake?tab=transfer", bg: "#00A896", icon: <ArrowRightLeft className="w-10 h-10 stroke-[1.8]" /> },
    { key: "stocktake", label: "تسوية مخزن", href: "/stocktake?tab=adjust", bg: "#02C39A", icon: <SlidersHorizontal className="w-10 h-10 stroke-[1.8]" /> },
  ].filter((d) => canPage(d.key) && (!d.flag || isFlag(d.flag)));

  // Joe Store & Smart Store Operations Tiles (matching Metro style)
  const storeExtras = [
    { key: "sales_scan", label: "بائعين Scan والشيفت", href: "/sales-scan", bg: "#C2410C", icon: <ScanBarcode className="w-8 h-8" /> },
    { key: "missing_items", label: "سجل النواقص", href: "/missing-items", flag: "missing_items_wishlist", bg: "#BE185D", icon: <AlertCircle className="w-8 h-8" /> },
    { key: "sync", label: "مزامنة Joe Store", href: "/sync", bg: "#4D7C0F", icon: <RefreshCw className="w-8 h-8" /> },
    { key: "settings", label: "الصلاحيات والـ 38 ميزة", href: "/settings", bg: "#374151", icon: <Settings className="w-8 h-8" /> },
  ].filter((e) => canPage(e.key) && (!e.flag || isFlag(e.flag)));

  return (
    <AppShell pageKey="dashboard" title="ابدأ مع سهل" flushSurface>
      <div className={`flex-1 flex flex-col justify-between p-4 md:p-6 min-h-[calc(100vh-115px)] transition-colors ${canvasClass}`}>
        <div className="max-w-[1380px] w-full mx-auto space-y-5">
          {/* ROW 1: Sahl Emerald Logo Banner + Top 5 Module Squares (#31BB68) */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
            {/* 2-Column Wide Emerald Logo Block matching top-right real Sahl */}
            <div className="col-span-2 bg-[#1AB353] text-white h-[126px] px-4 py-3 flex items-center justify-between shadow-sm border border-[#149A46]">
              <div className="flex flex-col justify-between h-full">
                <div>
                  <h1 className="text-xl md:text-2xl font-black tracking-tight">سهل لإدارة الأعمال</h1>
                  <p className="text-[11px] font-bold text-white/90 mt-0.5 leading-snug">
                    أسهل برنامج لإدارة المحلات والمخازن · متزامن مع Joe Store
                  </p>
                </div>
                <div className="flex items-center gap-2 text-[11px] font-extrabold">
                  <span className="px-2 py-0.5 bg-black/20 rounded-[2px]">
                    المستخدم: {effectiveUser?.displayName}
                  </span>
                  <span className="px-2 py-0.5 bg-black/20 rounded-[2px]">
                    {fmtNum(stats.totalItems)} صنف
                  </span>
                </div>
              </div>
              <div className="shrink-0 flex flex-col items-center justify-center opacity-95">
                <svg viewBox="0 0 64 64" className="w-16 h-16 text-white" fill="none" stroke="currentColor" strokeWidth="2.8">
                  <path d="M8 10h10l6 32h28" strokeLinecap="round" strokeLinejoin="round" />
                  <circle cx="27" cy="50" r="4" fill="currentColor" />
                  <rect x="30" y="10" width="12" height="12" rx="1.5" />
                  <rect x="44" y="10" width="12" height="12" rx="1.5" />
                  <rect x="30" y="24" width="12" height="12" rx="1.5" />
                  <rect x="44" y="24" width="12" height="12" rx="1.5" />
                </svg>
                <span className="text-lg font-black -mt-1">سهل</span>
              </div>
            </div>

            {topModules.map((mod) => (
              <Link
                key={mod.key}
                href={mod.href}
                className="group bg-[#31BB68] hover:bg-[#38C972] active:scale-[0.98] text-white h-[126px] p-3 flex flex-col items-center justify-between transition shadow-sm border border-white/10"
              >
                <div className="flex-1 flex items-center justify-center group-hover:scale-105 transition">
                  {mod.icon}
                </div>
                <span className="text-xs font-extrabold tracking-wide">{mod.label}</span>
              </Link>
            ))}
          </div>

          {/* ROW 2: Quick Tour Cyan (#00A8E8) on Right & Mini Reports Navy (#003459) on Left */}
          <div className="grid grid-cols-1 lg:grid-cols-7 gap-3 items-start">
            {/* Right Group (Cols 1-4): ابدأ بمشاهدة الجولة السريعة */}
            <div className="lg:col-span-4 space-y-1.5">
              <p className={`text-xs font-extrabold ${mutedHeading}`}>ابدأ بمشاهدة الجولة السريعة</p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <button
                  type="button"
                  onClick={() => setWelcomeOpen(true)}
                  className="group bg-[#00A8E8] hover:bg-[#19B5F1] active:scale-[0.98] text-white h-[118px] p-2.5 flex flex-col items-center justify-between transition shadow-sm"
                >
                  <div className="flex-1 flex items-center justify-center group-hover:scale-105 transition">
                    <Presentation className="w-10 h-10 stroke-[1.8]" />
                  </div>
                  <span className="text-xs font-extrabold">أهلا بكم</span>
                </button>

                {canPage("settings") && (
                  <Link
                    href="/settings"
                    className="group bg-[#00A8E8] hover:bg-[#19B5F1] active:scale-[0.98] text-white h-[118px] p-2.5 flex flex-col items-center justify-between transition shadow-sm"
                  >
                    <div className="flex-1 flex items-center justify-center group-hover:scale-105 transition">
                      <Sliders className="w-10 h-10 stroke-[1.8]" />
                    </div>
                    <span className="text-xs font-extrabold">إعداد سهل</span>
                  </Link>
                )}

                {canPage("items") && (
                  <Link
                    href="/items?new=1"
                    className="group bg-[#00A8E8] hover:bg-[#19B5F1] active:scale-[0.98] text-white h-[118px] p-2.5 flex flex-col items-center justify-between transition shadow-sm"
                  >
                    <div className="flex-1 flex items-center justify-center group-hover:scale-105 transition">
                      <FilePlus2 className="w-10 h-10 stroke-[1.8]" />
                    </div>
                    <span className="text-xs font-extrabold">إدخال الأصناف</span>
                  </Link>
                )}

                {canPage("accounts") && (
                  <Link
                    href="/accounts?new=1"
                    className="group bg-[#00A8E8] hover:bg-[#19B5F1] active:scale-[0.98] text-white h-[118px] p-2.5 flex flex-col items-center justify-between transition shadow-sm"
                  >
                    <div className="flex-1 flex items-center justify-center group-hover:scale-105 transition">
                      <UserPlus className="w-10 h-10 stroke-[1.8]" />
                    </div>
                    <span className="text-xs font-extrabold">إدخال الحسابات</span>
                  </Link>
                )}
              </div>
            </div>

            {/* Left Group (Cols 5-7): تقارير */}
            <div className="lg:col-span-3 space-y-1.5">
              <p className={`text-xs font-extrabold ${mutedHeading}`}>تقارير</p>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {canPage("reports") && (
                  <>
                    <Link
                      href="/reports?tab=daily"
                      className="group bg-[#003459] hover:bg-[#004575] active:scale-[0.98] text-white h-[118px] p-2.5 flex flex-col items-center justify-between transition shadow-sm"
                    >
                      <div className="flex-1 flex items-center justify-center group-hover:scale-105 transition">
                        <FileText className="w-10 h-10 stroke-[1.8]" />
                      </div>
                      <span className="text-xs font-extrabold">الحركة اليومية</span>
                    </Link>
                    <Link
                      href="/reports?tab=sales"
                      className="group bg-[#003459] hover:bg-[#004575] active:scale-[0.98] text-white h-[118px] p-2.5 flex flex-col items-center justify-between transition shadow-sm"
                    >
                      <div className="flex-1 flex items-center justify-center group-hover:scale-105 transition">
                        <TrendingUp className="w-10 h-10 stroke-[1.8]" />
                      </div>
                      <span className="text-xs font-extrabold">تحليل المبيعات</span>
                    </Link>
                  </>
                )}
                {canPage("sales_scan") && (
                  <Link
                    href="/sales-scan"
                    className="group bg-[#003459] hover:bg-[#004575] active:scale-[0.98] text-white h-[118px] p-2.5 flex flex-col items-center justify-between transition shadow-sm"
                  >
                    <div className="flex-1 flex items-center justify-center group-hover:scale-105 transition">
                      <ScanBarcode className="w-10 h-10 stroke-[1.8]" />
                    </div>
                    <span className="text-xs font-extrabold">مبيعات Scan</span>
                  </Link>
                )}
              </div>
            </div>
          </div>

          {/* ROW 3 & 4: Document Type Metro Grid ("حدد نوع المستند") */}
          <div className="space-y-1.5">
            <p className={`text-xs font-extrabold ${mutedHeading}`}>حدد نوع المستند</p>
            <div className="space-y-2.5">
              {/* Row 3 Top Docs: بيع (2 cols), شراء (2 cols), صرف (1 col), جرد مخزن (2 cols) */}
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
                {docRow1.map((tile) => (
                  <Link
                    key={tile.href}
                    href={tile.href}
                    style={{ backgroundColor: tile.bg }}
                    className={`${
                      tile.wide ? "col-span-2" : "col-span-1"
                    } group hover:brightness-110 active:scale-[0.98] text-white h-[126px] p-3 flex flex-col items-center justify-between transition shadow-sm border border-white/10`}
                  >
                    <div className="flex-1 flex items-center justify-center group-hover:scale-105 transition">
                      {tile.icon}
                    </div>
                    <span className="text-xs font-extrabold">{tile.label}</span>
                  </Link>
                ))}
              </div>

              {/* Row 4 Secondary Docs: مرتجع بيع, عرض أسعار, مرتجع شراء, تعديل الأسعار, قبض, تحويل لمخزن, تسوية مخزن */}
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
                {docRow2.map((tile) => (
                  <Link
                    key={tile.href}
                    href={tile.href}
                    style={{ backgroundColor: tile.bg }}
                    className="group hover:brightness-110 active:scale-[0.98] text-white h-[116px] p-2.5 flex flex-col items-center justify-between transition shadow-sm border border-white/10"
                  >
                    <div className="flex-1 flex items-center justify-center group-hover:scale-105 transition">
                      {tile.icon}
                    </div>
                    <span className="text-xs font-extrabold text-center">{tile.label}</span>
                  </Link>
                ))}
              </div>
            </div>
          </div>

          {/* Optional Live KPI & Joe Store Alert Strip (Toggleable cleanly from bottom bar) */}
          {showLiveKpis && canTab("dashboard", "kpis") && (
            <div className="bg-black/40 border border-white/15 rounded-[3px] p-3 space-y-2.5 backdrop-blur-xs">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 text-slate-950">
                <div className="bg-[#1AB353] text-white rounded-[3px] p-3">
                  <p className="text-[11px] font-bold opacity-90">إجمالي الأصناف / الوحدات</p>
                  <p className="text-lg font-black">{fmtNum(stats.totalItems)} صنف</p>
                  <p className="text-[11px] opacity-90">{fmtQty(stats.totalUnits)} وحدة متاحة</p>
                </div>
                <div className="bg-[#F5D23B] text-slate-950 rounded-[3px] p-3">
                  <p className="text-[11px] font-extrabold">نواقص وتنبيهات المخزون</p>
                  <p className="text-lg font-black">{fmtNum(stats.outOfStock)} نفد</p>
                  <p className="text-[11px] font-bold">{fmtNum(stats.lowStock)} صنف حرج (1-3)</p>
                </div>
                {canAction("items.view_cost") ? (
                  <div className="bg-white rounded-[3px] p-3">
                    <p className="text-[11px] text-slate-500 font-bold">قيمة المخزون (تكلفة / بيع)</p>
                    <p className="text-base font-black text-[#169F47]">{fmtCurrency(stats.totalStockBuyVal)}</p>
                    <p className="text-[11px] text-slate-600">للبيع: {fmtCurrency(stats.totalStockSellVal)}</p>
                  </div>
                ) : (
                  <div className="bg-white rounded-[3px] p-3">
                    <p className="text-[11px] text-slate-500 font-bold">الخزائن والمخازن</p>
                    <p className="text-base font-black text-[#0369A1]">{fmtNum(bootstrap?.treasuries.length || 0)} خزينة</p>
                    <p className="text-[11px] text-slate-600">{fmtNum(bootstrap?.warehouses.length || 0)} مخزن</p>
                  </div>
                )}
                <div className="bg-white rounded-[3px] p-3">
                  <p className="text-[11px] text-slate-500 font-bold">ذمم العملاء / الموردين</p>
                  <p className="text-sm font-black text-[#0369A1]">لنا: {fmtCurrency(stats.customerDebt)}</p>
                  <p className="text-xs font-extrabold text-rose-700">علينا: {fmtCurrency(stats.supplierCredit)}</p>
                </div>
              </div>
              {stats.outOfStock > 0 && (
                <div className="bg-[#FFF8DF] border border-[#E5C547] rounded-[3px] px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-amber-950 text-xs">
                  <span className="font-extrabold flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 text-amber-600" />
                    يوجد {fmtNum(stats.outOfStock)} صنف رصيده صفر (يتوقف تلقائياً على Joe Store عند المزامنة)
                  </span>
                  <Link href="/items" className="sahl-btn-yellow px-2.5 py-1 text-[11px]">عرض البضاعة</Link>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Bottom Sahl Action Links (#2F5AC6) + 4 Theme Swatches + Live KPI Toggle */}
        <div className="max-w-[1380px] w-full mx-auto pt-4 flex flex-wrap items-center justify-between gap-3">
          {/* Right: Navy #2F5AC6 Action Pills + Joe Store Extras */}
          <div className="flex flex-wrap items-center gap-2">
            {storeExtras.map((ex) => (
              <Link
                key={ex.key}
                href={ex.href}
                className="bg-[#2F5AC6] hover:bg-[#3A68D8] text-white px-3.5 py-2 text-xs font-extrabold flex items-center gap-2 transition shadow-sm"
              >
                <span className="w-4 h-4 flex items-center justify-center [&>svg]:w-4 [&>svg]:h-4">{ex.icon}</span>
                <span>{ex.label}</span>
              </Link>
            ))}
            <button
              type="button"
              onClick={async () => {
                setRefreshing(true);
                await refreshSessionAndData(true);
                setRefreshing(false);
              }}
              className="bg-[#2F5AC6] hover:bg-[#3A68D8] text-white px-3 py-2 text-xs font-extrabold flex items-center gap-1.5 transition"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`} />
              <span>تحديث البيانات</span>
            </button>
          </div>

          {/* Left: Sahl 4 Theme Color Swatches + Version + KPI Toggle */}
          <div className="flex items-center gap-2.5">
            {canTab("dashboard", "kpis") && (
              <button
                type="button"
                onClick={() => setShowLiveKpis((v) => !v)}
                className="bg-[#F5D23B] hover:bg-[#E7BE1E] text-slate-950 px-3 py-1.5 text-[11px] font-extrabold rounded-[2px] flex items-center gap-1.5 shadow-sm"
              >
                <Eye className="w-3.5 h-3.5" />
                <span>{showLiveKpis ? "إخفاء المؤشرات" : `المؤشرات الحية (${fmtNum(stats.outOfStock)} نواقص)`}</span>
              </button>
            )}

            <div className="flex items-center gap-1.5" title="تغيير لون خلفية الرئيسية">
              <span className={`text-[11px] font-bold ${mutedHeading}`}>17.03</span>
              {(
                [
                  { id: "woven", color: "#1C1C1C", label: "داكن منسوج" },
                  { id: "purple", color: "#6D28D9", label: "بنفسجي" },
                  { id: "navy", color: "#0284C7", label: "أزرق بحري" },
                  { id: "light", color: "#F1F5F9", label: "فاتح" },
                ] as const
              ).map((sw) => (
                <button
                  key={sw.id}
                  type="button"
                  title={sw.label}
                  onClick={() => setTheme(sw.id)}
                  style={{ backgroundColor: sw.color }}
                  className={`w-5 h-5 border transition ${
                    theme === sw.id ? "border-[#F5D23B] ring-2 ring-[#F5D23B]/60 scale-110" : "border-white/40 hover:scale-105"
                  }`}
                />
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Interactive Quick Tour Modal ("أهلا بكم") */}
      {welcomeOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-[4px] border-2 border-[#00A8E8] max-w-lg w-full p-5 space-y-3 text-xs shadow-2xl">
            <div className="flex items-center justify-between border-b pb-2">
              <h3 className="text-base font-black text-[#00A8E8]">أهلاً بكم في نظام سهل السحابي + Joe Store</h3>
              <button type="button" onClick={() => setWelcomeOpen(false)}>
                <X className="w-4 h-4 text-slate-500" />
              </button>
            </div>
            <ol className="space-y-2 list-decimal pr-4 text-slate-700 font-bold leading-relaxed">
              <li>ابدأ بمراجعة الخزائن والمخازن وأسعار الصلاحيات من <Link href="/settings" className="text-[#1AB353] underline">إعداد سهل</Link>.</li>
              <li>أضف أصناف جديدة أو عدّل الأسعار من <Link href="/items" className="text-[#1AB353] underline">البضاعة</Link> أو <Link href="/pricing" className="text-[#1AB353] underline">تعديل الأسعار</Link>.</li>
              <li>افتح شاشة <Link href="/pos" className="text-[#1AB353] underline">بيع | جديد (F12)</Link> للعمل بالباركود أو العمل أوفلاين بدون انقطاع.</li>
              <li>تتم مزامنة كل بيع أو شراء أو جرد تلقائياً مع متجر <Link href="/sync" className="text-[#1AB353] underline">Joe Store</Link>.</li>
            </ol>
            <div className="flex justify-end pt-2">
              <button type="button" onClick={() => setWelcomeOpen(false)} className="sahl-btn-yellow px-5 py-1.5 text-xs">
                حسناً
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
