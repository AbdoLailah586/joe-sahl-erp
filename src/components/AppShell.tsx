"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useErp } from "@/context/ErpContext";
import { clearCachedSessionMeta } from "@/lib/client-cache";
import { DEFAULT_PRINTER_PROFILES, SAHL_TEMPLATES } from "@/lib/sahl-config";
import { SahlMenuModals, type SahlModalId } from "@/components/SahlMenuModals";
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
  PanelRight,
  AppWindow,
  Check,
  ChevronLeft,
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
  { key: "pos", label: "بيع | جديد", tabLabel: "بيع | جديد", href: "/pos", icon: <ShoppingCart className="w-4 h-4" /> },
  { key: "quotes", label: "عرض أسعار", tabLabel: "عرض أسعار", href: "/quotes", icon: <FileSpreadsheet className="w-4 h-4" />, flag: "quotes_and_reservations" },
  { key: "purchases", label: "شراء | جديد", tabLabel: "شراء | جديد", href: "/purchases", icon: <Package className="w-4 h-4" /> },
  { key: "returns", label: "مرتجع", tabLabel: "مرتجع", href: "/returns", icon: <RotateCcw className="w-4 h-4" /> },
  { key: "items", label: "البضاعة", tabLabel: "البضاعة", href: "/items", icon: <Package className="w-4 h-4" /> },
  { key: "pricing", label: "تعديل أسعار البيع", tabLabel: "تعديل الأسعار", href: "/pricing", icon: <Tag className="w-4 h-4" />, flag: "batch_price_editor" },
  { key: "stocktake", label: "جرد المخزن", tabLabel: "جرد المخزن", href: "/stocktake", icon: <ClipboardCheck className="w-4 h-4" /> },
  { key: "accounts", label: "الحسابات", tabLabel: "الحسابات", href: "/accounts", icon: <Users className="w-4 h-4" /> },
  { key: "treasury", label: "الخزينة", tabLabel: "الخزينة", href: "/treasury", icon: <Wallet className="w-4 h-4" /> },
  { key: "invoices", label: "الفواتير", tabLabel: "الفواتير", href: "/invoices", icon: <FileText className="w-4 h-4" /> },
  { key: "reports", label: "تقارير", tabLabel: "تقارير", href: "/reports", icon: <TrendingUp className="w-4 h-4" /> },
  { key: "sales_scan", label: "البائعين والشيفت", tabLabel: "البائعين والشيفت", href: "/sales-scan", icon: <ScanBarcode className="w-4 h-4" /> },
  { key: "missing_items", label: "سجل النواقص", tabLabel: "النواقص", href: "/missing-items", icon: <AlertCircle className="w-4 h-4" />, flag: "missing_items_wishlist" },
  { key: "sync", label: "مزامنة Joe Store", tabLabel: "مزامنة Joe Store", href: "/sync", icon: <RefreshCw className="w-4 h-4" /> },
  { key: "settings", label: "إعداد سهل", tabLabel: "إعداد سهل", href: "/settings", icon: <Settings className="w-4 h-4" /> },
];

type MenuEntry =
  | { type: "divider" }
  | {
      type: "link";
      label: string;
      href: string;
      shortcut?: string;
      disabled?: boolean;
      pageKey?: string;
      flag?: string;
    }
  | {
      type: "action";
      label: string;
      shortcut?: string;
      disabled?: boolean;
      actionId: string;
    }
  | {
      type: "submenu";
      id: string;
      label: string;
    };

interface OpenTab {
  href: string;
  key: string;
  tabLabel: string;
}

const TAB_THEME: Record<string, { active: string; inactive: string; darkText?: boolean }> = {
  pos: { active: "bg-[#00B85C] border-[#009950] text-white", inactive: "bg-[#DFF6E6] border-[#9CD8B0] text-[#0E7433] hover:bg-[#00B85C] hover:text-white" },
  purchases: { active: "bg-[#D94326] border-[#B23220] text-white", inactive: "bg-[#FCE6E2] border-[#EFACA2] text-[#A22918] hover:bg-[#D94326] hover:text-white" },
  quotes: { active: "bg-[#007D75] border-[#00625B] text-white", inactive: "bg-[#DFF3F0] border-[#9CD4CC] text-[#006658] hover:bg-[#007D75] hover:text-white" },
  returns: { active: "bg-[#00A86B] border-[#008354] text-white", inactive: "bg-[#E2F5ED] border-[#A3D9C4] text-[#006B45] hover:bg-[#00A86B] hover:text-white" },
  stocktake: { active: "bg-[#00838F] border-[#00646E] text-white", inactive: "bg-[#E1F3F5] border-[#9CD2D9] text-[#015D69] hover:bg-[#00838F] hover:text-white" },
  treasury: { active: "bg-[#2ECC5E] border-[#21AA4D] text-white", inactive: "bg-[#E5F9EE] border-[#A5E6C2] text-[#158345] hover:bg-[#2ECC5E] hover:text-white" },
  pricing: { active: "bg-[#F5D23B] border-[#D8B41D] text-slate-950", inactive: "bg-[#FEF7D7] border-[#F0D97B] text-amber-950 hover:bg-[#F5D23B]", darkText: true },
};

