"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useErp } from "@/context/ErpContext";
import { clearCachedSessionMeta } from "@/lib/client-cache";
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
  Wifi,
  WifiOff,
  FolderOpen,
  UploadCloud,
  Trash2,
  Plus,
  ChevronDown,
  PanelRight,
  AppWindow,
} from "lucide-react";

interface NavItem {
  key: string;
  label: string;
  tabLabel: string;
  href: string;
  icon: React.ReactNode;
  flag?: string;
}

const NAV_ITEMS: NavItem[] = [
  { key: "dashboard", label: "ابدأ مع سهل", tabLabel: "ابدأ مع سهل", href: "/", icon: <LayoutDashboard className="w-4 h-4" /> },
  { key: "pos", label: "شاشة البيع (كاشير)", tabLabel: "بيع | جديد", href: "/pos", icon: <ShoppingCart className="w-4 h-4" /> },
  { key: "quotes", label: "عروض الأسعار", tabLabel: "عرض أسعار", href: "/quotes", icon: <FileSpreadsheet className="w-4 h-4" />, flag: "quotes_and_reservations" },
  { key: "purchases", label: "فواتير الشراء", tabLabel: "شراء | جديد", href: "/purchases", icon: <Package className="w-4 h-4" /> },
  { key: "returns", label: "المرتجعات", tabLabel: "مرتجع", href: "/returns", icon: <RotateCcw className="w-4 h-4" /> },
  { key: "items", label: "البضاعة والأصناف", tabLabel: "البضاعة", href: "/items", icon: <Package className="w-4 h-4" /> },
  { key: "pricing", label: "تعديل الأسعار", tabLabel: "تعديل الأسعار", href: "/pricing", icon: <Tag className="w-4 h-4" />, flag: "batch_price_editor" },
  { key: "stocktake", label: "الجرد والتسويات", tabLabel: "جرد المخزن", href: "/stocktake", icon: <ClipboardCheck className="w-4 h-4" /> },
  { key: "accounts", label: "الحسابات", tabLabel: "الحسابات", href: "/accounts", icon: <Users className="w-4 h-4" /> },
  { key: "treasury", label: "الخزينة", tabLabel: "الخزينة", href: "/treasury", icon: <Wallet className="w-4 h-4" /> },
  { key: "invoices", label: "الفواتير", tabLabel: "الفواتير", href: "/invoices", icon: <FileText className="w-4 h-4" /> },
  { key: "reports", label: "تقارير", tabLabel: "تقارير", href: "/reports", icon: <TrendingUp className="w-4 h-4" /> },
  { key: "sales_scan", label: "الكوميشن والشيفتات", tabLabel: "البائعين والشيفت", href: "/sales-scan", icon: <ScanBarcode className="w-4 h-4" /> },
  { key: "missing_items", label: "النواقص", tabLabel: "النواقص", href: "/missing-items", icon: <AlertCircle className="w-4 h-4" />, flag: "missing_items_wishlist" },
  { key: "sync", label: "مزامنة Joe Store", tabLabel: "مزامنة Joe Store", href: "/sync", icon: <RefreshCw className="w-4 h-4" /> },
  { key: "settings", label: "الإعدادات", tabLabel: "الإعدادات", href: "/settings", icon: <Settings className="w-4 h-4" /> },
];

interface TopMenuLink {
  key: string;
  label: string;
  href: string;
  icon?: React.ReactNode;
  flag?: string;
}

interface TopMenuGroup {
  id: string;
  label: string;
  directHref?: string;
  directKey?: string;
  children?: string[];
  extraLinks?: TopMenuLink[];
}

const SAHL_TOP_MENUS: TopMenuGroup[] = [
  { id: "app", label: "برنامج سهل", children: ["dashboard", "sync", "settings"] },
  {
    id: "items",
    label: "البضاعة",
    children: ["items", "pricing", "stocktake"],
    extraLinks: [
      { key: "items", label: "إدخال صنف جديد", href: "/items?new=1" },
      { key: "stocktake", label: "تحويل لمخزن", href: "/stocktake?tab=transfer" },
      { key: "stocktake", label: "تسوية مخزن", href: "/stocktake?tab=adjust" },
    ],
  },
  {
    id: "accounts",
    label: "الحسابات",
    children: ["accounts"],
    extraLinks: [
      { key: "accounts", label: "كشف حساب تفصيلي", href: "/accounts?view=statement" },
      { key: "accounts", label: "حساب جديد (عميل/مورد)", href: "/accounts?new=1" },
    ],
  },
  {
    id: "treasury",
    label: "الخزينة",
    children: ["treasury"],
    extraLinks: [
      { key: "treasury", label: "سند قبض جديد", href: "/treasury?new=receipt" },
      { key: "treasury", label: "سند صرف جديد", href: "/treasury?new=expense" },
      { key: "treasury", label: "تحويل من خزينة لأخرى", href: "/treasury?view=transfer" },
      { key: "treasury", label: "حركة الخزينة اليومية", href: "/treasury?view=daily" },
    ],
  },
  { id: "invoices", label: "الفواتير", children: ["pos", "purchases", "quotes", "returns", "invoices"] },
  {
    id: "reports",
    label: "تقارير",
    children: ["reports"],
    extraLinks: [
      { key: "reports", label: "تقرير الحركة اليومية", href: "/reports?tab=daily" },
      { key: "reports", label: "تقرير تحليل المبيعات", href: "/reports?tab=sales" },
      { key: "reports", label: "الأرباح والخسائر (P&L)", href: "/reports?tab=pnl" },
    ],
  },
  { id: "sales", label: "البائعين والشيفت", directHref: "/sales-scan", directKey: "sales_scan" },
  { id: "support", label: "خدمة العملاء", children: ["missing_items", "sync"] },
  { id: "settings", label: "إعدادات", directHref: "/settings", directKey: "settings" },
];

