"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { AppShell } from "@/components/AppShell";
import { useErp } from "@/context/ErpContext";
import { SahlPageHeader } from "@/components/SahlPageHeader";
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
  ArrowUpLeft,
  EyeOff,
} from "lucide-react";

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
  const [hiddenWidgets, setHiddenWidgets] = useState<string[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const stats = useMemo(() => {
    const items = bootstrap?.items || [];
    const accounts = bootstrap?.accounts || [];
    const totalItems = items.length;
    const totalUnits = items.reduce((s, i) => s + Number(i.quantity || 0), 0);
    const outOfStock = items.filter((i) => Number(i.quantity || 0) <= 0).length;
    const lowStock = items.filter((i) => Number(i.quantity || 0) > 0 && Number(i.quantity || 0) <= 3).length;
    const totalStockSellVal = items.reduce((s, i) => s + Number(i.quantity || 0) * Number(i.defaultSellPrice || 0), 0);
    const totalStockBuyVal = items.reduce((s, i) => s + Number(i.quantity || 0) * Number(i.weightedAvgCost || 0), 0);
    const customerDebt = accounts
      .filter((a) => Number(a.currentBalance) > 0)
      .reduce((s, a) => s + Number(a.currentBalance), 0);
    const supplierCredit = accounts
      .filter((a) => Number(a.currentBalance) < 0)
      .reduce((s, a) => s + Math.abs(Number(a.currentBalance)), 0);

    return { totalItems, totalUnits, outOfStock, lowStock, totalStockSellVal, totalStockBuyVal, customerDebt, supplierCredit };
  }, [bootstrap]);

  const ribbonCards = [
    { key: "pos", label: "بيع | جديد (الكاشير)", sub: "فاتورة بيع سريعة F12", href: "/pos", icon: <ShoppingCart className="w-5 h-5" />, color: "bg-[#19B250]" },
    { key: "items", label: "البضاعة والأصناف", sub: "كارت الصنف والباركود", href: "/items", icon: <Package className="w-5 h-5" />, color: "bg-[#26A9E0]" },
    { key: "accounts", label: "الحسابات", sub: "عملاء وموردون وكشوف", href: "/accounts", icon: <Users className="w-5 h-5" />, color: "bg-[#0F766E]" },
    { key: "treasury", label: "حركة الخزينة", sub: "قبض وصرف وتحويلات", href: "/treasury", icon: <Wallet className="w-5 h-5" />, color: "bg-[#0369A1]" },
    { key: "invoices", label: "مركز الفواتير", sub: "عرض الفواتير والأصناف", href: "/invoices", icon: <FileText className="w-5 h-5" />, color: "bg-slate-700" },
    { key: "reports", label: "تقارير", sub: "يومية ومبيعات و COGS", href: "/reports", icon: <TrendingUp className="w-5 h-5" />, color: "bg-[#D97706]" },
    { key: "purchases", label: "فاتورة شراء", sub: "توريد ومتوسط التكلفة", href: "/purchases", icon: <Package className="w-5 h-5" />, color: "bg-[#15803D]" },
    { key: "returns", label: "مرتجع بيع / شراء", sub: "حر أو من فاتورة", href: "/returns", icon: <RotateCcw className="w-5 h-5" />, color: "bg-rose-600" },
    { key: "quotes", label: "عروض الأسعار", sub: "وحجز البضاعة", href: "/quotes", icon: <FileSpreadsheet className="w-5 h-5" />, color: "bg-indigo-600", flag: "quotes_and_reservations" },
    { key: "pricing", label: "تعديل أسعار البيع", sub: "تسعير جماعي بنسبة/قيمة", href: "/pricing", icon: <Tag className="w-5 h-5" />, color: "bg-[#CA8A04]", flag: "batch_price_editor" },
    { key: "stocktake", label: "جرد المخزن والتسويات", sub: "جرد بالباركود والإهلاك", href: "/stocktake", icon: <ClipboardCheck className="w-5 h-5" />, color: "bg-teal-600" },
    { key: "sales_scan", label: "البائعين بالـ Scan", sub: "الكوميشن والورديات", href: "/sales-scan", icon: <ScanBarcode className="w-5 h-5" />, color: "bg-orange-600" },
    { key: "missing_items", label: "سجل النواقص", sub: "طلبات العملاء المفقودة", href: "/missing-items", icon: <AlertCircle className="w-5 h-5" />, color: "bg-pink-600", flag: "missing_items_wishlist" },
    { key: "sync", label: "مزامنة Joe Store", sub: "ربط المتجر و Backup", href: "/sync", icon: <RefreshCw className="w-5 h-5" />, color: "bg-lime-700" },
    { key: "settings", label: "الإعدادات والصلاحيات", sub: "38 ميزة + Micro-RBAC", href: "/settings", icon: <Settings className="w-5 h-5" />, color: "bg-zinc-800" },
  ].filter((c) => canPage(c.key) && (!c.flag || isFlag(c.flag)));

  function toggleWidget(k: string) {
    setHiddenWidgets((p) => (p.includes(k) ? p.filter((x) => x !== k) : [...p, k]));
  }

  return (
    <AppShell pageKey="dashboard" title="ابدأ مع سهل">
      <div className="space-y-3">
        <SahlPageHeader
          title="ابدأ مع سهل"
          showClose={false}
          refreshing={refreshing}
          onRefresh={async () => {
            setRefreshing(true);
            await refreshSessionAndData(true);
            setRefreshing(false);
          }}
          leftActions={
            <>
              {hiddenWidgets.length > 0 && (
                <button
                  onClick={() => setHiddenWidgets([])}
                  className="sahl-btn-yellow px-3 py-1.5 text-xs"
                >
                  إظهار الأقسام المخفية ({hiddenWidgets.length})
                </button>
              )}
              {canPage("pos") && (
                <Link href="/pos" className="sahl-btn-green px-4 py-1.5 text-xs flex items-center gap-1.5">
                  <ShoppingCart className="w-3.5 h-3.5" />
                  <span>فتح فاتورة بيع جديدة</span>
                </Link>
              )}
            </>
          }
        />

        {/* Welcome Strip */}
        <div className="sahl-panel px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs bg-white">
          <div>
            <span className="font-extrabold text-slate-900">أهلاً بك، {effectiveUser?.displayName}</span>
            <span className="mx-2 text-slate-300">|</span>
            <span className="text-slate-600">
              الكتالوج محمّل محلياً في المتصفح (<strong>{fmtNum(stats.totalItems)}</strong> صنف) لبحث فوري 0ms وعمل أوفلاين متواصل.
            </span>
          </div>
          <span className="px-2 py-0.5 rounded-[2px] bg-[#E8FAEE] border border-[#9CD8B0] text-[#148A3E] font-extrabold">
            متصل بنظام Joe Store
          </span>
        </div>

        {/* Sahl Emerald & Gold KPI Strip */}
        {canTab("dashboard", "kpis") && !hiddenWidgets.includes("kpis") && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-extrabold text-slate-600">المؤشرات الفورية للنشاط</span>
              <button onClick={() => toggleWidget("kpis")} className="text-[11px] text-slate-400 hover:text-slate-700 flex items-center gap-1">
                <EyeOff className="w-3 h-3" /> إخفاء
              </button>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
              {/* Signature Emerald Box */}
              <div className="bg-[#19B250] text-white border border-[#149342] rounded-[3px] p-3">
                <p className="text-[11px] font-bold text-white/90">إجمالي الأصناف / الوحدات</p>
                <p className="text-xl font-black mt-0.5">{fmtNum(stats.totalItems)} صنف</p>
                <p className="text-[11px] font-bold text-white/90 mt-0.5">{fmtQty(stats.totalUnits)} وحدة متاحة</p>
              </div>

              {/* Signature Gold Box */}
              <div className="bg-[#F3C832] text-slate-950 border border-[#DBB01E] rounded-[3px] p-3">
                <p className="text-[11px] font-extrabold text-slate-800">نواقص وتنبيهات المخزون</p>
                <p className="text-xl font-black mt-0.5">{fmtNum(stats.outOfStock)} نفد</p>
                <p className="text-[11px] font-bold text-slate-800 mt-0.5">{fmtNum(stats.lowStock)} صنف رصيده حرج (1-3)</p>
              </div>

              {canAction("items.view_cost") ? (
                <div className="sahl-panel p-3 bg-white">
                  <p className="text-[11px] text-slate-500 font-bold">قيمة البضاعة (متوسط شراء / بيع)</p>
                  <p className="text-lg font-black text-[#169F47] mt-0.5">{fmtCurrency(stats.totalStockBuyVal)}</p>
                  <p className="text-[11px] text-slate-600 mt-0.5">بسعر البيع: <strong>{fmtCurrency(stats.totalStockSellVal)}</strong></p>
                </div>
              ) : (
                <div className="sahl-panel p-3 bg-white">
                  <p className="text-[11px] text-slate-500 font-bold">الخزائن والمخازن المتاحة</p>
                  <p className="text-lg font-black text-[#0369A1] mt-0.5">{fmtNum(bootstrap?.treasuries.length || 0)} خزينة</p>
                  <p className="text-[11px] text-slate-600 mt-0.5">المخازن: <strong>{fmtNum(bootstrap?.warehouses.length || 0)}</strong></p>
                </div>
              )}

              <div className="sahl-panel p-3 bg-white">
                <p className="text-[11px] text-slate-500 font-bold">ذمم العملاء / الموردين</p>
                <p className="text-base font-black text-[#0369A1] mt-0.5">لنا: {fmtCurrency(stats.customerDebt)}</p>
                <p className="text-xs text-rose-700 font-extrabold mt-0.5">علينا: {fmtCurrency(stats.supplierCredit)}</p>
              </div>
            </div>
          </div>
        )}

        {/* Sahl Metro Action Tiles Directory */}
        {canTab("dashboard", "quick_ribbon") && !hiddenWidgets.includes("quick_ribbon") && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-extrabold text-slate-600">شاشات برنامج سهل السريعة</span>
              <button onClick={() => toggleWidget("quick_ribbon")} className="text-[11px] text-slate-400 hover:text-slate-700 flex items-center gap-1">
                <EyeOff className="w-3 h-3" /> إخفاء
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-2.5">
              {ribbonCards.map((c) => (
                <Link
                  key={c.key}
                  href={c.href}
                  className="group sahl-tile p-3 flex items-center gap-2.5 hover:border-[#19B250] hover:bg-[#EAF8EF]"
                >
                  <div className={`${c.color} text-white w-10 h-10 rounded-[3px] flex items-center justify-center shrink-0 group-hover:scale-105 transition`}>
                    {c.icon}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="font-extrabold text-xs text-slate-900 truncate flex items-center justify-between gap-1">
                      <span className="truncate">{c.label}</span>
                      <ArrowUpLeft className="w-3.5 h-3.5 text-[#19B250] opacity-0 group-hover:opacity-100 transition shrink-0" />
                    </div>
                    <p className="text-[10px] text-slate-500 truncate mt-0.5">{c.sub}</p>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        )}

        {/* Out-of-Stock / Joe Store Alert */}
        {canTab("dashboard", "alerts") && !hiddenWidgets.includes("alerts") && stats.outOfStock > 0 && (
          <div className="bg-[#FFF8DF] border border-[#E5C547] rounded-[3px] p-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-amber-950">
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
              <div>
                <p className="text-xs font-extrabold">
                  يوجد {fmtNum(stats.outOfStock)} صنف رصيده صفر (يُعطّل تلقائياً على Joe Store عند تفعيل المزامنة)
                </p>
                <p className="text-[11px] text-amber-800">يمكنك مراجعة الأصناف الناقصة أو تسجيل فاتورة شراء فورية لتوفيرها.</p>
              </div>
            </div>
            <div className="flex gap-2">
              {canPage("items") && (
                <Link href="/items" className="sahl-tile px-3 py-1.5 text-xs">
                  عرض البضاعة
                </Link>
              )}
              {canPage("purchases") && (
                <Link href="/purchases" className="sahl-btn-yellow px-3 py-1.5 text-xs">
                  تسجيل فاتورة شراء
                </Link>
              )}
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