const TABS_STORAGE_KEY = "sahl_mdi_open_tabs_v1";
const SHELL_MODE_KEY = "sahl_shell_mode_v1";

function SahlTinyIcon() {
  return (
    <span className="w-[18px] h-[18px] rounded-[2px] bg-[#1AB353] text-white flex items-center justify-center shrink-0">
      <svg viewBox="0 0 24 24" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2.4">
        <path d="M3 5h3l2.5 11h10" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="10" cy="19" r="1.4" fill="currentColor" />
        <rect x="11" y="5" width="4" height="4" rx="0.5" />
        <rect x="16" y="5" width="4" height="4" rx="0.5" />
        <rect x="11" y="10" width="4" height="4" rx="0.5" />
        <rect x="16" y="10" width="4" height="4" rx="0.5" />
      </svg>
    </span>
  );
}

export function AppShell({
  pageKey,
  title,
  flushSurface = false,
  hideFooter = false,
  children,
}: {
  pageKey: string;
  title: string;
  flushSurface?: boolean;
  hideFooter?: boolean;
  children: React.ReactNode;
}) {
  const {
    loading,
    effectiveUser,
    realUser,
    isImpersonating,
    appSettings,
    sahlConfig,
    updateSahlConfig,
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
    beep,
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
  const [openSubmenuId, setOpenSubmenuId] = useState<string | null>(null);
  const [plusMenuOpen, setPlusMenuOpen] = useState(false);
  const [openTabs, setOpenTabs] = useState<OpenTab[]>([]);
  const [activeModal, setActiveModal] = useState<SahlModalId>(null);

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

  // Global listener so Home / inner screens can open any Sahl menu modal
  useEffect(() => {
    function onOpenModal(ev: Event) {
      const id = (ev as CustomEvent<SahlModalId>).detail;
      if (id) setActiveModal(id);
    }
    window.addEventListener("sahl-open-modal", onOpenModal);
    return () => window.removeEventListener("sahl-open-modal", onOpenModal);
  }, []);

  // Global Sahl keyboard shortcuts: Ctrl+B (Backup), Ctrl+L (Lock), F1 (About)
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "F1") {
        e.preventDefault();
        setActiveModal("about");
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b") {
        e.preventDefault();
        setActiveModal("backup");
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "l") {
        e.preventDefault();
        setLocked(true);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setLocked]);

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
      if (!stored.some((t) => t.href === activeHref)) {
        stored = [...stored.slice(-7), { href: activeHref, key: pageKey, tabLabel: label }];
      }
    }
    setOpenTabs(stored);
    try {
      sessionStorage.setItem(TABS_STORAGE_KEY, JSON.stringify(stored));
    } catch {
      // ignore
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
        setOpenSubmenuId(null);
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

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    await clearCachedSessionMeta();
    router.push("/login");
    router.refresh();
  }

  function runMenuAction(actionId: string) {
    setOpenMenuId(null);
    setOpenSubmenuId(null);
    if (actionId === "lock") {
      setLocked(true);
    } else if (actionId === "logout") {
      void handleLogout();
    } else if (actionId === "offline") {
      setOfflineModalOpen(true);
    } else {
      setActiveModal(actionId as SahlModalId);
    }
  }

  // Exact 9 Sahl v17.03 Top Menus matching Images 1-8!
  const TOP_MENUS: { id: string; label: string; directModal?: SahlModalId; items?: MenuEntry[] }[] = [
    {
      id: "app",
      label: "برنامج سهل",
      items: [
        { type: "link", label: "إعداد سهل", href: "/settings?tab=business", pageKey: "settings" },
        { type: "action", label: "إعداد الباركود", actionId: "barcode_setup" },
        { type: "link", label: "إعداد المستخدم", href: "/settings?tab=user_prefs", pageKey: "settings" },
        { type: "action", label: "عمل نسخة احتياطية", shortcut: "Ctrl+B", actionId: "backup" },
        { type: "action", label: "إسترجاع نسخة احتياطية", actionId: "restore" },
        { type: "divider" },
        { type: "action", label: "تصميم نماذج الطباعة", actionId: "template_designer" },
        { type: "submenu", id: "sale_templates", label: "تغيير نموذج طباعة فاتورة المبيعات" },
        { type: "submenu", id: "default_printer", label: "تغيير الطابعة الإفتراضية" },
        { type: "submenu", id: "print_options", label: "خيارات الطباعة" },
        { type: "divider" },
        { type: "submenu", id: "import_data", label: "استيراد بيانات" },
        { type: "action", label: "تحديث البرنامج عبر الإنترنت", actionId: "update_check" },
        { type: "action", label: "سرعة الإتصال بالسيرفر", actionId: "speed_test" },
        { type: "action", label: "وظائف أخرى", actionId: "other_tools" },
        { type: "divider" },
        { type: "action", label: "قفل المستخدم", shortcut: "Ctrl+L", actionId: "lock" },
        { type: "action", label: "خروج", actionId: "logout" },
      ],
    },
    {
      id: "items",
      label: "البضاعة",
      items: [
        { type: "link", label: "البضاعة", href: "/items", pageKey: "items" },
        { type: "divider" },
        { type: "link", label: "استعلام عن صنف", href: "/items?modal=inquiry", pageKey: "items" },
        { type: "divider" },
        { type: "link", label: "تقرير حركة الصنف", href: "/items?action=movement", pageKey: "items" },
        { type: "link", label: "تقرير بضاعة مخزن", href: "/reports?tab=inventory_value", pageKey: "reports" },
        { type: "link", label: "تقرير حركة مخزن", href: "/stocktake?tab=ledger", pageKey: "stocktake" },
        { type: "link", label: "عرض الأصناف التي تجاوزت أقل كمية فقط", href: "/items?filter=low_stock", pageKey: "items" },
        { type: "link", label: "بحث عن رقم سيريال", href: "/items?modal=serial", pageKey: "items" },
        { type: "link", label: "تقرير انتهاء صلاحية الأصناف", href: "/items?modal=validity", pageKey: "items" },
      ],
    },
    {
      id: "accounts",
      label: "الحسابات",
      items: [
        { type: "link", label: "الحسابات", href: "/accounts", pageKey: "accounts" },
        { type: "divider" },
        { type: "link", label: "كشف حساب", href: "/accounts?view=statement", pageKey: "accounts" },
        { type: "link", label: "كشف حساب بالأصناف", href: "/accounts?view=statement_items", pageKey: "accounts" },
        { type: "link", label: "متابعة سداد الشيكات والأقساط", href: "/accounts?view=checks", pageKey: "accounts" },
        { type: "link", label: "متابعة سداد الفواتير الآجلة", href: "/accounts?view=credit", pageKey: "accounts" },
      ],
    },
    {
      id: "treasury",
      label: "الخزينة",
      items: [
        { type: "link", label: "الخزينة", href: "/treasury", pageKey: "treasury" },
        { type: "divider" },
        { type: "link", label: "قبض", href: "/treasury?new=receipt", pageKey: "treasury" },
        { type: "link", label: "صرف", href: "/treasury?new=expense", pageKey: "treasury" },
        { type: "link", label: "إدخال حركة الخزينة اليومية", href: "/treasury?view=daily_entry", pageKey: "treasury" },
        { type: "link", label: "تحويل من خزينة لأخرى", href: "/treasury?view=transfer", pageKey: "treasury" },
        { type: "divider" },
        { type: "link", label: "مقبوضات", href: "/treasury?filter=receipt", pageKey: "treasury" },
        { type: "link", label: "مصروفات", href: "/treasury?filter=payment", pageKey: "treasury" },
        { type: "divider" },
        { type: "link", label: "تحليل المصروفات", href: "/treasury?analysis=payment", pageKey: "treasury" },
        { type: "link", label: "تحليل المقبوضات", href: "/treasury?analysis=receipt", pageKey: "treasury" },
      ],
    },
    {
      id: "invoices",
      label: "الفواتير",
      items: [
        { type: "link", label: "بيع", href: "/pos", pageKey: "pos" },
        { type: "link", label: "مرتجع بيع", href: "/returns?mode=sale_return", pageKey: "returns" },
        { type: "link", label: "عرض أسعار", href: "/quotes", pageKey: "quotes", flag: "quotes_and_reservations" },
        { type: "divider" },
        { type: "link", label: "شراء", href: "/purchases", pageKey: "purchases" },
        { type: "link", label: "مرتجع شراء", href: "/returns?mode=purchase_return", pageKey: "returns" },
        { type: "divider" },
        { type: "link", label: "قبض", href: "/treasury?new=receipt", pageKey: "treasury" },
        { type: "link", label: "صرف", href: "/treasury?new=expense", pageKey: "treasury" },
        { type: "divider" },
        { type: "link", label: "جرد مخزن", href: "/stocktake", pageKey: "stocktake" },
        { type: "link", label: "تحويل لمخزن", href: "/stocktake?tab=transfer", pageKey: "stocktake" },
        { type: "link", label: "تسوية مخزن", href: "/stocktake?tab=adjust", pageKey: "stocktake" },
        { type: "divider" },
        { type: "link", label: "متابعة فواتير البيع", href: "/invoices?tab=sale", pageKey: "invoices" },
        { type: "action", label: "إرسال الفواتير الإلكترونية", actionId: "einvoice", disabled: !sahlConfig.eInvoiceEnabled },
      ],
    },
    {
      id: "reports",
      label: "تقارير",
      items: [
        { type: "link", label: "الحركة اليومية", href: "/reports?tab=daily", pageKey: "reports" },
        { type: "divider" },
        { type: "link", label: "تقرير تحليل المبيعات", href: "/reports?tab=sales_analysis", pageKey: "reports" },
        { type: "link", label: "تقرير تحليل المشتريات", href: "/reports?tab=purchase_analysis", pageKey: "reports" },
        { type: "divider" },
        { type: "link", label: "تقرير الضريبة", href: "/reports?tab=tax", pageKey: "reports", disabled: !appSettings?.taxEnabled },
        { type: "link", label: "الأرباح والخسائر", href: "/reports?tab=pnl", pageKey: "reports" },
      ],
    },
    {
      id: "help",
      label: "مساعدة",
      items: [
        { type: "action", label: "تعلم استخدام سهل", actionId: "tour" },
        { type: "divider" },
        { type: "action", label: "موقع البرنامج على الإنترنت", actionId: "about" },
        { type: "action", label: "اتصل بنا / أرسل اقتراحاتك", actionId: "support" },
        { type: "action", label: "موقع الشركة على الإنترنت", actionId: "support" },
        { type: "divider" },
        { type: "action", label: "حول البرنامج", shortcut: "F1", actionId: "about" },
      ],
    },
    { id: "support", label: "خدمة العملاء", directModal: "support" },
    { id: "subscription", label: "اشتراكي", directModal: "subscription" },
  ];

  function renderSubmenu(subId: string) {
    if (subId === "sale_templates") {
      return (
        <div className="w-64 bg-white border border-[#BFC5CE] shadow-xl py-1 max-h-96 overflow-y-auto">
          {SAHL_TEMPLATES.sale.map((tpl) => {
            const active = sahlConfig.templateDefaults.sale === tpl.id;
            return (
              <button
                key={tpl.id}
                type="button"
                onClick={async () => {
                  await updateSahlConfig({ templateDefaults: { ...sahlConfig.templateDefaults, sale: tpl.id } });
                  beep("click");
                  setOpenMenuId(null);
                  setOpenSubmenuId(null);
                }}
                className={`w-full px-3 py-1.5 text-right text-[12px] flex items-center justify-between hover:bg-[#EAF5FF] ${
                  active ? "font-extrabold text-[#003B66] bg-[#F0F7FF]" : "text-slate-800"
                }`}
              >
                <span>{tpl.labelAr}</span>
                {active && <Check className="w-3.5 h-3.5 text-[#1AB353]" />}
              </button>
            );
          })}
        </div>
      );
    }

    if (subId === "default_printer") {
      return (
        <div className="w-64 bg-white border border-[#BFC5CE] shadow-xl py-1">
          {DEFAULT_PRINTER_PROFILES.map((p) => {
            const active = sahlConfig.defaultPrinter === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={async () => {
                  await updateSahlConfig({ defaultPrinter: p.id });
                  beep("click");
                  setOpenMenuId(null);
                  setOpenSubmenuId(null);
                }}
                className={`w-full px-3 py-1.5 text-right text-[12px] flex items-center justify-between hover:bg-[#EAF5FF] ${
                  active ? "font-extrabold text-[#003B66] bg-[#F0F7FF]" : "text-slate-800"
                }`}
              >
                <span>{p.labelAr}</span>
                {active && <Check className="w-3.5 h-3.5 text-[#1AB353]" />}
              </button>
            );
          })}
        </div>
      );
    }

    if (subId === "print_options") {
      const quickOpts: { k: keyof typeof sahlConfig.printOptions; l: string }[] = [
        { k: "previewBeforePrint", l: "معاينة قبل الطباعة" },
        { k: "autoPrintOnSave", l: "طباعة مباشرة بعد الحفظ" },
        { k: "askBeforePrint", l: "السؤال قبل الطباعة عند الحفظ" },
        { k: "showLogo", l: "إظهار اللوجو في الفاتورة" },
        { k: "showPrevBalance", l: "إظهار الرصيد السابق والحالي" },
        { k: "showBarcodeQr", l: "إظهار الباركود / QR" },
        { k: "priceIncludesTax", l: "السعر شامل الضريبة" },
      ];
      return (
        <div className="w-60 bg-white border border-[#BFC5CE] shadow-xl py-1">
          {quickOpts.map((qo) => {
            const checked = Boolean(sahlConfig.printOptions[qo.k]);
            return (
              <button
                key={qo.k}
                type="button"
                onClick={async () => {
                  await updateSahlConfig({ printOptions: { ...sahlConfig.printOptions, [qo.k]: !checked } });
                  beep("click");
                }}
                className="w-full px-3 py-1.5 text-right text-[12px] flex items-center justify-between hover:bg-[#EAF5FF] text-slate-800"
              >
                <span>{qo.l}</span>
                {checked && <Check className="w-3.5 h-3.5 text-[#1AB353]" />}
              </button>
            );
          })}
          <div className="border-t border-slate-200 my-1" />
          <button
            type="button"
            onClick={() => runMenuAction("print_options")}
            className="w-full px-3 py-1.5 text-right text-[12px] font-extrabold text-[#003B66] hover:bg-[#EAF5FF]"
          >
            فتح كل خيارات الطباعة...
          </button>
        </div>
      );
    }

    if (subId === "import_data") {
      return (
        <div className="w-56 bg-white border border-[#BFC5CE] shadow-xl py-1">
          <button type="button" onClick={() => runMenuAction("import_items")} className="w-full px-3 py-1.5 text-right text-[12px] hover:bg-[#EAF5FF] text-slate-800">
            استيراد الأصناف من Excel
          </button>
          <button type="button" onClick={() => runMenuAction("import_accounts")} className="w-full px-3 py-1.5 text-right text-[12px] hover:bg-[#EAF5FF] text-slate-800">
            استيراد الحسابات من Excel
          </button>
          <button type="button" onClick={() => runMenuAction("import_opening")} className="w-full px-3 py-1.5 text-right text-[12px] hover:bg-[#EAF5FF] text-slate-800">
            استيراد رصيد أول المدة
          </button>
        </div>
      );
    }

    return null;
  }

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F3F4F6]">
        <div className="bg-white px-8 py-6 rounded-[4px] border border-[#D5D9E0] shadow-xs text-center">
          <div className="w-8 h-8 border-4 border-[#19B250] border-t-transparent rounded-full animate-spin mx-auto mb-3" />
          <p className="text-slate-800 font-bold text-sm">جاري تحميل سهل لإدارة الأعمال...</p>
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
          <Link href="/login" className="inline-flex items-center justify-center w-full py-2.5 px-4 rounded-[3px] sahl-btn-green text-sm">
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
            <Link href="/" className="px-4 py-2 rounded-[3px] bg-slate-900 text-white text-sm font-bold">العودة للرئيسية</Link>
            {isImpersonating && (
              <button onClick={() => void stopImpersonating()} className="px-4 py-2 rounded-[3px] bg-amber-600 text-white text-sm font-bold">
                إنهاء معاينة الصلاحيات
              </button>
            )}
          </div>
        </div>
      </div>
    );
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
        <div className="no-print bg-amber-400 text-slate-950 px-3 py-1 text-xs font-extrabold flex items-center justify-between border-b border-amber-500">
          <div className="flex items-center gap-2">
            <Eye className="w-4 h-4" />
            <span>وضع معاينة الصلاحيات: أنت تشاهد النظام الآن بحساب «{effectiveUser.displayName}»</span>
          </div>
          <button onClick={() => void stopImpersonating()} className="bg-slate-900 text-white px-2.5 py-0.5 rounded-[2px] text-[11px]">
            الرجوع لحساب المدير ({realUser?.displayName})
          </button>
        </div>
      )}

      {/* Offline / Queue Top Banner */}
      {(isOffline || offlineQueue.length > 0 || offlineSyncMsg) && (
        <div
          className={`no-print px-3 py-1 text-[11px] font-bold flex flex-wrap items-center justify-between gap-2 ${
            isOffline ? "bg-amber-600 text-white" : offlineQueue.length > 0 ? "bg-indigo-700 text-white" : "bg-[#19B250] text-white"
          }`}
        >
          <div className="flex items-center gap-2">
            {isOffline ? <WifiOff className="w-3.5 h-3.5" /> : <UploadCloud className="w-3.5 h-3.5" />}
            <span>
              {isOffline
                ? `وضع الأوفلاين نشط — البيع يُحفظ محلياً${boundFolderName ? ` + مجلد ${boundFolderName}` : ""}`
                : offlineQueue.length > 0
                  ? `لديك ${offlineQueue.length} عملية مسجلة أوفلاين جاهزة للرفع للسيرفر`
                  : offlineSyncMsg}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {!isOffline && offlineQueue.length > 0 && (
              <button onClick={() => void syncOfflineNow(true)} disabled={offlineSyncing} className="px-2.5 py-0.5 rounded-[2px] bg-white text-indigo-800 font-extrabold text-[11px]">
                {offlineSyncing ? "جاري الرفع..." : "مزامنة الآن"}
              </button>
            )}
            <button onClick={() => setOfflineModalOpen(true)} className="px-2 py-0.5 rounded-[2px] bg-black/20 text-[11px]">
              تفاصيل الأوفلاين ({offlineQueue.length})
            </button>
          </div>
        </div>
      )}

      {/* EXACT SAHL v17.03 WINDOW CHROME & 9 TOP MENUS */}
      <header ref={menuContainerRef} className="no-print sticky top-0 z-30 bg-[#F3F3F3]">
        {/* Row 0: Window Title Bar matching real Sahl (Right-to-Left: Icon | User ▼ Company ▼ App Name) */}
        <div className="flex items-center justify-between px-2.5 h-7 bg-[#F3F3F3] text-[11px] text-slate-800 select-none">
          <div className="flex items-center gap-1.5 min-w-0">
            <button onClick={() => setSidebarOpen((v) => !v)} className="sm:hidden p-0.5 rounded hover:bg-slate-200" aria-label="القائمة">
              {sidebarOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
            <Link href="/" className="flex items-center gap-1.5 shrink-0">
              <SahlTinyIcon />
            </Link>
            <div className="truncate font-semibold flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setSwitchUsername(switchableUsers[0]?.username || "");
                  setSwitchModalOpen(true);
                }}
                className="hover:underline font-bold"
                title="تبديل المستخدم"
              >
                {effectiveUser.displayName}
              </button>
              <span className="text-[9px] text-slate-500">▼</span>
              <span className="hidden sm:inline">شركة : {appSettings?.businessName || "like sahl"}</span>
              <span className="text-[9px] text-slate-500 hidden md:inline">▼</span>
              <span className="hidden md:inline text-slate-700">سهل لإدارة الأعمال</span>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setOfflineModalOpen(true)}
              title="حالة الاتصال والأوفلاين"
              className={`flex items-center gap-1 px-1.5 py-0.5 rounded-[2px] text-[10px] font-bold ${
                isOffline ? "text-amber-800 bg-amber-100" : offlineQueue.length > 0 ? "text-indigo-800 bg-indigo-100" : "text-[#15803D] hover:bg-slate-200"
              }`}
            >
              {isOffline ? <WifiOff className="w-3 h-3" /> : <Wifi className="w-3 h-3" />}
            </button>
            <button
              type="button"
              onClick={toggleShellMode}
              title={shellMode === "sahl_tabs" ? "تبديل إلى القائمة الجانبية" : "تبديل إلى واجهة سهل"}
              className="hidden sm:flex items-center p-1 rounded-[2px] hover:bg-slate-200 text-slate-600"
            >
              {shellMode === "sahl_tabs" ? <PanelRight className="w-3.5 h-3.5" /> : <AppWindow className="w-3.5 h-3.5" />}
            </button>
            <button type="button" onClick={() => void refreshSessionAndData(true)} title="تحديث البيانات" className="p-1 rounded-[2px] text-slate-600 hover:bg-slate-200">
              <RefreshCw className="w-3 h-3" />
            </button>
            <button type="button" onClick={() => setLocked(true)} title="قفل المستخدم (Ctrl+L)" className="p-1 rounded-[2px] text-slate-600 hover:bg-slate-200">
              <Lock className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => {
                setSwitchUsername(switchableUsers[0]?.username || "");
                setSwitchModalOpen(true);
              }}
              title="تغيير المستخدم"
              className="p-1 rounded-[2px] text-slate-600 hover:bg-slate-200"
            >
              <UserCheck className="w-3.5 h-3.5" />
            </button>
            <button type="button" onClick={() => void handleLogout()} title="خروج" className="p-1 rounded-[2px] text-slate-600 hover:bg-red-100 hover:text-red-700">
              <LogOut className="w-3 h-3" />
            </button>
          </div>
        </div>

        {/* Row 1: Exact 9 Real Sahl Top Horizontal Menus (Images 1–8) */}
        {shellMode === "sahl_tabs" && (
          <nav className="hidden sm:flex flex-wrap items-center gap-0.5 px-1.5 min-h-[28px] bg-[#F3F3F3] text-[12px] font-normal text-slate-900">
            {TOP_MENUS.map((menu) => {
              if (menu.directModal) {
                return (
                  <button
                    key={menu.id}
                    type="button"
                    onClick={() => {
                      setOpenMenuId(null);
                      setOpenSubmenuId(null);
                      setActiveModal(menu.directModal!);
                    }}
                    className="px-2.5 h-6 hover:bg-[#DCEBFC] hover:outline hover:outline-1 hover:outline-[#9AC2EA] transition whitespace-nowrap"
                  >
                    {menu.label}
                  </button>
                );
              }

              const isOpen = openMenuId === menu.id;
              return (
                <div key={menu.id} className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenuId(isOpen ? null : menu.id);
                      setOpenSubmenuId(null);
                    }}
                    onMouseEnter={() => {
                      if (openMenuId && openMenuId !== menu.id) {
                        setOpenMenuId(menu.id);
                        setOpenSubmenuId(null);
                      }
                    }}
                    className={`px-2.5 h-6 whitespace-nowrap transition ${
                      isOpen
                        ? "bg-[#DCEBFC] outline outline-1 outline-[#9AC2EA]"
                        : "hover:bg-[#DCEBFC] hover:outline hover:outline-1 hover:outline-[#9AC2EA]"
                    }`}
                  >
                    {menu.label}
                  </button>

                  {isOpen && menu.items && (
                    <div className="absolute right-0 top-full w-64 bg-[#FFFFFF] border border-[#BFC5CE] shadow-[2px_4px_12px_rgba(0,0,0,0.18)] py-1 z-50 text-[12px]">
                      {menu.items.map((entry, idx) => {
                        if (entry.type === "divider") {
                          return <div key={`div-${idx}`} className="border-t border-[#E2E5EB] my-1 mx-1.5" />;
                        }
                        if (entry.type === "submenu") {
                          const subOpen = openSubmenuId === entry.id;
                          return (
                            <div
                              key={entry.id}
                              className="relative"
                              onMouseEnter={() => setOpenSubmenuId(entry.id)}
                            >
                              <button
                                type="button"
                                onClick={() => setOpenSubmenuId(subOpen ? null : entry.id)}
                                className={`w-full px-3 py-1.5 text-right flex items-center justify-between transition ${
                                  subOpen ? "bg-[#EAF5FF]" : "hover:bg-[#EAF5FF]"
                                }`}
                              >
                                <span className="text-slate-900">{entry.label}</span>
                                <ChevronLeft className="w-3.5 h-3.5 text-slate-600" />
                              </button>
                              {subOpen && (
                                <div className="absolute right-full top-0 z-50">
                                  {renderSubmenu(entry.id)}
                                </div>
                              )}
                            </div>
                          );
                        }
                        if (entry.type === "action") {
                          return (
                            <button
                              key={`${entry.actionId}-${idx}`}
                              type="button"
                              onMouseEnter={() => setOpenSubmenuId(null)}
                              onClick={() => runMenuAction(entry.actionId)}
                              className={`w-full px-3 py-1.5 text-right flex items-center justify-between transition ${
                                entry.disabled
                                  ? "text-slate-400 hover:bg-slate-50"
                                  : "text-slate-900 hover:bg-[#EAF5FF]"
                              }`}
                            >
                              <span>{entry.label}</span>
                              {entry.shortcut && (
                                <span className="text-[11px] font-mono text-slate-500">{entry.shortcut}</span>
                              )}
                            </button>
                          );
                        }
                        // link
                        const allowed =
                          (!entry.pageKey || canPage(entry.pageKey)) &&
                          (!entry.flag || isFlag(entry.flag)) &&
                          !entry.disabled;
                        if (!allowed) {
                          return (
                            <div
                              key={`${entry.href}-${idx}`}
                              onMouseEnter={() => setOpenSubmenuId(null)}
                              className="w-full px-3 py-1.5 text-right text-slate-400 cursor-not-allowed flex items-center justify-between"
                            >
                              <span>{entry.label}</span>
                              {entry.shortcut && <span className="text-[11px] font-mono">{entry.shortcut}</span>}
                            </div>
                          );
                        }
                        return (
                          <Link
                            key={`${entry.href}-${idx}`}
                            href={entry.href}
                            onMouseEnter={() => setOpenSubmenuId(null)}
                            onClick={() => {
                              setOpenMenuId(null);
                              setOpenSubmenuId(null);
                            }}
                            className="w-full px-3 py-1.5 text-right flex items-center justify-between text-slate-900 hover:bg-[#EAF5FF] transition"
                          >
                            <span>{entry.label}</span>
                            {entry.shortcut && (
                              <span className="text-[11px] font-mono text-slate-500">{entry.shortcut}</span>
                            )}
                          </Link>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </nav>
        )}

        {/* Row 2: Clean Sahl MDI Open Tabs Strip ("ابدأ مع سهل" | Open Tabs | "+") */}
        {shellMode === "sahl_tabs" && (
          <div className="flex items-end gap-0.5 px-1 pt-0.5 h-8 bg-[#E4E6EB] border-b border-[#C8CCD4] overflow-x-auto text-[12px]">
            <Link
              href="/"
              className={`shrink-0 px-5 h-[27px] rounded-t-[2px] border border-b-0 flex items-center justify-center transition ${
                pathname === "/"
                  ? "bg-[#FFFFFF] border-[#C8CCD4] text-slate-900 font-semibold"
                  : "bg-[#D9DCE2] border-[#C4C8D0] text-slate-700 hover:bg-white/80"
              }`}
            >
              ابدأ مع سهل
            </Link>

            {openTabs.map((tab) => {
              const isActive = pathname === tab.href;
              const themed = TAB_THEME[tab.key];
              const tabClasses = themed
                ? isActive
                  ? `${themed.active} font-bold`
                  : `${themed.inactive} font-semibold`
                : isActive
                  ? "bg-[#FFFFFF] border-[#C8CCD4] text-slate-900 font-semibold border-t-2 border-t-[#1AB353]"
                  : "bg-[#D9DCE2] border-[#C4C8D0] text-slate-700 hover:bg-white/80";
              return (
                <Link
                  key={tab.href}
                  href={tab.href}
                  className={`shrink-0 pl-1.5 pr-3 h-[27px] rounded-t-[2px] border border-b-0 flex items-center gap-2 min-w-[92px] justify-between transition ${tabClasses}`}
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

            <div className="relative flex items-center pb-0.5 pr-0.5">
              <button
                type="button"
                onClick={() => setPlusMenuOpen((v) => !v)}
                title="فتح تبويب جديد"
                className="w-6 h-6 bg-[#D5D8DE] hover:bg-white border border-[#BFC4CC] flex items-center justify-center text-slate-700"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>

              {plusMenuOpen && (
                <div className="fixed lg:absolute right-4 lg:right-0 top-16 lg:top-full mt-0.5 w-60 bg-white border border-[#BFC5CE] shadow-xl py-1 z-50 max-h-96 overflow-y-auto">
                  <div className="px-3 py-1 text-[10px] font-bold text-slate-400 border-b">فتح شاشة / تبويب جديد</div>
                  {visibleNav
                    .filter((n) => n.href !== "/")
                    .map((n) => (
                      <Link
                        key={n.key}
                        href={n.href}
                        onClick={() => setPlusMenuOpen(false)}
                        className="flex items-center justify-between px-3 py-1.5 text-xs font-semibold hover:bg-[#EAF5FF] text-slate-800"
                      >
                        <span className="flex items-center gap-2">
                          <span className="text-[#1AB353]">{n.icon}</span>
                          <span>{n.label}</span>
                        </span>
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
          className={`no-print fixed ${shellMode === "sidebar" ? "sm:static sm:translate-x-0" : "sm:hidden"} inset-y-0 right-0 z-40 w-60 bg-white border-l border-[#D4D8DF] pt-10 sm:pt-2 pb-6 px-2 transition-transform duration-200 overflow-y-auto ${
            sidebarOpen ? "translate-x-0" : "translate-x-full"
          }`}
        >
          <div className="flex items-center justify-between px-2 pb-2 mb-2 border-b sm:hidden">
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
                    active ? "bg-[#19B250] text-white" : "text-slate-700 hover:bg-[#EAF8EF] hover:text-[#158A3E]"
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

      {/* Yellow Status Strip on inner screens (Home page renders its exact Image-1 footer strip) */}
      {shellMode === "sahl_tabs" && !hideFooter && (
        <footer className="no-print hidden md:flex items-center justify-between px-3 h-7 bg-[#F7D138] border-t border-[#D8B41D] text-[11px] font-bold text-slate-900">
          <div className="flex items-center gap-3">
            <span>{appSettings?.businessName || "like sahl"} — سهل لإدارة الأعمال السحابي v17.03</span>
            <span className="text-slate-700">|</span>
            <span>
              {isOffline
                ? "وضع الأوفلاين نشط (حفظ محلي)"
                : offlineQueue.length > 0
                  ? `جاري مزامنة ${offlineQueue.length} عملية...`
                  : "متصل لحظياً بالسحابة"}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {boundFolderName && (
              <span className="px-2 py-0.5 bg-white/80 border border-amber-500/40 rounded-[2px] text-[10px]">
                مجلد النسخ المحلي: {boundFolderName}
              </span>
            )}
            <button
              type="button"
              onClick={() => setActiveModal("subscription")}
              className="px-3 py-0.5 bg-[#EAECEF] hover:bg-white border border-slate-400/50 rounded-[2px] text-[10px] font-bold"
            >
              اشتراكي
            </button>
          </div>
        </footer>
      )}

      {/* Global Sahl Menu Modals & Print Preview */}
      <SahlMenuModals
        activeModal={activeModal}
        onClose={() => setActiveModal(null)}
        onOpenOfflineModal={() => setOfflineModalOpen(true)}
        onSwitchModal={(id) => setActiveModal(id)}
      />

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
                <select value={switchUsername} onChange={(e) => setSwitchUsername(e.target.value)} className="w-full rounded-[3px] border border-[#CBD2DC] px-3 py-2 text-sm">
                  {switchableUsers.map((u) => (
                    <option key={u.id} value={u.username}>
                      {u.displayName} (@{u.username})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">كلمة السر أو رمز PIN</label>
                <input type="password" required value={switchPinOrPass} onChange={(e) => setSwitchPinOrPass(e.target.value)} className="w-full rounded-[3px] border border-[#CBD2DC] px-3 py-2 text-sm" placeholder="أدخل كلمة السر أو PIN" />
              </div>
              {switchError && <p className="text-xs text-red-600 font-bold">{switchError}</p>}
              <button type="submit" className="w-full py-2 sahl-btn-green text-sm">دخول فوري</button>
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
                  <span>ربط فولدر محلي على الويندوز</span>
                </div>
                <p className="text-slate-600">
                  {boundFolderName
                    ? `مربوط حالياً بمجلد: ${boundFolderName}`
                    : folderSupported
                      ? "اربط مجلد على جهازك لتنزل فيه ملفات الفواتير تلقائياً بجانب IndexedDB."
                      : "متصفحك يحفظ في IndexedDB تلقائياً."}
                </p>
                <div className="flex gap-2">
                  {folderSupported && (
                    <button onClick={() => void connectLocalFolder()} className="px-3 py-1.5 sahl-btn-yellow text-xs">
                      {boundFolderName ? "تغيير الفولدر" : "اختيار فولدر على الجهاز"}
                    </button>
                  )}
                  {boundFolderName && (
                    <button onClick={() => void disconnectLocalFolder()} className="px-3 py-1.5 sahl-tile text-xs">فصل الفولدر</button>
                  )}
                </div>
              </div>
            </div>
            <div className="flex items-center justify-between border-t pt-2">
              <h4 className="font-extrabold text-slate-800">العمليات المحفوظة أوفلاين ({offlineQueue.length})</h4>
              {!isOffline && offlineQueue.length > 0 && (
                <button onClick={() => void syncOfflineNow(true)} disabled={offlineSyncing} className="px-3 py-1.5 sahl-btn-green text-xs">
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
                    <button onClick={() => void discardOfflineOp(op.clientOpId)} title="حذف من الطابور المحلي" className="p-1.5 rounded-[2px] text-red-600 hover:bg-red-50">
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
              <input type="password" autoFocus required value={unlockPass} onChange={(e) => setUnlockPass(e.target.value)} placeholder="أدخل كلمة السر أو رمز PIN لفتح القفل" className="w-full rounded-[3px] border border-[#CBD2DC] px-3 py-2 text-sm text-center" />
              {unlockError && <p className="text-xs text-red-600 font-bold">{unlockError}</p>}
              <button type="submit" className="w-full py-2 sahl-btn-green text-sm">فتح القفل</button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
