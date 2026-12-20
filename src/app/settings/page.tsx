"use client";

import React, { useCallback, useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { SahlPageHeader } from "@/components/SahlPageHeader";
import { useErp } from "@/context/ErpContext";
import {
  ACTION_PERMISSIONS_CATALOG,
  ROLE_PRESETS,
  SCREEN_COLUMNS_CATALOG,
  SYSTEM_PAGES,
} from "@/lib/constants";
import type { UserColumnRule, UserDataScope, UserSettingsJson } from "@/db/schema";
import { Eye, Plus, Save, Shield, Sliders, UserCog } from "lucide-react";

interface UserRow {
  id: string;
  username: string;
  displayName: string;
  pinCode: string | null;
  roleTemplate: string;
  isFullAdmin: boolean;
  isActive: boolean;
  allowedIps: string[];
  commissionEnabled: boolean;
  commissionType: string;
  commissionRate: number;
  permissions: {
    allowedPages: string[];
    allowedTabs: Record<string, string[]>;
    columnRules: Record<string, UserColumnRule>;
    actionPermissions: Record<string, boolean | number>;
    dataScope: UserDataScope;
  };
}

export default function SettingsPage() {
  const {
    effectiveUser,
    sahlConfig,
    updateSahlConfig,
    canTab,
    canAction,
    impersonateUser,
    refreshSessionAndData,
    beep,
  } = useErp();

  const [tab, setTab] = useState<"user_prefs" | "business" | "flags" | "rbac">("user_prefs");
  useEffect(() => {
    if (typeof window === "undefined") return;
    const t = new URLSearchParams(window.location.search).get("tab");
    if (t === "business" || t === "user_prefs" || t === "flags" || t === "rbac") {
      setTab(t);
    }
  }, []);

  // User Prefs (Video 23)
  const [userSettings, setUserSettings] = useState<UserSettingsJson>({
    number_format: "en",
    show_currency_decimals: true,
    show_qty_decimals: false,
    sound_enabled: true,
    auto_lock_minutes: 0,
    default_view_mode: "compact_table",
  });
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [userMsg, setUserMsg] = useState("");

  // Settings & Flags
  const [biz, setBiz] = useState<Record<string, unknown>>({});
  const [flags, setFlags] = useState<Array<{ key: string; labelAr: string; category: string; descriptionAr: string; isEnabled: boolean }>>([]);
  const [flagCategory, setFlagCategory] = useState("all");
  const [warehouses, setWarehouses] = useState<Array<Record<string, unknown>>>([]);
  const [treasuries, setTreasuries] = useState<Array<Record<string, unknown>>>([]);
  const [priceTiers, setPriceTiers] = useState<Array<Record<string, unknown>>>([]);
  const [newTierName, setNewTierName] = useState("");
  const [newWhName, setNewWhName] = useState("");
  const [newTrName, setNewTrName] = useState("");
  const [bizMsg, setBizMsg] = useState("");

  // Users & 5-Layer Micro-RBAC
  const [usersList, setUsersList] = useState<UserRow[]>([]);
  const [selectedUser, setSelectedUser] = useState<UserRow | null>(null);
  const [newUserPassword, setNewUserPassword] = useState("");
  const [rbacMsg, setRbacMsg] = useState("");

  useEffect(() => {
    if (effectiveUser?.userSettings) {
      setUserSettings(effectiveUser.userSettings);
    }
  }, [effectiveUser]);

  const loadSettingsData = useCallback(async () => {
    const res = await fetch("/api/settings", { cache: "no-store" });
    if (res.ok) {
      const d = await res.json();
      setBiz(d.settings || {});
      setFlags(d.featureFlags || []);
      setWarehouses(d.warehouses || []);
      setTreasuries(d.treasuries || []);
      setPriceTiers(d.priceTiers || []);
    }
    if (canAction("settings.manage")) {
      const uRes = await fetch("/api/users", { cache: "no-store" });
      if (uRes.ok) {
        const ud = await uRes.json();
        setUsersList(ud.users || []);
        if (!selectedUser && ud.users?.[0]) {
          setSelectedUser(ud.users.find((x: UserRow) => !x.isFullAdmin) || ud.users[0]);
        }
      }
    }
  }, [canAction, selectedUser]);

  useEffect(() => {
    void loadSettingsData();
  }, [loadSettingsData]);

  async function saveUserPrefs(e: React.FormEvent) {
    e.preventDefault();
    setUserMsg("");
    const res = await fetch("/api/auth/me", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        userSettings,
        currentPassword: currentPassword || undefined,
        newPassword: newPassword || undefined,
      }),
    });
    const d = await res.json();
    if (!res.ok) {
      setUserMsg(d.error || "تعذر الحفظ");
      return;
    }
    beep("save");
    setCurrentPassword("");
    setNewPassword("");
    setUserMsg("تم حفظ إعدادات المستخدم بنجاح وتطبيقها على كل الشاشات.");
    await refreshSessionAndData(true);
  }

  async function toggleFlag(key: string, isEnabled: boolean) {
    setFlags((prev) => prev.map((f) => (f.key === key ? { ...f, isEnabled } : f)));
    await fetch("/api/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ toggleFlag: { key, isEnabled } }),
    });
    beep("click");
    await refreshSessionAndData(true);
  }

  async function saveBizSettings() {
    setBizMsg("");
    const res = await fetch("/api/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ appSettings: biz }),
    });
    if (res.ok) {
      beep("save");
      setBizMsg("تم حفظ إعدادات النشاط والمزامنة.");
      await refreshSessionAndData(true);
    }
  }

  function createEmptyDraftUser() {
    const preset = ROLE_PRESETS.cashier;
    setSelectedUser({
      id: "",
      username: "",
      displayName: "",
      pinCode: "",
      roleTemplate: "cashier",
      isFullAdmin: false,
      isActive: true,
      allowedIps: [],
      commissionEnabled: false,
      commissionType: "percentage_sales",
      commissionRate: 0,
      permissions: {
        allowedPages: [...preset.allowedPages],
        allowedTabs: JSON.parse(JSON.stringify(preset.allowedTabs)),
        columnRules: JSON.parse(JSON.stringify(preset.columnRules)),
        actionPermissions: { ...preset.actionPermissions },
        dataScope: { ...preset.dataScope },
      },
    });
    setNewUserPassword("");
  }

  async function saveSelectedUser() {
    if (!selectedUser) return;
    setRbacMsg("");
    const res = await fetch("/api/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...selectedUser,
        password: newUserPassword || undefined,
      }),
    });
    const d = await res.json();
    if (!res.ok) {
      setRbacMsg(d.error || "فشل الحفظ");
      return;
    }
    beep("save");
    setNewUserPassword("");
    setRbacMsg("تم حفظ المستخدم ومصفوفة الصلاحيات الخماسية.");
    await loadSettingsData();
  }

  return (
    <AppShell pageKey="settings" title="إعداد سهل والصلاحيات">
      <div className="space-y-2 text-xs">
        <SahlPageHeader title="إعداد سهل" />

        {/* Sahl Rounded Folder Tabs matching 20_sahl_setup.png */}
        <div className="flex flex-wrap gap-1 border-b-2 border-[#00A8E8] pb-0.5">
          {canAction("settings.manage") && canTab("settings", "business") && (
            <button
              onClick={() => setTab("business")}
              className={`px-4 py-2 rounded-t-[4px] font-extrabold transition ${
                tab === "business" ? "bg-[#00A8E8] text-white" : "sahl-tile"
              }`}
            >
              عام (المشروع والمخازن والخزائن)
            </button>
          )}
          {canTab("settings", "user_prefs") && (
            <button
              onClick={() => setTab("user_prefs")}
              className={`px-4 py-2 rounded-t-[4px] font-extrabold transition ${
                tab === "user_prefs" ? "bg-[#00A8E8] text-white" : "sahl-tile"
              }`}
            >
              أخرى / إعدادات المستخدم
            </button>
          )}
          {canAction("settings.manage") && canTab("settings", "flags") && (
            <button
              onClick={() => setTab("flags")}
              className={`px-4 py-2 rounded-t-[4px] font-extrabold flex items-center gap-1.5 transition ${
                tab === "flags" ? "bg-[#00A8E8] text-white" : "sahl-tile"
              }`}
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>تفعيل الميزات ({flags.filter((f) => f.isEnabled).length}/{flags.length})</span>
            </button>
          )}
          {canAction("settings.manage") && canTab("settings", "rbac") && (
            <button
              onClick={() => setTab("rbac")}
              className={`px-4 py-2 rounded-t-[4px] font-extrabold flex items-center gap-1.5 transition ${
                tab === "rbac" ? "bg-[#00A8E8] text-white" : "sahl-tile"
              }`}
            >
              <Shield className="w-3.5 h-3.5" />
              <span>كلمات السر والصلاحيات الخماسية</span>
            </button>
          )}
        </div>

        {/* 1. Video 23 User Settings */}
        {tab === "user_prefs" && (
          <form onSubmit={saveUserPrefs} className="sahl-panel bg-white p-5 max-w-xl space-y-4">
            <h3 className="font-extrabold text-base flex items-center gap-1.5 text-[#00A8E8]">
              <UserCog className="w-5 h-5" />
              <span>إعدادات المستخدم الحالية ({effectiveUser?.displayName})</span>
            </h3>
            <div>
              <label className="block font-bold mb-1">شكل الأرقام في كل الشاشات</label>
              <select
                value={userSettings.number_format}
                onChange={(e) => setUserSettings((s) => ({ ...s, number_format: e.target.value as "en" | "ar" | "system" }))}
                className="sahl-input w-full px-3 py-2 font-bold"
              >
                <option value="en">أرقام إنجليزية (1234.50)</option>
                <option value="ar">أرقام عربية (١٢٣٤.٥٠)</option>
                <option value="system">حسب النظام</option>
              </select>
            </div>
            <label className="flex items-center gap-2 font-bold cursor-pointer">
              <input
                type="checkbox"
                checked={userSettings.show_currency_decimals}
                onChange={(e) => setUserSettings((s) => ({ ...s, show_currency_decimals: e.target.checked }))}
              />
              <span>إظهار الأصفار بعد الفاصلة العشرية في أرقام العملة (مثل 10.00)</span>
            </label>
            <label className="flex items-center gap-2 font-bold cursor-pointer">
              <input
                type="checkbox"
                checked={userSettings.show_qty_decimals}
                onChange={(e) => setUserSettings((s) => ({ ...s, show_qty_decimals: e.target.checked }))}
              />
              <span>إظهار الأصفار بعد الفاصلة العشرية في كميات الأصناف (مثل 99.000 للكسور)</span>
            </label>
            <label className="flex items-center gap-2 font-bold cursor-pointer">
              <input
                type="checkbox"
                checked={userSettings.sound_enabled}
                onChange={(e) => setUserSettings((s) => ({ ...s, sound_enabled: e.target.checked }))}
              />
              <span>تفعيل المؤثرات الصوتية عند المسح والحفظ والتنبيهات</span>
            </label>
            <div>
              <label className="block font-bold mb-1">قفل المستخدم تلقائياً بعد مدة خمول (بالدقائق — 0 لتعطيل القفل)</label>
              <input
                type="number"
                min="0"
                value={userSettings.auto_lock_minutes}
                onChange={(e) => setUserSettings((s) => ({ ...s, auto_lock_minutes: Math.max(0, Number(e.target.value)) }))}
                className="sahl-input w-40 px-3 py-2 font-bold"
              />
            </div>
            <div className="border-t pt-3 space-y-2">
              <p className="font-bold text-slate-700">تغيير كلمة السر (اختياري)</p>
              <div className="grid grid-cols-2 gap-2">
                <input type="password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} placeholder="كلمة السر الحالية" className="sahl-input px-3 py-2" />
                <input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} placeholder="كلمة السر الجديدة" className="sahl-input px-3 py-2" />
              </div>
            </div>
            {userMsg && <p className="text-[#169F47] font-bold">{userMsg}</p>}
            <button type="submit" className="sahl-btn-yellow px-5 py-2 flex items-center gap-1.5">
              <Save className="w-4 h-4" /> حفظ إعدادات المستخدم
            </button>

            {/* Real Sahl Extra Options (CustomersInqueryForm, TouchPanel, Voucher Behavior, Print Shortcuts) */}
            <div className="border-t pt-4 mt-2 space-y-3">
              <h4 className="font-black text-sm text-[#00A8E8]">خيارات العرض والسلوك (إعداد سهل المتقدم)</h4>
              <div className="bg-[#F9FAFB] border border-[#D4D8DF] p-3 space-y-2">
                <div className="font-bold text-slate-800">حقول نافذة «استعلام عن صنف»:</div>
                <div className="flex flex-wrap gap-3">
                  {(
                    [
                      ["showQty", "الكمية المتاحة"],
                      ["showPrice1", "السعر 1"],
                      ["showPrice2", "السعر 2"],
                      ["showPrice3", "السعر 3"],
                      ["showPrice4", "السعر 4"],
                    ] as const
                  ).map(([k, l]) => (
                    <label key={k} className="flex items-center gap-1.5 font-bold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={sahlConfig.inquiryFields[k]}
                        onChange={(e) =>
                          void updateSahlConfig({
                            inquiryFields: { ...sahlConfig.inquiryFields, [k]: e.target.checked },
                          })
                        }
                      />
                      <span>{l}</span>
                    </label>
                  ))}
                </div>
              </div>
              <div className="bg-[#F9FAFB] border border-[#D4D8DF] p-3 space-y-1.5">
                <label className="flex items-center gap-2 font-bold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={sahlConfig.voucherNewAfterSave}
                    onChange={(e) => void updateSahlConfig({ voucherNewAfterSave: e.target.checked })}
                  />
                  <span>فتح سند جديد تلقائياً بعد حفظ القبض أو الصرف</span>
                </label>
                <label className="flex items-center gap-2 font-bold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={sahlConfig.voucherCloseAfterSave}
                    onChange={(e) => void updateSahlConfig({ voucherCloseAfterSave: e.target.checked })}
                  />
                  <span>إغلاق شاشة السند بعد الحفظ</span>
                </label>
                <label className="flex items-center gap-2 font-bold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={sahlConfig.showItemMoreInfoInSearch}
                    onChange={(e) => void updateSahlConfig({ showItemMoreInfoInSearch: e.target.checked })}
                  />
                  <span>إظهار تفاصيل إضافية للصنف في نتائج البحث</span>
                </label>
                <label className="flex items-center gap-2 font-bold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={sahlConfig.eInvoiceEnabled}
                    onChange={(e) => void updateSahlConfig({ eInvoiceEnabled: e.target.checked })}
                  />
                  <span>تفعيل خيار «إرسال الفواتير الإلكترونية» في قائمة الفواتير</span>
                </label>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => window.dispatchEvent(new CustomEvent("sahl-open-modal", { detail: "print_options" }))}
                  className="sahl-tile px-3 py-1.5"
                >
                  خيارات الطباعة
                </button>
                <button
                  type="button"
                  onClick={() => window.dispatchEvent(new CustomEvent("sahl-open-modal", { detail: "template_designer" }))}
                  className="sahl-tile px-3 py-1.5"
                >
                  تصميم نماذج الطباعة
                </button>
                <button
                  type="button"
                  onClick={() => window.dispatchEvent(new CustomEvent("sahl-open-modal", { detail: "barcode_setup" }))}
                  className="sahl-tile px-3 py-1.5"
                >
                  إعداد الباركود
                </button>
              </div>
            </div>
          </form>
        )}

        {/* 2. Sahl General Setup Grid ("عام" matching 20_sahl_setup.png: Right checklists + Left project & prices) */}
        {tab === "business" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
            {/* Right Half: المخازن / الفروع + الخزائن / طرق السداد + قوائم الأسعار */}
            <div className="lg:col-span-6 space-y-3">
              {/* Warehouses checklist card */}
              <div className="sahl-panel bg-white p-3.5 space-y-2">
                <h3 className="font-black text-sm text-[#00A8E8]">المخازن / الفروع</h3>
                <div className="border border-[#CFD5DE] divide-y divide-slate-100 rounded-[2px]">
                  {warehouses.map((w, idx) => (
                    <div
                      key={String(w.id)}
                      className={`px-3 py-1.5 font-extrabold flex items-center justify-between ${
                        idx === 0 ? "bg-[#23C25B] text-white" : "bg-white text-slate-800"
                      }`}
                    >
                      <span>{String(w.name)}</span>
                      <span className="text-[10px] opacity-85">نشط ✓</span>
                    </div>
                  ))}
                </div>
                <div className="flex gap-1.5">
                  <input type="text" value={newWhName} onChange={(e) => setNewWhName(e.target.value)} placeholder="اسم المخزن / الفرع الجديد..." className="sahl-input flex-1 px-2.5 py-1.5" />
                  <button
                    type="button"
                    onClick={async () => {
                      if (!newWhName.trim()) return;
                      await fetch("/api/settings", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ upsertWarehouse: { name: newWhName.trim() } }) });
                      setNewWhName("");
                      await loadSettingsData();
                    }}
                    className="sahl-tile px-3 py-1.5 text-[#00A8E8]"
                  >
                    + جديد
                  </button>
                </div>
              </div>

              {/* Treasuries checklist card */}
              <div className="sahl-panel bg-white p-3.5 space-y-2">
                <h3 className="font-black text-sm text-[#00A8E8]">الخزائن / طرق السداد</h3>
                <div className="border border-[#CFD5DE] divide-y divide-slate-100 rounded-[2px]">
                  {treasuries.map((t, idx) => (
                    <div
                      key={String(t.id)}
                      className={`px-3 py-1.5 font-extrabold flex items-center justify-between ${
                        idx === 0 ? "bg-[#23C25B] text-white" : "bg-white text-slate-800"
                      }`}
                    >
                      <span>{String(t.name)}</span>
                      <span className="text-[10px] opacity-85">مفعل ✓</span>
                    </div>
                  ))}
                </div>
                <div className="flex gap-1.5">
                  <input type="text" value={newTrName} onChange={(e) => setNewTrName(e.target.value)} placeholder="خزينة / طريقة سداد جديدة..." className="sahl-input flex-1 px-2.5 py-1.5" />
                  <button
                    type="button"
                    onClick={async () => {
                      if (!newTrName.trim()) return;
                      await fetch("/api/settings", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ upsertTreasury: { name: newTrName.trim() } }) });
                      setNewTrName("");
                      await loadSettingsData();
                    }}
                    className="sahl-tile px-3 py-1.5 text-[#00A8E8]"
                  >
                    + جديد
                  </button>
                </div>
              </div>
            </div>

            {/* Left Half: المشروع + قوائم أسعار البيع + الضرائب ومزامنة Joe Store */}
            <div className="lg:col-span-6 space-y-3">
              <div className="sahl-panel bg-white p-3.5 space-y-2.5">
                <h3 className="font-black text-sm text-[#00A8E8]">المشروع والضرائب ومزامنة Joe Store</h3>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">اسم المشروع</label>
                  <input type="text" value={String(biz.businessName || "")} onChange={(e) => setBiz({ ...biz, businessName: e.target.value })} placeholder="اسم النشاط" className="sahl-input w-full px-3 py-1.5 font-bold" />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block font-bold text-slate-600 mb-1">الهاتف / بيانات الاتصال</label>
                    <input type="text" value={String(biz.businessPhone || "")} onChange={(e) => setBiz({ ...biz, businessPhone: e.target.value })} placeholder="الهاتف" className="sahl-input w-full px-3 py-1.5" />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-600 mb-1">العملة</label>
                    <input type="text" value={String(biz.currencySymbol || "ج.م")} onChange={(e) => setBiz({ ...biz, currencySymbol: e.target.value })} placeholder="العملة" className="sahl-input w-full px-3 py-1.5 font-bold" />
                  </div>
                </div>
                <input type="text" value={String(biz.businessAddress || "")} onChange={(e) => setBiz({ ...biz, businessAddress: e.target.value })} placeholder="العنوان (يظهر في طباعة الفواتير)" className="sahl-input w-full px-3 py-1.5" />
                <input type="text" value={String(biz.receiptFooter || "")} onChange={(e) => setBiz({ ...biz, receiptFooter: e.target.value })} placeholder="رسالة أسفل الفاتورة" className="sahl-input w-full px-3 py-1.5" />

                <div className="border-t pt-2 space-y-1.5">
                  <label className="flex items-center gap-2 font-bold">
                    <input type="checkbox" checked={Boolean(biz.taxEnabled)} onChange={(e) => setBiz({ ...biz, taxEnabled: e.target.checked })} />
                    <span>تفعيل ضريبة القيمة المضافة ({String(biz.defaultTaxRate || 14)}%)</span>
                  </label>
                  <label className="flex items-center gap-2 font-bold">
                    <input type="checkbox" checked={Boolean(biz.joeStoreSyncEnabled)} onChange={(e) => setBiz({ ...biz, joeStoreSyncEnabled: e.target.checked })} />
                    <span>تفعيل المزامنة التلقائية مع موقع Joe Store</span>
                  </label>
                  <label className="flex items-center gap-2 font-bold">
                    <input type="checkbox" checked={Boolean(biz.joeStoreHideWhenZero)} onChange={(e) => setBiz({ ...biz, joeStoreHideWhenZero: e.target.checked })} />
                    <span>تعطيل المنتج تلقائياً على الموقع (is_active=false) عند نفاد الكمية</span>
                  </label>
                  <label className="flex items-center gap-2 font-bold">
                    <input type="checkbox" checked={Boolean(biz.joeStoreSyncPrices)} onChange={(e) => setBiz({ ...biz, joeStoreSyncPrices: e.target.checked })} />
                    <span>مزامنة جميع أسعار البيع تلقائياً مع Joe Store عند أي تعديل</span>
                  </label>
                  <div className="flex items-center gap-2">
                    <span className="font-bold">هامش الأمان للمحل (Safety Buffer):</span>
                    <input type="number" min="0" value={Number(biz.joeStoreSafetyBuffer || 0)} onChange={(e) => setBiz({ ...biz, joeStoreSafetyBuffer: Number(e.target.value) })} className="sahl-input w-20 px-2 py-1 text-center font-bold" />
                  </div>
                </div>
                {bizMsg && <p className="text-[#169F47] font-bold">{bizMsg}</p>}
                <button onClick={() => void saveBizSettings()} className="sahl-btn-yellow px-6 py-2">حفظ إعدادات المشروع</button>
              </div>

              {/* Price Tiers */}
              <div className="sahl-panel bg-white p-3.5 space-y-2">
                <h3 className="font-black text-sm text-[#00A8E8]">قوائم أسعار البيع (تجزئة / جملة)</h3>
                <div className="flex flex-wrap gap-1.5">
                  {priceTiers.map((t) => (
                    <span key={String(t.id)} className="px-3 py-1 rounded-[2px] bg-[#E0F2FE] border border-[#7DD3FC] text-sky-900 font-bold">{String(t.nameAr)}</span>
                  ))}
                </div>
                <div className="flex gap-2">
                  <input type="text" value={newTierName} onChange={(e) => setNewTierName(e.target.value)} placeholder="إضافة قائمة سعر جديدة..." className="sahl-input flex-1 px-3 py-1.5" />
                  <button
                    onClick={async () => {
                      if (!newTierName.trim()) return;
                      await fetch("/api/settings", {
                        method: "PATCH",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ upsertPriceTier: { nameAr: newTierName.trim() } }),
                      });
                      setNewTierName("");
                      await loadSettingsData();
                    }}
                    className="sahl-tile px-4 py-1.5 text-[#00A8E8]"
                  >
                    + إضافة
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* 3. Feature Flags Switchboard */}
        {tab === "flags" && (
          <div className="bg-white p-4 rounded-2xl border border-slate-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
              <div>
                <h3 className="font-extrabold text-sm">لوحة التحكم في كل ميزة بالبرنامج (تفعيل وإلغاء تفعيل)</h3>
                <p className="text-slate-500">كل ميزة في سهل والإضافات المتقدمة تقدر تشغلها أو تقفلها بضغطة زر.</p>
              </div>
              <div className="flex gap-1.5">
                {[
                  { k: "all", l: "الكل" },
                  { k: "inventory", l: "البضاعة والأسعار" },
                  { k: "pos", l: "الكاشير والمبيعات" },
                  { k: "accounting", l: "الحسابات والعمولات" },
                  { k: "analytics", l: "الذكاء و COGS" },
                  { k: "sync_security", l: "المزامنة والأمان" },
                ].map((c) => (
                  <button
                    key={c.k}
                    onClick={() => setFlagCategory(c.k)}
                    className={`px-3 py-1 rounded-xl font-bold ${flagCategory === c.k ? "bg-indigo-700 text-white" : "bg-slate-100"}`}
                  >
                    {c.l}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {flags
                .filter((f) => flagCategory === "all" || f.category === flagCategory)
                .map((f) => (
                  <div key={f.key} className={`p-3 rounded-xl border flex items-start justify-between gap-3 ${f.isEnabled ? "bg-emerald-50/40 border-emerald-200" : "bg-slate-50 border-slate-200"}`}>
                    <div>
                      <div className="font-extrabold text-slate-900">{f.labelAr}</div>
                      <p className="text-[11px] text-slate-500 mt-0.5">{f.descriptionAr}</p>
                    </div>
                    <button
                      onClick={() => void toggleFlag(f.key, !f.isEnabled)}
                      className={`px-3 py-1.5 rounded-lg font-extrabold shrink-0 ${
                        f.isEnabled ? "bg-emerald-600 text-white" : "bg-slate-300 text-slate-700"
                      }`}
                    >
                      {f.isEnabled ? "مفعّل" : "معطّل"}
                    </button>
                  </div>
                ))}
            </div>
          </div>
        )}

        {/* 4. 5-Layer Micro-RBAC & User Impersonation */}
        {tab === "rbac" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Users List */}
            <div className="lg:col-span-4 bg-white p-4 rounded-2xl border border-slate-200 space-y-2 h-fit">
              <div className="flex justify-between items-center border-b pb-2">
                <h3 className="font-extrabold text-sm">مستخدمو البرنامج</h3>
                <button onClick={createEmptyDraftUser} className="px-2.5 py-1 rounded-lg bg-blue-700 text-white font-bold flex items-center gap-1">
                  <Plus className="w-3.5 h-3.5" /> جديد
                </button>
              </div>
              <div className="space-y-1.5">
                {usersList.map((u) => (
                  <div
                    key={u.id}
                    onClick={() => {
                      setSelectedUser(JSON.parse(JSON.stringify(u)));
                      setNewUserPassword("");
                    }}
                    className={`p-2.5 rounded-xl border cursor-pointer flex items-center justify-between ${
                      selectedUser?.id === u.id ? "bg-blue-50 border-blue-400" : "hover:bg-slate-50"
                    }`}
                  >
                    <div>
                      <div className="font-extrabold text-slate-900">{u.displayName}</div>
                      <div className="text-[11px] text-slate-500">@{u.username} — {u.isFullAdmin ? "Full Admin" : u.roleTemplate}</div>
                    </div>
                    {!u.isFullAdmin && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          void impersonateUser(u.id);
                        }}
                        title="معاينة النظام بصلاحيات هذا المستخدم"
                        className="px-2 py-1 rounded-lg bg-amber-100 text-amber-900 font-bold flex items-center gap-1"
                      >
                        <Eye className="w-3 h-3" /> معاينة
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* 5-Layer Permission Editor */}
            {selectedUser && (
              <div className="lg:col-span-8 bg-white p-4 rounded-2xl border border-slate-200 space-y-4">
                <div className="flex flex-wrap justify-between items-center border-b pb-2 gap-2">
                  <h3 className="font-extrabold text-sm">
                    تخصيص الحساب والصلاحيات: {selectedUser.displayName || "مستخدم جديد"}
                  </h3>
                  <div className="flex gap-2">
                    <select
                      value={selectedUser.roleTemplate}
                      onChange={(e) => {
                        const t = e.target.value;
                        const preset = ROLE_PRESETS[t] || ROLE_PRESETS.cashier;
                        setSelectedUser({
                          ...selectedUser,
                          roleTemplate: t,
                          isFullAdmin: t === "full_admin",
                          permissions: {
                            allowedPages: [...preset.allowedPages],
                            allowedTabs: JSON.parse(JSON.stringify(preset.allowedTabs)),
                            columnRules: JSON.parse(JSON.stringify(preset.columnRules)),
                            actionPermissions: { ...preset.actionPermissions },
                            dataScope: { ...preset.dataScope },
                          },
                        });
                      }}
                      className="rounded-xl border px-2.5 py-1.5 font-bold"
                    >
                      {Object.values(ROLE_PRESETS).map((p) => (
                        <option key={p.key} value={p.key}>تطبيق قالب: {p.labelAr}</option>
                      ))}
                    </select>
                    <button onClick={() => void saveSelectedUser()} className="px-4 py-1.5 rounded-xl bg-blue-700 text-white font-bold flex items-center gap-1">
                      <Save className="w-3.5 h-3.5" /> حفظ الصلاحيات
                    </button>
                  </div>
                </div>

                {/* Identity & Commission */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <input type="text" value={selectedUser.username} onChange={(e) => setSelectedUser({ ...selectedUser, username: e.target.value })} placeholder="اسم الدخول" className="rounded-xl border px-2.5 py-1.5 font-bold" />
                  <input type="text" value={selectedUser.displayName} onChange={(e) => setSelectedUser({ ...selectedUser, displayName: e.target.value })} placeholder="الاسم المعروض" className="rounded-xl border px-2.5 py-1.5 font-bold" />
                  <input type="password" value={newUserPassword} onChange={(e) => setNewUserPassword(e.target.value)} placeholder="كلمة سر جديدة (اختياري)" className="rounded-xl border px-2.5 py-1.5" />
                  <input type="text" value={selectedUser.pinCode || ""} onChange={(e) => setSelectedUser({ ...selectedUser, pinCode: e.target.value })} placeholder="PIN سريع" className="rounded-xl border px-2.5 py-1.5 font-mono" />
                </div>

                <div className="bg-orange-50/60 border border-orange-200 p-3 rounded-xl flex flex-wrap gap-3 items-center">
                  <label className="flex items-center gap-1.5 font-bold">
                    <input
                      type="checkbox"
                      checked={selectedUser.commissionEnabled}
                      onChange={(e) => setSelectedUser({ ...selectedUser, commissionEnabled: e.target.checked })}
                    />
                    <span>تفعيل نظام الكوميشن لهذا المستخدم</span>
                  </label>
                  {selectedUser.commissionEnabled && (
                    <>
                      <select
                        value={selectedUser.commissionType}
                        onChange={(e) => setSelectedUser({ ...selectedUser, commissionType: e.target.value })}
                        className="rounded-lg border px-2 py-1 bg-white"
                      >
                        <option value="percentage_sales">نسبة % من المبيعات</option>
                        <option value="percentage_profit">نسبة % من الربح</option>
                        <option value="fixed_per_item">مبلغ ثابت للقطعة</option>
                      </select>
                      <input
                        type="number"
                        step="any"
                        value={selectedUser.commissionRate}
                        onChange={(e) => setSelectedUser({ ...selectedUser, commissionRate: Number(e.target.value) })}
                        className="w-20 rounded-lg border px-2 py-1 bg-white text-center font-bold"
                      />
                    </>
                  )}
                </div>

                {!selectedUser.isFullAdmin && (
                  <div className="space-y-4">
                    {/* Layer 1 & 2: Pages & Tabs */}
                    <div className="border rounded-xl p-3 space-y-2">
                      <h4 className="font-extrabold text-slate-800">الطبقة 1 و 2: الصفحات والتبويبات المسموح برؤيتها داخل كل صفحة</h4>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                        {SYSTEM_PAGES.map((p) => {
                          const pageChecked = selectedUser.permissions.allowedPages.includes(p.key);
                          return (
                            <div key={p.key} className="bg-slate-50 p-2 rounded-lg border">
                              <label className="flex items-center gap-2 font-bold cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={pageChecked}
                                  onChange={() => {
                                    const next = pageChecked
                                      ? selectedUser.permissions.allowedPages.filter((x) => x !== p.key)
                                      : [...selectedUser.permissions.allowedPages, p.key];
                                    setSelectedUser({
                                      ...selectedUser,
                                      permissions: { ...selectedUser.permissions, allowedPages: next },
                                    });
                                  }}
                                />
                                <span>{p.labelAr}</span>
                              </label>
                              {pageChecked && p.tabs && (
                                <div className="flex flex-wrap gap-2 mt-1.5 pr-5">
                                  {p.tabs.map((t) => {
                                    const curTabs = selectedUser.permissions.allowedTabs[p.key] || p.tabs!.map((x) => x.key);
                                    const tChecked = curTabs.includes(t.key);
                                    return (
                                      <label key={t.key} className="flex items-center gap-1 text-[11px] bg-white px-2 py-0.5 rounded border cursor-pointer">
                                        <input
                                          type="checkbox"
                                          checked={tChecked}
                                          onChange={() => {
                                            const nextTabs = tChecked ? curTabs.filter((x) => x !== t.key) : [...curTabs, t.key];
                                            setSelectedUser({
                                              ...selectedUser,
                                              permissions: {
                                                ...selectedUser.permissions,
                                                allowedTabs: { ...selectedUser.permissions.allowedTabs, [p.key]: nextTabs },
                                              },
                                            });
                                          }}
                                        />
                                        <span>{t.labelAr}</span>
                                      </label>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* Layer 3: Table Column Rules */}
                    <div className="border rounded-xl p-3 space-y-2">
                      <h4 className="font-extrabold text-slate-800">الطبقة 3: أعمدة الجداول الممنوع عرضها (تُحجب أمنياً من السيرفر)</h4>
                      {Object.entries(SCREEN_COLUMNS_CATALOG).map(([scrKey, cols]) => {
                        const hiddenSet = new Set(selectedUser.permissions.columnRules[scrKey]?.hidden || []);
                        return (
                          <div key={scrKey} className="bg-slate-50 p-2 rounded-lg space-y-1">
                            <div className="font-bold text-slate-700">جدول شاشة ({scrKey}): ضع صح على الأعمدة الممنوعة/المخفية عن هذا المستخدم:</div>
                            <div className="flex flex-wrap gap-2">
                              {cols.map((c) => (
                                <label key={c.key} className="flex items-center gap-1 bg-white px-2 py-0.5 rounded border text-[11px] cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={hiddenSet.has(c.key)}
                                    onChange={() => {
                                      const nextHidden = hiddenSet.has(c.key)
                                        ? Array.from(hiddenSet).filter((x) => x !== c.key)
                                        : [...Array.from(hiddenSet), c.key];
                                      setSelectedUser({
                                        ...selectedUser,
                                        permissions: {
                                          ...selectedUser.permissions,
                                          columnRules: {
                                            ...selectedUser.permissions.columnRules,
                                            [scrKey]: {
                                              hidden: nextHidden,
                                              readonly: selectedUser.permissions.columnRules[scrKey]?.readonly || [],
                                            },
                                          },
                                        },
                                      });
                                    }}
                                  />
                                  <span className={c.isCostSensitive ? "text-rose-700 font-bold" : ""}>{c.labelAr}</span>
                                </label>
                              ))}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Layer 4: Button / Action Permissions */}
                    <div className="border rounded-xl p-3 space-y-2">
                      <h4 className="font-extrabold text-slate-800">الطبقة 4: صلاحيات الأزرار والعمليات («كل تكّة زرار»)</h4>
                      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                        {ACTION_PERMISSIONS_CATALOG.map((a) => {
                          const val = selectedUser.permissions.actionPermissions[a.key];
                          return (
                            <div key={a.key} className="flex items-center justify-between bg-slate-50 px-2.5 py-1.5 rounded-lg border">
                              <span className="font-semibold">{a.labelAr}</span>
                              {a.type === "number" ? (
                                <input
                                  type="number"
                                  min="0"
                                  max="100"
                                  value={typeof val === "number" ? val : 0}
                                  onChange={(e) =>
                                    setSelectedUser({
                                      ...selectedUser,
                                      permissions: {
                                        ...selectedUser.permissions,
                                        actionPermissions: {
                                          ...selectedUser.permissions.actionPermissions,
                                          [a.key]: Number(e.target.value),
                                        },
                                      },
                                    })
                                  }
                                  className="w-14 rounded border px-1 py-0.5 text-center font-bold bg-white"
                                />
                              ) : (
                                <input
                                  type="checkbox"
                                  checked={Boolean(val)}
                                  onChange={(e) =>
                                    setSelectedUser({
                                      ...selectedUser,
                                      permissions: {
                                        ...selectedUser.permissions,
                                        actionPermissions: {
                                          ...selectedUser.permissions.actionPermissions,
                                          [a.key]: e.target.checked,
                                        },
                                      },
                                    })
                                  }
                                />
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* Layer 5: Data Scope & IP */}
                    <div className="border rounded-xl p-3 space-y-2">
                      <h4 className="font-extrabold text-slate-800">الطبقة 5: نطاق البيانات والقيود (Data Scope & IP)</h4>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <label className="flex items-center gap-2 font-semibold">
                          <input
                            type="checkbox"
                            checked={selectedUser.permissions.dataScope.today_invoices_only}
                            onChange={(e) =>
                              setSelectedUser({
                                ...selectedUser,
                                permissions: {
                                  ...selectedUser.permissions,
                                  dataScope: { ...selectedUser.permissions.dataScope, today_invoices_only: e.target.checked },
                                },
                              })
                            }
                          />
                          <span>عرض فواتير اليوم فقط (فيديو 24)</span>
                        </label>
                        <label className="flex items-center gap-2 font-semibold">
                          <input
                            type="checkbox"
                            checked={selectedUser.permissions.dataScope.own_shift_only}
                            onChange={(e) =>
                              setSelectedUser({
                                ...selectedUser,
                                permissions: {
                                  ...selectedUser.permissions,
                                  dataScope: { ...selectedUser.permissions.dataScope, own_shift_only: e.target.checked },
                                },
                              })
                            }
                          />
                          <span>قصر العرض على شيفت وفواتير المستخدم فقط</span>
                        </label>
                        <label className="flex items-center gap-2 font-semibold">
                          <input
                            type="checkbox"
                            checked={selectedUser.permissions.dataScope.scan_only_mode}
                            onChange={(e) =>
                              setSelectedUser({
                                ...selectedUser,
                                permissions: {
                                  ...selectedUser.permissions,
                                  dataScope: { ...selectedUser.permissions.dataScope, scan_only_mode: e.target.checked },
                                },
                              })
                            }
                          />
                          <span>وضع البائع بالـ Scan فقط</span>
                        </label>
                        <label className="flex items-center gap-2 font-semibold">
                          <input
                            type="checkbox"
                            checked={selectedUser.permissions.dataScope.enforce_ip_allowlist}
                            onChange={(e) =>
                              setSelectedUser({
                                ...selectedUser,
                                permissions: {
                                  ...selectedUser.permissions,
                                  dataScope: { ...selectedUser.permissions.dataScope, enforce_ip_allowlist: e.target.checked },
                                },
                              })
                            }
                          />
                          <span>تقييد الدخول بعناوين IP محددة</span>
                        </label>
                      </div>
                      <div>
                        <label className="block font-bold mb-1">عناوين IP المسموحة (مفصولة بفاصلة):</label>
                        <input
                          type="text"
                          value={(selectedUser.allowedIps || []).join(", ")}
                          onChange={(e) =>
                            setSelectedUser({
                              ...selectedUser,
                              allowedIps: e.target.value.split(",").map((x) => x.trim()).filter(Boolean),
                            })
                          }
                          placeholder="مثال: 197.55.12.1, *"
                          className="w-full rounded-xl border px-3 py-1.5 font-mono"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {rbacMsg && <p className="text-emerald-700 font-bold">{rbacMsg}</p>}
              </div>
            )}
          </div>
        )}
      </div>
    </AppShell>
  );
}
