"use client";

import React, { useMemo, useState } from "react";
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
  ArrowUpLeft,
  EyeOff,
} from "lucide-react";

export default function DashboardPage() {
  const { bootstrap, canPage, canTab, canAction, isFlag, fmtCurrency, fmtQty, fmtNum, effectiveUser } = useErp();
  const [hiddenWidgets, setHiddenWidgets] = useState<string[]>([]);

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
    { key: "pos", label: "فاتورة بيع", sub: "كاشير سريع", href: "/pos", icon: <ShoppingCart className="w-6 h-6" />, color: "bg-blue-600" },
    { key: "purchases", label: "فاتورة شراء", sub: "توريد للمخزن", href: "/purchases", icon: <Package className="w-6 h-6" />, color: "bg-emerald-600" },
    { key: "returns", label: "مرتجع بيع/شراء", sub: "حر أو من فاتورة", href: "/returns", icon: <RotateCcw className="w-6 h-6" />, color: "bg-rose-600" },
    { key: "quotes", label: "عروض الأسعار", sub: "وحجز بضاعة", href: "/quotes", icon: <FileSpreadsheet className="w-6 h-6" />, color: "bg-indigo-600", flag: "quotes_and_reservations" },
    { key: "items", label: "البضاعة", sub: "كارت الصنف والأسعار", href: "/items", icon: <Package className="w-6 h-6" />, color: "bg-sky-600" },
    { key: "pricing", label: "تعديل الأسعار", sub: "تسعير جماعي", href: "/pricing", icon: <Tag className="w-6 h-6" />, color: "bg-amber-600", flag: "batch_price_editor" },
    { key: "stocktake", label: "الجرد والتسويات", sub: "بالباركود والتلفيات", href: "/stocktake", icon: <ClipboardCheck className="w-6 h-6" />, color: "bg-teal-600" },
    { key: "accounts", label: "الحسابات", sub: "عملاء وموردون", href: "/accounts", icon: <Users className="w-6 h-6" />, color: "bg-violet-600" },
    { key: "treasury", label: "الخزينة والقبض", sub: "قبض وصرف ومصاريف", href: "/treasury", icon: <Wallet className="w-6 h-6" />, color: "bg-cyan-700" },
    { key: "invoices", label: "الفواتير", sub: "سجل الفواتير والأصناف", href: "/invoices", icon: <FileText className="w-6 h-6" />, color: "bg-slate-700" },
    { key: "reports", label: "التقارير و COGS", sub: "حركة يومية وأرباح", href: "/reports", icon: <TrendingUp className="w-6 h-6" />, color: "bg-purple-700" },
    { key: "sales_scan", label: "الكوميشن والشيفت", href: "/sales-scan", sub: "مسح البائع والوردية", icon: <ScanBarcode className="w-6 h-6" />, color: "bg-orange-600" },
    { key: "missing_items", label: "النواقص", sub: "طلبات العملاء المفقودة", href: "/missing-items", icon: <AlertCircle className="w-6 h-6" />, color: "bg-pink-600", flag: "missing_items_wishlist" },
    { key: "sync", label: "مزامنة Joe Store", sub: "ربط المتجر و Backup", href: "/sync", icon: <RefreshCw className="w-6 h-6" />, color: "bg-lime-700" },
    { key: "settings", label: "التخصيص والصلاحيات", sub: "ميزات ومستخدمين", href: "/settings", icon: <Settings className="w-6 h-6" />, color: "bg-zinc-800" },
  ].filter((c) => canPage(c.key) && (!c.flag || isFlag(c.flag)));

  function toggleWidget(k: string) {
    setHiddenWidgets((p) => (p.includes(k) ? p.filter((x) => x !== k) : [...p, k]));
  }

  return (
    <AppShell pageKey="dashboard" title="الشاشة الرئيسية">
      <div className="space-y-5">
        {/* Welcome & Quick Widget Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900">أهلاً بك، {effectiveUser?.displayName}</h2>
            <p className="text-xs text-slate-500">
              ابدأ مباشرة من أيقونات «سهل» السريعة — الكتالوج محمّل محلياً في المتصفح ({fmtNum(stats.totalItems)} صنف) لبحث فوري 0ms.
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs">
            {hiddenWidgets.length > 0 && (
              <button
                onClick={() => setHiddenWidgets([])}
                className="px-3 py-1.5 rounded-lg bg-blue-50 text-blue-700 font-bold"
              >
                إظهار كل الأقسام ({hiddenWidgets.length} مخفي)
              </button>
            )}
          </div>
        </div>

        {/* KPI Cards (respecting RBAC + cost permissions) */}
        {canTab("dashboard", "kpis") && !hiddenWidgets.includes("kpis") && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-500">المؤشرات السريعة</span>
              <button onClick={() => toggleWidget("kpis")} className="text-[11px] text-slate-400 hover:text-slate-700 flex items-center gap-1">
                <EyeOff className="w-3 h-3" /> إخفاء
              </button>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
                <p className="text-xs text-slate-500 font-semibold">عدد الأصناف / الوحدات</p>
                <p className="text-xl font-extrabold text-slate-900 mt-1">
                  {fmtNum(stats.totalItems)} صنف
                </p>
                <p className="text-xs text-blue-700 font-semibold mt-0.5">{fmtQty(stats.totalUnits)} وحدة متاحة</p>
              </div>

              <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
                <p className="text-xs text-slate-500 font-semibold">تنبيهات المخزون والموقع</p>
                <p className="text-xl font-extrabold text-amber-600 mt-1">{fmtNum(stats.outOfStock)} نفد</p>
                <p className="text-xs text-slate-500 mt-0.5">{fmtNum(stats.lowStock)} صنف رصيده حرج (1-3)</p>
              </div>

              {canAction("items.view_cost") ? (
                <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
                  <p className="text-xs text-slate-500 font-semibold">قيمة البضاعة (شراء / بيع)</p>
                  <p className="text-lg font-extrabold text-emerald-700 mt-1">{fmtCurrency(stats.totalStockBuyVal)}</p>
                  <p className="text-xs text-slate-500 mt-0.5">بسعر البيع: {fmtCurrency(stats.totalStockSellVal)}</p>
                </div>
              ) : (
                <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
                  <p className="text-xs text-slate-500 font-semibold">الخزائن المتاحة</p>
                  <p className="text-lg font-extrabold text-blue-700 mt-1">{fmtNum(bootstrap?.treasuries.length || 0)} خزينة</p>
                  <p className="text-xs text-slate-500 mt-0.5">المخازن: {fmtNum(bootstrap?.warehouses.length || 0)}</p>
                </div>
              )}

              <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
                <p className="text-xs text-slate-500 font-semibold">ذمم العملاء / الموردين</p>
                <p className="text-base font-extrabold text-blue-700 mt-1">لنا: {fmtCurrency(stats.customerDebt)}</p>
                <p className="text-xs text-rose-600 font-bold mt-0.5">علينا: {fmtCurrency(stats.supplierCredit)}</p>
              </div>
            </div>
          </div>
        )}

        {/* Sahl Quick Access Ribbon */}
        {canTab("dashboard", "quick_ribbon") && !hiddenWidgets.includes("quick_ribbon") && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-500">شاشات برنامج سهل السريعة</span>
              <button onClick={() => toggleWidget("quick_ribbon")} className="text-[11px] text-slate-400 hover:text-slate-700 flex items-center gap-1">
                <EyeOff className="w-3 h-3" /> إخفاء
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-3">
              {ribbonCards.map((c) => (
                <Link
                  key={c.key}
                  href={c.href}
                  className="group bg-white p-4 rounded-2xl border border-slate-200 hover:border-blue-400 hover:shadow-md transition flex items-center gap-3"
                >
                  <div className={`${c.color} text-white w-11 h-11 rounded-xl flex items-center justify-center shrink-0 group-hover:scale-105 transition`}>
                    {c.icon}
                  </div>
                  <div className="min-w-0">
                    <div className="font-bold text-sm text-slate-900 truncate flex items-center gap-1">
                      <span>{c.label}</span>
                      <ArrowUpLeft className="w-3.5 h-3.5 text-slate-400 opacity-0 group-hover:opacity-100 transition" />
                    </div>
                    <p className="text-[11px] text-slate-500 truncate">{c.sub}</p>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        )}

        {/* Low Stock / Joe Store Sync Alerts */}
        {canTab("dashboard", "alerts") && !hiddenWidgets.includes("alerts") && stats.outOfStock > 0 && (
          <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-amber-900">
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
              <div>
                <p className="text-sm font-bold">
                  يوجد {fmtNum(stats.outOfStock)} صنف رصيده صفر (يُعطّل تلقائياً على Joe Store عند تفعيل المزامنة)
                </p>
                <p className="text-xs text-amber-700">يمكنك مراجعة النواقص أو إنشاء فاتورة شراء فورية لتوفيرها.</p>
              </div>
            </div>
            <div className="flex gap-2">
              {canPage("items") && (
                <Link href="/items" className="px-3 py-1.5 rounded-xl bg-white border border-amber-300 text-amber-900 text-xs font-bold">
                  عرض الأصناف
                </Link>
              )}
              {canPage("purchases") && (
                <Link href="/purchases" className="px-3 py-1.5 rounded-xl bg-amber-600 text-white text-xs font-bold">
                  تسجيل شراء
                </Link>
              )}
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