const TAB_THEME: Record<string, { active: string; inactive: string; darkText?: boolean }> = {
  pos: { active: "bg-[#00C167] border-[#009950] text-white", inactive: "bg-[#DFF6E6] border-[#9CD8B0] text-[#0E7433] hover:bg-[#00C167] hover:text-white" },
  purchases: { active: "bg-[#D8432E] border-[#B23220] text-white", inactive: "bg-[#FCE6E2] border-[#EFACA2] text-[#A22918] hover:bg-[#D8432E] hover:text-white" },
  quotes: { active: "bg-[#008E7B] border-[#006F60] text-white", inactive: "bg-[#DFF3F0] border-[#9CD4CC] text-[#006658] hover:bg-[#008E7B] hover:text-white" },
  returns: { active: "bg-[#00A86D] border-[#008354] text-white", inactive: "bg-[#E2F5ED] border-[#A3D9C4] text-[#006B45] hover:bg-[#00A86D] hover:text-white" },
  stocktake: { active: "bg-[#028090] border-[#01616E] text-white", inactive: "bg-[#E1F3F5] border-[#9CD2D9] text-[#015D69] hover:bg-[#028090] hover:text-white" },
  treasury: { active: "bg-[#30D276] border-[#21AA5D] text-white", inactive: "bg-[#E5F9EE] border-[#A5E6C2] text-[#158345] hover:bg-[#30D276] hover:text-white" },
  pricing: { active: "bg-[#F5D23B] border-[#D8B41D] text-slate-950", inactive: "bg-[#FEF7D7] border-[#F0D97B] text-amber-950 hover:bg-[#F5D23B]", darkText: true },
};

interface OpenTab {
  href: string;
  key: string;
  tabLabel: string;
}

const TABS_STORAGE_KEY = "sahl_mdi_open_tabs_v1";
const SHELL_MODE_KEY = "sahl_shell_mode_v1";

