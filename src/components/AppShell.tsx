"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useErp } from "@/context/ErpContext";
import {
  LayoutDashboard,
  ShoppingCart,
  Package,
  FileText,
  Users,
  Wallet,
  ClipboardCheck,
  TrendingUp,
  ScanBarcode,
  AlertCircle,
  RefreshCw,
  Settings,
  LogOut,
  Lock,
  UserCheck,
  FileSpreadsheet,
  RotateCcw,
  Tag,
  Menu,
  X,
  Eye,
} from "lucide-react";

interface NavItem {
  key: string;
  label: string;
  href: string;
  icon: React.ReactNode;
  flag?: string;
}

const NAV_ITEMS: NavItem[] = [
  { key: "dashboard", label: "الرئيسية (سهل)", href: "/", icon: <LayoutDashboard className="w-4 h-4" /> },
  { key: "pos", label: "شاشة البيع", href: "/pos", icon: <ShoppingCart className="w-4 h-4" /> },
  { key: "quotes", label: "عروض الأسعار", href: "/quotes", icon: <FileSpreadsheet className="w-4 h-4" />, flag: "quotes_and_reservations" },
  { key: "purchases", label: "فواتير الشراء", href: "/purchases", icon: <Package className="w-4 h-4" /> },
  { key: "returns", label: "المرتجعات", href: "/returns", icon: <RotateCcw className="w-4 h-4" /> },
  { key: "items", label: "البضاعة والأصناف", href: "/items", icon: <Package className="w-4 h-4" /> },
  { key: "pricing", label: "تعديل الأسعار", href: "/pricing", icon: <Tag className="w-4 h-4" />, flag: "batch_price_editor" },
  { key: "stocktake", label: "الجرد والتسويات", href: "/stocktake", icon: <ClipboardCheck className="w-4 h-4" /> },
  { key: "accounts", label: "الحسابات", href: "/accounts", icon: <Users className="w-4 h-4" /> },
  { key: "treasury", label: "الخزينة والقبض", href: "/treasury", icon: <Wallet className="w-4 h-4" /> },
  { key: "invoices", label: "الفواتير", href: "/invoices", icon: <FileText className="w-4 h-4" /> },
  { key: "reports", label: "التقارير و COGS", href: "/reports", icon: <TrendingUp className="w-4 h-4" /> },
  { key: "sales_scan", label: "الكوميشن والشيفتات", href: "/sales-scan", icon: <ScanBarcode className="w-4 h-4" /> },
  { key: "missing_items", label: "النواقص والطلبات", href: "/missing-items", icon: <AlertCircle className="w-4 h-4" />, flag: "missing_items_wishlist" },
  { key: "sync", label: "مزامنة Joe Store", href: "/sync", icon: <RefreshCw className="w-4 h-4" /> },
  { key: "settings", label: "الإعدادات والصلاحيات", href: "/settings", icon: <Settings className="w-4 h-4" /> },
];