export function AppShell({
  pageKey,
  title,
  flushSurface = false,
  children,
}: {
  pageKey: string;
  title: string;
  flushSurface?: boolean;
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
    isOffline,
    swReady,
    offlineQueue,
    offlineSyncing,
    offlineSyncMsg,
    boundFolderName,
    folderSupported,
    canPage,
    isFlag,
    stopImpersonating,
    refreshSessionAndData,
    syncOfflineNow,
    discardOfflineOp,
    connectLocalFolder,
    disconnectLocalFolder,
    warmOfflineAssets,
    fmtCurrency,
    fmtDateTime,
  } = useErp();

  const pathname = usePathname();
  const router = useRouter();

  const [shellMode, setShellMode] = useState<"sahl_tabs" | "sidebar">(() => {
    if (typeof window !== "undefined") {
      return (localStorage.getItem(SHELL_MODE_KEY) as "sahl_tabs" | "sidebar") || "sahl_tabs";
    }
    return "sahl_tabs";
  });
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [plusMenuOpen, setPlusMenuOpen] = useState(false);
  const [openTabs, setOpenTabs] = useState<OpenTab[]>([]);

  const [offlineModalOpen, setOfflineModalOpen] = useState(false);
  const [warmMsg, setWarmMsg] = useState("");
  const [switchModalOpen, setSwitchModalOpen] = useState(false);
  const [switchUsername, setSwitchUsername] = useState("");
  const [switchPinOrPass, setSwitchPinOrPass] = useState("");
  const [switchError, setSwitchError] = useState("");
  const [unlockPass, setUnlockPass] = useState("");
  const [unlockError, setUnlockError] = useState("");

  const menuContainerRef = useRef<HTMLDivElement>(null);

  const visibleNav = NAV_ITEMS.filter((item) => canPage(item.key) && (!item.flag || isFlag(item.flag)));

  // Hydrate & synchronize MDI open tabs with current route
  useEffect(() => {
    if (typeof window === "undefined") return;
    let stored: OpenTab[] = [];
    try {
      const raw = sessionStorage.getItem(TABS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) stored = parsed;
      }
    } catch {
      stored = [];
    }

    const activeHref = pathname === "/" ? "/" : pathname;
    if (activeHref !== "/") {
      const matched = NAV_ITEMS.find((n) => (n.href === "/" ? pathname === "/" : pathname.startsWith(n.href)));
      const label =
        matched && pathname === matched.href
          ? matched.tabLabel
          : pageKey === "item_intel"
            ? title
            : matched?.tabLabel || title;
      const tabHref = activeHref;
      if (!stored.some((t) => t.href === tabHref)) {
        stored = [...stored.slice(-7), { href: tabHref, key: pageKey, tabLabel: label }];
      }
    }
    setOpenTabs(stored);
    try {
      sessionStorage.setItem(TABS_STORAGE_KEY, JSON.stringify(stored));
    } catch {
      // ignore quota
    }
  }, [pathname, pageKey, title]);

  // Listen to global "sahl-close-current-tab" events triggered by page "إغلاق" buttons
  useEffect(() => {
    function handleCloseEvent() {
      if (pathname === "/") return;
      setOpenTabs((prev) => {
        const remaining = prev.filter((t) => t.href !== pathname);
        try {
          sessionStorage.setItem(TABS_STORAGE_KEY, JSON.stringify(remaining));
        } catch {}
        const nextHref = remaining[remaining.length - 1]?.href || "/";
        router.push(nextHref);
        return remaining;
      });
    }
    window.addEventListener("sahl-close-current-tab", handleCloseEvent);
    return () => window.removeEventListener("sahl-close-current-tab", handleCloseEvent);
  }, [pathname, router]);

  // Close menus on outside click
  useEffect(() => {
    function onDocClick(e: MouseEvent) {
      if (menuContainerRef.current && !menuContainerRef.current.contains(e.target as Node)) {
        setOpenMenuId(null);
        setPlusMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  function toggleShellMode() {
    const next = shellMode === "sahl_tabs" ? "sidebar" : "sahl_tabs";
    setShellMode(next);
    if (typeof window !== "undefined") {
      localStorage.setItem(SHELL_MODE_KEY, next);
    }
  }

  function closeTab(tabHref: string, e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    const remaining = openTabs.filter((t) => t.href !== tabHref);
    setOpenTabs(remaining);
    if (typeof window !== "undefined") {
      try {
        sessionStorage.setItem(TABS_STORAGE_KEY, JSON.stringify(remaining));
      } catch {}
    }
    if (pathname === tabHref) {
      const fallback = remaining[remaining.length - 1]?.href || "/";
      router.push(fallback);
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F3F4F6]">
        <div className="bg-white px-8 py-6 rounded-[4px] border border-[#D5D9E0] shadow-xs text-center">
          <div className="w-8 h-8 border-4 border-[#19B250] border-t-transparent rounded-full animate-spin mx-auto mb-3" />
          <p className="text-slate-800 font-bold text-sm">جاري تحميل منظومة سهل السحابية...</p>
        </div>
      </div>
    );
  }

  if (!effectiveUser) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F3F4F6] p-4">
        <div className="bg-white p-8 rounded-[4px] shadow-md border border-[#D5D9E0] max-w-md w-full text-center space-y-4">
          <h2 className="text-xl font-extrabold text-slate-900">يجب تسجيل الدخول أولاً</h2>
          <p className="text-sm text-slate-500">انتهت جلستك أو لم تقم بتسجيل الدخول بعد.</p>
          <Link
            href="/login"
            className="inline-flex items-center justify-center w-full py-2.5 px-4 rounded-[3px] sahl-btn-green text-sm"
          >
            الذهاب لصفحة الدخول
          </Link>
        </div>
      </div>
    );
  }

  if (!canPage(pageKey)) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F3F4F6] p-4">
        <div className="bg-white p-8 rounded-[4px] shadow-md border border-red-300 max-w-md w-full text-center space-y-4">
          <div className="w-12 h-12 rounded-full bg-red-50 text-red-600 flex items-center justify-center mx-auto">
            <Lock className="w-6 h-6" />
          </div>
          <h2 className="text-xl font-bold text-slate-900">صفحة غير مصرح بها</h2>
          <p className="text-sm text-slate-600">
            لا يمتلك حسابك ({effectiveUser.displayName}) صلاحية الوصول إلى صفحة «{title}».
          </p>
          <div className="flex gap-2 justify-center">
            <Link href="/" className="px-4 py-2 rounded-[3px] bg-slate-900 text-white text-sm font-bold">
              العودة للرئيسية
            </Link>
            {isImpersonating && (
              <button
                onClick={() => void stopImpersonating()}
                className="px-4 py-2 rounded-[3px] bg-amber-600 text-white text-sm font-bold"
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
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    await clearCachedSessionMeta();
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

  return (
    <div className="min-h-screen flex flex-col bg-[#F3F4F6] text-slate-900">
      {/* Impersonation Banner */}
      {isImpersonating && (
        <div className="no-print bg-amber-400 text-slate-950 px-3 py-1.5 text-xs font-extrabold flex items-center justify-between border-b border-amber-500">
          <div className="flex items-center gap-2">
            <Eye className="w-4 h-4" />
            <span>وضع معاينة الصلاحيات: أنت تشاهد النظام الآن بحساب «{effectiveUser.displayName}»</span>
          </div>
          <button
            onClick={() => void stopImpersonating()}
            className="bg-slate-900 text-white px-2.5 py-1 rounded-[2px] text-[11px] hover:bg-slate-800"
          >
            الرجوع لحساب المدير ({realUser?.displayName})
          </button>
        </div>
      )}

      {/* Offline / Queue Top Banner */}
      {(isOffline || offlineQueue.length > 0 || offlineSyncMsg) && (
        <div
          className={`no-print px-3 py-1 text-[11px] font-bold flex flex-wrap items-center justify-between gap-2 ${
            isOffline
              ? "bg-amber-600 text-white"
              : offlineQueue.length > 0
                ? "bg-indigo-700 text-white"
                : "bg-[#19B250] text-white"
          }`}
        >
          <div className="flex items-center gap-2">
            {isOffline ? <WifiOff className="w-3.5 h-3.5" /> : <UploadCloud className="w-3.5 h-3.5" />}
            <span>
              {isOffline
                ? `وضع الأوفلاين نشط (الإنترنت مفصول) — البيع يُحفظ محلياً${boundFolderName ? ` + في مجلد ${boundFolderName}` : ""}`
                : offlineQueue.length > 0
                  ? `لديك ${offlineQueue.length} عملية مسجلة أوفلاين جاهزة للرفع للسيرفر`
                  : offlineSyncMsg}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {!isOffline && offlineQueue.length > 0 && (
              <button
                onClick={() => void syncOfflineNow(true)}
                disabled={offlineSyncing}
                className="px-2.5 py-0.5 rounded-[2px] bg-white text-indigo-800 font-extrabold text-[11px] hover:bg-slate-100"
              >
                {offlineSyncing ? "جاري الرفع..." : "مزامنة ورفع الآن"}
              </button>
            )}
            <button
              onClick={() => setOfflineModalOpen(true)}
              className="px-2 py-0.5 rounded-[2px] bg-black/20 hover:bg-black/30 text-[11px]"
            >
              تفاصيل الأوفلاين ({offlineQueue.length})
            </button>
          </div>
        </div>
      )}

      {/* Sahl Window Chrome & Horizontal Navigation */}
      <header ref={menuContainerRef} className="no-print sticky top-0 z-30 bg-white">
        {/* Row 0: Classic Desktop Title Bar (matching Sahl window header) */}
        <div className="flex items-center justify-between px-3 h-8 border-b border-[#E2E5EB] bg-white text-[11px]">
          <div className="flex items-center gap-2 min-w-0">
            <button
              onClick={() => setSidebarOpen((v) => !v)}
              className="lg:hidden p-1 rounded hover:bg-slate-100 text-slate-700"
              aria-label="القائمة"
            >
              {sidebarOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
            <Link href="/" className="flex items-center gap-1.5 shrink-0">
              <span className="w-5 h-5 rounded-[2px] bg-[#19B250] text-white font-black text-[10px] flex items-center justify-center">
                S
              </span>
            </Link>
            <div className="truncate font-bold text-slate-700">
              <span>سهل السحابي لإدارة الأعمال</span>
              <span className="mx-1.5 text-slate-300 hidden sm:inline">||</span>
              <span className="hidden sm:inline text-slate-600">
                الشركة : <strong className="text-slate-900">{appSettings?.businessName || "JOE-STORE"}</strong>
              </span>
              <span className="mx-1.5 text-slate-300 hidden md:inline">||</span>
              <span className="hidden md:inline text-slate-600">
                المستخدم : <strong className="text-[#169F47]">{effectiveUser.displayName}</strong>
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              onClick={() => setOfflineModalOpen(true)}
              title="حالة الاتصال والأوفلاين وربط مجلد الجهاز"
              className={`flex items-center gap-1 px-2 py-0.5 rounded-[2px] text-[10px] font-extrabold border ${
                isOffline
                  ? "bg-amber-50 border-amber-300 text-amber-800"
                  : offlineQueue.length > 0
                    ? "bg-indigo-50 border-indigo-300 text-indigo-800"
                    : "bg-[#ECFAEE] border-[#A7E3B5] text-[#12823A]"
              }`}
            >
              {isOffline ? <WifiOff className="w-3 h-3" /> : <Wifi className="w-3 h-3" />}
              <span className="hidden sm:inline">
                {isOffline ? "أوفلاين" : offlineQueue.length > 0 ? `معلق (${offlineQueue.length})` : "متصل"}
              </span>
            </button>

            <button
              onClick={toggleShellMode}
              title={shellMode === "sahl_tabs" ? "تبديل إلى القائمة الجانبية" : "تبديل إلى شريط وتبويبات سهل"}
              className="hidden lg:flex items-center gap-1 px-2 py-0.5 rounded-[2px] border border-[#D4D8DF] bg-[#F5F6F8] hover:bg-[#E7EAEE] text-[10px] font-bold text-slate-700"
            >
              {shellMode === "sahl_tabs" ? <PanelRight className="w-3 h-3" /> : <AppWindow className="w-3 h-3" />}
              <span>{shellMode === "sahl_tabs" ? "قائمة جانبية" : "واجهة سهل"}</span>
            </button>

            <button
              onClick={() => void refreshSessionAndData(true)}
              title="تحديث البيانات من السحابة"
              className="p-1 rounded-[2px] text-slate-600 hover:bg-slate-100 hover:text-[#19B250]"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>

            <button
              onClick={() => setLocked(true)}
              title="قفل الشاشة (Lock)"
              className="p-1 rounded-[2px] text-slate-600 hover:bg-slate-100 hover:text-amber-700"
            >
              <Lock className="w-3.5 h-3.5" />
            </button>

            <button
              onClick={() => {
                setSwitchUsername(switchableUsers[0]?.username || "");
                setSwitchModalOpen(true);
              }}
              className="flex items-center gap-1 px-2 py-0.5 rounded-[2px] bg-[#EAECEF] hover:bg-[#DFE3E8] border border-[#D4D8DF] text-[10px] font-bold text-slate-800"
              title="تغيير المستخدم (Switch User)"
            >
              <UserCheck className="w-3 h-3 text-[#19B250]" />
              <span className="max-w-[90px] truncate">{effectiveUser.displayName}</span>
            </button>

            <button
              onClick={() => void handleLogout()}
              title="تسجيل الخروج"
              className="p-1 rounded-[2px] text-red-600 hover:bg-red-50"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Row 1: Sahl Top Horizontal Menu Strip (Desktop in sahl_tabs mode) */}
        {shellMode === "sahl_tabs" && (
          <nav className="hidden lg:flex items-center gap-1 px-3 h-8 bg-[#F4F5F7] border-b border-[#D5D9DF] text-[12px] font-bold text-slate-800">
            {SAHL_TOP_MENUS.map((menu) => {
              if (menu.directHref && menu.directKey) {
                if (!canPage(menu.directKey)) return null;
                const isActive =
                  menu.directHref === "/" ? pathname === "/" : pathname.startsWith(menu.directHref);
                return (
                  <Link
                    key={menu.id}
                    href={menu.directHref}
                    onClick={() => setOpenMenuId(null)}
                    className={`px-2.5 py-1 rounded-[2px] transition ${
                      isActive ? "bg-[#E2E6EC] text-[#158A3E]" : "hover:bg-[#E5E8ED] text-slate-800"
                    }`}
                  >
                    {menu.label}
                  </Link>
                );
              }

              const childNavs = (menu.children || [])
                .map((ck) => visibleNav.find((n) => n.key === ck))
                .filter(Boolean) as NavItem[];

              if (childNavs.length === 0 && menu.id !== "app") return null;
              const isOpen = openMenuId === menu.id;
              const hasActiveChild = childNavs.some((c) =>
                c.href === "/" ? pathname === "/" : pathname.startsWith(c.href)
              );

              return (
                <div key={menu.id} className="relative">
                  <button
                    type="button"
                    onClick={() => setOpenMenuId(isOpen ? null : menu.id)}
                    className={`flex items-center gap-1 px-2.5 py-1 rounded-[2px] transition ${
                      isOpen || hasActiveChild
                        ? "bg-[#E2E6EC] text-[#158A3E]"
                        : "hover:bg-[#E5E8ED] text-slate-800"
                    }`}
                  >
                    <span>{menu.label}</span>
                    <ChevronDown className="w-3 h-3 text-slate-500" />
                  </button>

                  {isOpen && (
                    <div className="absolute right-0 top-full mt-0.5 w-56 bg-white border border-[#C6CCD6] shadow-lg rounded-[3px] py-1 z-50">
                      {childNavs.map((c) => (
                        <Link
                          key={c.key}
                          href={c.href}
                          onClick={() => setOpenMenuId(null)}
                          className={`flex items-center gap-2 px-3 py-1.5 text-xs font-bold hover:bg-[#EAF8EF] ${
                            (c.href === "/" ? pathname === "/" : pathname.startsWith(c.href))
                              ? "text-[#169F47] bg-[#F2FBF5]"
                              : "text-slate-700"
                          }`}
                        >
                          <span className="text-[#19B250]">{c.icon}</span>
                          <span>{c.label}</span>
                        </Link>
                      ))}
                      {(menu.extraLinks || [])
                        .filter((xl) => canPage(xl.key) && (!xl.flag || isFlag(xl.flag)))
                        .map((xl) => (
                          <Link
                            key={xl.href}
                            href={xl.href}
                            onClick={() => setOpenMenuId(null)}
                            className="flex items-center gap-2 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-[#EAF8EF] border-t border-slate-100"
                          >
                            <span className="w-1.5 h-1.5 rounded-full bg-[#00A8E8]" />
                            <span>{xl.label}</span>
                          </Link>
                        ))}
                      {menu.id === "app" && (
                        <>
                          <div className="border-t my-1 border-slate-200" />
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenuId(null);
                              setOfflineModalOpen(true);
                            }}
                            className="w-full text-right flex items-center gap-2 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-[#EAF8EF]"
                          >
                            <Wifi className="w-4 h-4 text-[#26A9E0]" />
                            <span>إدارة العمل الأوفلاين والمجلد</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenuId(null);
                              setSwitchUsername(switchableUsers[0]?.username || "");
                              setSwitchModalOpen(true);
                            }}
                            className="w-full text-right flex items-center gap-2 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-[#EAF8EF]"
                          >
                            <UserCheck className="w-4 h-4 text-slate-600" />
                            <span>تبديل المستخدم السريع</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenuId(null);
                              setLocked(true);
                            }}
                            className="w-full text-right flex items-center gap-2 px-3 py-1.5 text-xs font-bold text-amber-700 hover:bg-amber-50"
                          >
                            <Lock className="w-4 h-4" />
                            <span>قفل الشاشة الآن</span>
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </nav>
        )}

        {/* Row 2: Sahl MDI Open Tabs Strip ("ابدأ مع سهل" | "البضاعة ×" | "بيع | جديد ×" | "+") */}
        {shellMode === "sahl_tabs" && (
          <div className="flex items-end gap-1 px-2 pt-1 bg-[#D6DCE4] border-b border-[#BFC6D0] overflow-x-auto text-xs">
            {/* Pinned Home Tab */}
            <Link
              href="/"
              className={`shrink-0 px-4 py-1.5 rounded-t-[4px] border border-b-0 transition flex items-center gap-1.5 ${
                pathname === "/"
                  ? "bg-white border-[#BFC6D0] text-slate-900 font-extrabold"
                  : "bg-[#E7EAEE] border-[#CBD1DA] text-slate-700 font-bold hover:bg-white/80"
              }`}
            >
              <span>ابدأ مع سهل</span>
            </Link>

            {/* Open Screen Tabs */}
            {openTabs.map((tab) => {
              const isActive = pathname === tab.href;
              const themed = TAB_THEME[tab.key];
              const tabClasses = themed
                ? isActive
                  ? `${themed.active} font-extrabold`
                  : `${themed.inactive} font-bold`
                : isActive
                  ? "bg-white border-[#BFC6D0] text-slate-900 font-extrabold border-t-2 border-t-[#1AB353]"
                  : "bg-[#E7EAEE] border-[#CBD1DA] text-slate-700 font-bold hover:bg-white/80";
              return (
                <Link
                  key={tab.href}
                  href={tab.href}
                  className={`shrink-0 pl-2 pr-3 py-1.5 rounded-t-[4px] border border-b-0 transition flex items-center gap-2 min-w-[96px] justify-between ${tabClasses}`}
                >
                  <span className="truncate max-w-[140px]">{tab.tabLabel}</span>
                  <button
                    type="button"
                    onClick={(e) => closeTab(tab.href, e)}
                    title="إغلاق التبويب"
                    className={`p-0.5 rounded-[2px] transition ${
                      isActive && themed && !themed.darkText
                        ? "hover:bg-black/20 text-white"
                        : "hover:bg-slate-300/70 text-slate-500 hover:text-slate-900"
                    }`}
                  >
                    <X className="w-3 h-3" />
                  </button>
                </Link>
              );
            })}

            {/* "+" New Tab Quick Launcher */}
            <div className="relative mb-0.5">
              <button
                type="button"
                onClick={() => setPlusMenuOpen((v) => !v)}
                title="فتح شاشة / تبويب جديد"
                className="w-7 h-6 rounded-t-[3px] bg-[#ECEFF3] hover:bg-white border border-[#BFC6D0] flex items-center justify-center text-slate-700 font-bold"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>

              {plusMenuOpen && (
                <div className="fixed lg:absolute right-4 lg:right-0 top-16 lg:top-full mt-0.5 w-60 bg-white border border-[#C6CCD6] shadow-xl rounded-[3px] py-1 z-50 max-h-96 overflow-y-auto">
                  <div className="px-3 py-1 text-[10px] font-extrabold text-slate-400 border-b">
                    فتح تبويب جديد
                  </div>
                  {visibleNav
                    .filter((n) => n.href !== "/")
                    .map((n) => (
                      <Link
                        key={n.key}
                        href={n.href}
                        onClick={() => setPlusMenuOpen(false)}
                        className={`flex items-center justify-between px-3 py-1.5 text-xs font-bold hover:bg-[#EAF8EF] ${
                          n.key === "pos" ? "text-[#148A3E] bg-[#F1FBF4]" : "text-slate-800"
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <span className="text-[#19B250]">{n.icon}</span>
                          <span>{n.label}</span>
                        </span>
                        {n.key === "pos" && (
                          <span className="text-[10px] px-1.5 py-0.5 bg-[#19B250] text-white rounded-[2px]">سريع</span>
                        )}
                      </Link>
                    ))}
                </div>
              )}
            </div>
          </div>
        )}
      </header>

      <div className="flex flex-1 min-h-0">
        {/* Sidebar: visible when shellMode==="sidebar" OR mobile drawer is toggled open */}
        <aside
          className={`no-print fixed ${
            shellMode === "sidebar" ? "lg:static lg:translate-x-0" : "lg:hidden"
          } inset-y-0 right-0 z-40 w-60 bg-white border-l border-[#D4D8DF] pt-10 lg:pt-2 pb-6 px-2 transition-transform duration-200 overflow-y-auto ${
            sidebarOpen ? "translate-x-0" : "translate-x-full"
          }`}
        >
          <div className="flex items-center justify-between px-2 pb-2 mb-2 border-b lg:hidden">
            <span className="font-extrabold text-xs text-[#169F47]">قائمة نظام سهل</span>
            <button onClick={() => setSidebarOpen(false)} className="p-1 text-slate-500">
              <X className="w-4 h-4" />
            </button>
          </div>
          <nav className="space-y-0.5">
            {visibleNav.map((item) => {
              const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.key}
                  href={item.href}
                  onClick={() => setSidebarOpen(false)}
                  className={`flex items-center gap-2 px-2.5 py-2 rounded-[3px] text-xs font-bold transition ${
                    active
                      ? "bg-[#19B250] text-white"
                      : "text-slate-700 hover:bg-[#EAF8EF] hover:text-[#158A3E]"
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>
        </aside>

        {/* Main Workspace Surface */}
        <main className={`flex-1 overflow-x-hidden ${flushSurface ? "p-0 flex flex-col" : "p-2.5 md:p-3"}`}>{children}</main>
      </div>

      {/* Sahl Signature Yellow Bottom Status Strip */}
      {shellMode === "sahl_tabs" && (
        <footer className="no-print hidden md:flex items-center justify-between px-3 h-7 bg-[#F5CF3B] border-t border-[#D8B41D] text-[11px] font-bold text-slate-900">
          <div className="flex items-center gap-3">
            <span>{appSettings?.businessName || "JOE-STORE"} — نظام سهل السحابي المتزامن</span>
            <span className="text-slate-700">|</span>
            <span>
              {isOffline
                ? "وضع الأوفلاين نشط (حفظ محلي)"
                : offlineQueue.length > 0
                  ? `جاري مزامنة ${offlineQueue.length} عملية...`
                  : "متصل لحظياً مع قاعدة Neon و Joe Store"}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {boundFolderName && (
              <span className="px-2 py-0.5 bg-white/80 border border-amber-500/40 rounded-[2px] text-[10px]">
                مجلد النسخ المحلي: {boundFolderName}
              </span>
            )}
            <Link
              href="/settings"
              className="px-2.5 py-0.5 bg-[#EAECEF] hover:bg-white border border-slate-400/50 rounded-[2px] text-[10px] font-extrabold"
            >
              الإعدادات
            </Link>
          </div>
        </footer>
      )}

      {/* Quick Switch User Modal */}
      {switchModalOpen && (
        <div className="no-print fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-[4px] shadow-xl border border-[#D4D8DF] max-w-sm w-full p-5 space-y-4">
            <div className="flex items-center justify-between border-b pb-2">
              <h3 className="font-extrabold text-sm text-slate-900">تغيير المستخدم السريع</h3>
              <button onClick={() => setSwitchModalOpen(false)} className="text-slate-400 hover:text-slate-600">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleQuickSwitch} className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">اختر المستخدم</label>
                <select
                  value={switchUsername}
                  onChange={(e) => setSwitchUsername(e.target.value)}
                  className="w-full rounded-[3px] border border-[#CBD2DC] px-3 py-2 text-sm"
                >
                  {switchableUsers.map((u) => (
                    <option key={u.id} value={u.username}>
                      {u.displayName} (@{u.username})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">كلمة السر أو رمز PIN</label>
                <input
                  type="password"
                  required
                  value={switchPinOrPass}
                  onChange={(e) => setSwitchPinOrPass(e.target.value)}
                  className="w-full rounded-[3px] border border-[#CBD2DC] px-3 py-2 text-sm"
                  placeholder="أدخل كلمة السر أو PIN"
                />
              </div>
              {switchError && <p className="text-xs text-red-600 font-bold">{switchError}</p>}
              <button type="submit" className="w-full py-2 sahl-btn-green text-sm">
                دخول فوري
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Offline Queue & Local Folder Modal */}
      {offlineModalOpen && (
        <div className="no-print fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-[4px] shadow-2xl border border-[#D4D8DF] max-w-2xl w-full p-4 space-y-3 text-xs max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between border-b pb-2">
              <div className="flex items-center gap-2">
                {isOffline ? <WifiOff className="w-4 h-4 text-amber-600" /> : <Wifi className="w-4 h-4 text-[#19B250]" />}
                <h3 className="font-extrabold text-sm text-slate-900">مركز العمل الأوفلاين والمجلد المحلي</h3>
              </div>
              <button onClick={() => setOfflineModalOpen(false)}><X className="w-4 h-4" /></button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="bg-[#F5F6F8] border border-[#D4D8DF] rounded-[3px] p-3 space-y-2">
                <div className="font-extrabold text-slate-800">حالة التطبيق الأوفلاين (PWA)</div>
                <p className="text-slate-600">
                  الـ Service Worker: <strong className={swReady ? "text-[#169F47]" : "text-amber-700"}>{swReady ? "مثبت ونشط" : "جاري التفعيل"}</strong>
                </p>
                <button
                  disabled={isOffline}
                  onClick={async () => {
                    setWarmMsg("جاري تجهيز وتخزين الشاشات والبيانات محلياً...");
                    const r = await warmOfflineAssets();
                    setWarmMsg(r.ok ? `تم تجهيز شاشات الأوفلاين ونسخ الكتالوج محلياً (${r.count || "مكتمل"}).` : "مفعل في IndexedDB.");
                  }}
                  className="px-3 py-1.5 sahl-btn-green text-xs disabled:opacity-50"
                >
                  تحديث وتجهيز شاشات الأوفلاين الآن
                </button>
                {warmMsg && <p className="text-[#169F47] font-bold">{warmMsg}</p>}
              </div>

              <div className="bg-[#F5F6F8] border border-[#D4D8DF] rounded-[3px] p-3 space-y-2">
                <div className="font-extrabold text-slate-800 flex items-center gap-1.5">
                  <FolderOpen className="w-4 h-4 text-amber-700" />
                  <span>ربط فولدر محلي على الويندوز (اختياري)</span>
                </div>
                <p className="text-slate-600">
                  {boundFolderName
                    ? `مربوط حالياً بمجلد: ${boundFolderName} (يحفظ نسخة JSON لكل عملية أوفلاين)`
                    : folderSupported
                      ? "اربط مجلد على جهازك لتنزل فيه ملفات الفواتير تلقائياً بجانب IndexedDB."
                      : "متصفحك يحفظ في IndexedDB تلقائياً (Chrome/Edge يدعمان اختيار مجلد على القرص)."}
                </p>
                <div className="flex gap-2">
                  {folderSupported && (
                    <button
                      onClick={() => void connectLocalFolder()}
                      className="px-3 py-1.5 sahl-btn-yellow text-xs"
                    >
                      {boundFolderName ? "تغيير الفولدر" : "اختيار فولدر على الجهاز"}
                    </button>
                  )}
                  {boundFolderName && (
                    <button
                      onClick={() => void disconnectLocalFolder()}
                      className="px-3 py-1.5 sahl-tile text-xs"
                    >
                      فصل الفولدر
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between border-t pt-2">
              <h4 className="font-extrabold text-slate-800">العمليات المحفوظة أوفلاين ({offlineQueue.length})</h4>
              {!isOffline && offlineQueue.length > 0 && (
                <button
                  onClick={() => void syncOfflineNow(true)}
                  disabled={offlineSyncing}
                  className="px-3 py-1.5 sahl-btn-green text-xs"
                >
                  {offlineSyncing ? "جاري الرفع..." : "رفع الكل للسيرفر الآن"}
                </button>
              )}
            </div>

            <div className="overflow-y-auto flex-1 space-y-1.5">
              {offlineQueue.length === 0 ? (
                <div className="p-6 text-center text-slate-400">كل العمليات متزامنة — لا توجد عمليات معلقة أوفلاين.</div>
              ) : (
                offlineQueue.map((op) => (
                  <div key={op.clientOpId} className="border border-[#D4D8DF] rounded-[3px] p-2.5 flex items-center justify-between gap-2 bg-[#F9FAFB]">
                    <div className="space-y-0.5">
                      <div className="font-bold text-slate-900">
                        {op.summaryAr}{" "}
                        {op.totalAmount != null && <span className="text-[#169F47]">({fmtCurrency(op.totalAmount)})</span>}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {op.localReceiptNumber} · {fmtDateTime(op.createdAt)} ·{" "}
                        <span className={op.status === "failed" ? "text-red-700 font-bold" : "text-amber-700 font-bold"}>
                          {op.status === "failed" ? `خطأ: ${op.lastError}` : op.status === "syncing" ? "جاري الرفع" : "بانتظار النت"}
                        </span>
                      </div>
                    </div>
                    <button
                      onClick={() => void discardOfflineOp(op.clientOpId)}
                      title="حذف من الطابور المحلي"
                      className="p-1.5 rounded-[2px] text-red-600 hover:bg-red-50"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Auto-Lock Overlay */}
      {isLocked && (
        <div className="no-print fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-[4px] shadow-2xl border border-[#D4D8DF] max-w-sm w-full p-6 text-center space-y-4">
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
                className="w-full rounded-[3px] border border-[#CBD2DC] px-3 py-2 text-sm text-center"
              />
              {unlockError && <p className="text-xs text-red-600 font-bold">{unlockError}</p>}
              <button type="submit" className="w-full py-2 sahl-btn-green text-sm">
                فتح القفل
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