export function AppShell({
  pageKey,
  title,
  children,
}: {
  pageKey: string;
  title: string;
  children: React.ReactNode;
}) {
  const {
    loading,
    effectiveUser,
    realUser,
    isImpersonating,
    appSettings,
    switchableUsers,
    isLocked,
    setLocked,
    canPage,
    isFlag,
    stopImpersonating,
    refreshSessionAndData,
  } = useErp();
  const pathname = usePathname();
  const router = useRouter();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [switchModalOpen, setSwitchModalOpen] = useState(false);
  const [switchUsername, setSwitchUsername] = useState("");
  const [switchPinOrPass, setSwitchPinOrPass] = useState("");
  const [switchError, setSwitchError] = useState("");
  const [unlockPass, setUnlockPass] = useState("");
  const [unlockError, setUnlockError] = useState("");

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-100">
        <div className="bg-white px-8 py-6 rounded-2xl shadow-sm border border-slate-200 text-center">
          <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto mb-3" />
          <p className="text-slate-700 font-semibold">جاري تحميل منظومة سهل السحابية...</p>
        </div>
      </div>
    );
  }

  if (!effectiveUser) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-100 p-4">
        <div className="bg-white p-8 rounded-2xl shadow-md border border-slate-200 max-w-md w-full text-center space-y-4">
          <h2 className="text-xl font-bold text-slate-900">يجب تسجيل الدخول أولاً</h2>
          <p className="text-sm text-slate-500">انتهت جلستك أو لم تقم بتسجيل الدخول بعد.</p>
          <Link
            href="/login"
            className="inline-flex items-center justify-center w-full py-2.5 px-4 rounded-xl bg-blue-700 text-white font-semibold hover:bg-blue-800 transition"
          >
            الذهاب لصفحة الدخول
          </Link>
        </div>
      </div>
    );
  }

  if (!canPage(pageKey)) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-100 p-4">
        <div className="bg-white p-8 rounded-2xl shadow-md border border-red-200 max-w-md w-full text-center space-y-4">
          <div className="w-12 h-12 rounded-full bg-red-50 text-red-600 flex items-center justify-center mx-auto">
            <Lock className="w-6 h-6" />
          </div>
          <h2 className="text-xl font-bold text-slate-900">صفحة غير مصرح بها</h2>
          <p className="text-sm text-slate-600">
            لا يمتلك حسابك ({effectiveUser.displayName}) صلاحية الوصول إلى صفحة «{title}».
          </p>
          <div className="flex gap-2 justify-center">
            <Link href="/" className="px-4 py-2 rounded-xl bg-slate-900 text-white text-sm font-semibold">
              العودة للرئيسية
            </Link>
            {isImpersonating && (
              <button
                onClick={() => void stopImpersonating()}
                className="px-4 py-2 rounded-xl bg-amber-600 text-white text-sm font-semibold"
              >
                إنهاء معاينة الصلاحيات
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  async function handleQuickSwitch(e: React.FormEvent) {
    e.preventDefault();
    setSwitchError("");
    const res = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: switchUsername,
        password: switchPinOrPass.length > 6 ? switchPinOrPass : undefined,
        pinCode: switchPinOrPass.length <= 6 ? switchPinOrPass : undefined,
      }),
    });
    if (!res.ok) {
      // retry as password even if <=6 chars
      const res2 = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: switchUsername, password: switchPinOrPass }),
      });
      if (!res2.ok) {
        const d = await res2.json().catch(() => ({}));
        setSwitchError(d.error || "بيانات الدخول غير صحيحة");
        return;
      }
    }
    setSwitchModalOpen(false);
    setSwitchPinOrPass("");
    await refreshSessionAndData(true);
    router.push("/");
  }

  async function handleUnlock(e: React.FormEvent) {
    e.preventDefault();
    setUnlockError("");
    const res = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: realUser?.username || effectiveUser?.username,
        password: unlockPass,
      }),
    });
    if (!res.ok) {
      const res2 = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: realUser?.username || effectiveUser?.username,
          pinCode: unlockPass,
        }),
      });
      if (!res2.ok) {
        setUnlockError("كلمة السر أو الـ PIN غير صحيحة");
        return;
      }
    }
    setUnlockPass("");
    setLocked(false);
  }

  const visibleNav = NAV_ITEMS.filter((item) => canPage(item.key) && (!item.flag || isFlag(item.flag)));

  return (
    <div className="min-h-screen flex flex-col bg-slate-100 text-slate-900">
      {/* Impersonation Banner */}
      {isImpersonating && (
        <div className="no-print bg-amber-500 text-slate-950 px-4 py-2 text-sm font-bold flex items-center justify-between shadow">
          <div className="flex items-center gap-2">
            <Eye className="w-4 h-4" />
            <span>وضع معاينة الصلاحيات: أنت تشاهد النظام الآن بحساب «{effectiveUser.displayName}»</span>
          </div>
          <button
            onClick={() => void stopImpersonating()}
            className="bg-slate-900 text-white px-3 py-1 rounded-lg text-xs hover:bg-slate-800"
          >
            الرجوع لحساب المدير ({realUser?.displayName})
          </button>
        </div>
      )}

      {/* Top Header */}
      <header className="no-print bg-white border-b border-slate-200 sticky top-0 z-30">
        <div className="flex items-center justify-between px-4 h-14">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setSidebarOpen((v) => !v)}
              className="lg:hidden p-2 rounded-lg hover:bg-slate-100"
              aria-label="القائمة"
            >
              {sidebarOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
            <Link href="/" className="flex items-center gap-2 font-extrabold text-blue-800 text-lg">
              <span className="w-8 h-8 rounded-lg bg-blue-700 text-white flex items-center justify-center text-sm">
                سهل
              </span>
              <span className="hidden sm:inline">{appSettings?.businessName || "نظام سهل السحابي"}</span>
            </Link>
            <span className="text-slate-300 hidden md:inline">|</span>
            <h1 className="text-sm md:text-base font-bold text-slate-700">{title}</h1>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => void refreshSessionAndData(true)}
              title="تحديث البيانات من السحابة"
              className="p-2 rounded-lg text-slate-600 hover:bg-slate-100 hover:text-blue-700"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
            <button
              onClick={() => setLocked(true)}
              title="قفل الشاشة (Lock)"
              className="p-2 rounded-lg text-slate-600 hover:bg-slate-100 hover:text-amber-700"
            >
              <Lock className="w-4 h-4" />
            </button>
            <button
              onClick={() => {
                setSwitchUsername(switchableUsers[0]?.username || "");
                setSwitchModalOpen(true);
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-bold text-slate-700"
              title="تغيير المستخدم (Switch User)"
            >
              <UserCheck className="w-4 h-4 text-blue-700" />
              <span>{effectiveUser.displayName}</span>
            </button>
            <button
              onClick={() => void handleLogout()}
              title="تسجيل الخروج"
              className="p-2 rounded-lg text-red-600 hover:bg-red-50"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      <div className="flex flex-1">
        {/* Sidebar */}
        <aside
          className={`no-print fixed lg:static inset-y-0 right-0 z-20 w-60 bg-white border-l border-slate-200 pt-16 lg:pt-3 pb-6 px-2.5 transition-transform duration-200 ${
            sidebarOpen ? "translate-x-0" : "translate-x-full lg:translate-x-0"
          }`}
        >
          <nav className="space-y-1">
            {visibleNav.map((item) => {
              const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.key}
                  href={item.href}
                  onClick={() => setSidebarOpen(false)}
                  className={`flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm font-semibold transition ${
                    active
                      ? "bg-blue-700 text-white shadow-sm"
                      : "text-slate-700 hover:bg-slate-100 hover:text-blue-800"
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>
        </aside>

        {/* Main Content */}
        <main className="flex-1 p-3 md:p-5 overflow-x-hidden">{children}</main>
      </div>

      {/* Quick Switch User Modal (Video 23) */}
      {switchModalOpen && (
        <div className="no-print fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl border border-slate-200 max-w-sm w-full p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-slate-900">تغيير المستخدم السريع</h3>
              <button onClick={() => setSwitchModalOpen(false)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleQuickSwitch} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">اختر المستخدم</label>
                <select
                  value={switchUsername}
                  onChange={(e) => setSwitchUsername(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                >
                  {switchableUsers.map((u) => (
                    <option key={u.id} value={u.username}>
                      {u.displayName} (@{u.username})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">كلمة السر أو رمز PIN</label>
                <input
                  type="password"
                  required
                  value={switchPinOrPass}
                  onChange={(e) => setSwitchPinOrPass(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  placeholder="أدخل كلمة السر أو PIN"
                />
              </div>
              {switchError && <p className="text-xs text-red-600 font-semibold">{switchError}</p>}
              <button
                type="submit"
                className="w-full py-2.5 rounded-xl bg-blue-700 text-white font-bold text-sm hover:bg-blue-800"
              >
                دخول فوري
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Auto-Lock Overlay (Video 23) */}
      {isLocked && (
        <div className="no-print fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-sm w-full p-6 text-center space-y-4">
            <div className="w-12 h-12 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center mx-auto">
              <Lock className="w-6 h-6" />
            </div>
            <h3 className="text-lg font-extrabold text-slate-900">البرنامج مقفول مؤقتاً</h3>
            <p className="text-xs text-slate-600">
              المستخدم الحالي: <strong>{realUser?.displayName || effectiveUser.displayName}</strong>
            </p>
            <form onSubmit={handleUnlock} className="space-y-3">
              <input
                type="password"
                autoFocus
                required
                value={unlockPass}
                onChange={(e) => setUnlockPass(e.target.value)}
                placeholder="أدخل كلمة السر أو رمز PIN لفتح القفل"
                className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm text-center"
              />
              {unlockError && <p className="text-xs text-red-600 font-semibold">{unlockError}</p>}
              <button
                type="submit"
                className="w-full py-2.5 rounded-xl bg-blue-700 text-white font-bold text-sm hover:bg-blue-800"
              >
                فتح القفل
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
