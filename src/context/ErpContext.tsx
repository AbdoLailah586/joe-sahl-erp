"use client";

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { UserSettingsJson } from "@/db/schema";
import type { EffectivePermissions, AuthUser } from "@/lib/auth";
import {
  type CachedBootstrapData,
  invalidateCachedBootstrap,
  readCachedBootstrap,
  writeCachedBootstrap,
} from "@/lib/client-cache";
import { formatCurrency, formatDateOnly, formatDateTimeAr, formatNumber, formatQuantity } from "@/lib/format";
import { playSound } from "@/lib/sound";
import { SCREEN_COLUMNS_CATALOG } from "@/lib/constants";

export interface AppSettingsClient {
  businessName: string;
  businessPhone: string;
  businessAddress: string;
  taxNumber: string;
  receiptFooter: string;
  currencySymbol: string;
  taxEnabled: boolean;
  defaultTaxRate: string;
  printerWidth: string;
  joeStoreSyncEnabled: boolean;
  joeStoreHideWhenZero: boolean;
  joeStoreSafetyBuffer: number;
  joeStoreSyncPrices: boolean;
  autoBackupEnabled: boolean;
  catalogEpoch: number;
}

export interface SwitchableUser {
  id: string;
  username: string;
  displayName: string;
  roleTemplate: string;
  isFullAdmin: boolean;
}

interface ErpContextValue {
  loading: boolean;
  effectiveUser: AuthUser | null;
  realUser: AuthUser | null;
  isImpersonating: boolean;
  permissions: EffectivePermissions | null;
  appSettings: AppSettingsClient | null;
  featureFlags: Record<string, boolean>;
  switchableUsers: SwitchableUser[];
  bootstrap: CachedBootstrapData | null;
  isLocked: boolean;
  setLocked: (v: boolean) => void;
  refreshSessionAndData: (forceBootstrap?: boolean) => Promise<void>;
  stopImpersonating: () => Promise<void>;
  impersonateUser: (userId: string) => Promise<void>;
  canPage: (pageKey: string) => boolean;
  canTab: (pageKey: string, tabKey: string) => boolean;
  canAction: (actionKey: string) => boolean;
  maxDiscountPct: () => number;
  isFlag: (flagKey: string) => boolean;
  hiddenCols: (screenKey: string) => Set<string>;
  isColReadonly: (screenKey: string, colKey: string) => boolean;
  fmtCurrency: (val: number | string | null | undefined) => string;
  fmtQty: (val: number | string | null | undefined) => string;
  fmtNum: (val: number | string | null | undefined) => string;
  fmtDateTime: (val: string | Date | null | undefined) => string;
  fmtDate: (val: string | Date | null | undefined) => string;
  beep: (type: "scan" | "save" | "error" | "click") => void;
}

const ErpContext = createContext<ErpContextValue | null>(null);

export function ErpProvider({ children }: { children: React.ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [effectiveUser, setEffectiveUser] = useState<AuthUser | null>(null);
  const [realUser, setRealUser] = useState<AuthUser | null>(null);
  const [isImpersonating, setIsImpersonating] = useState(false);
  const [permissions, setPermissions] = useState<EffectivePermissions | null>(null);
  const [appSettings, setAppSettings] = useState<AppSettingsClient | null>(null);
  const [featureFlags, setFeatureFlags] = useState<Record<string, boolean>>({});
  const [switchableUsers, setSwitchableUsers] = useState<SwitchableUser[]>([]);
  const [bootstrap, setBootstrap] = useState<CachedBootstrapData | null>(null);
  const [isLocked, setLocked] = useState(false);
  const lastActivityRef = useRef<number>(Date.now());

  const refreshSessionAndData = useCallback(async (forceBootstrap = false) => {
    try {
      const res = await fetch("/api/auth/me", { cache: "no-store" });
      if (!res.ok) {
        setEffectiveUser(null);
        setRealUser(null);
        setPermissions(null);
        setBootstrap(null);
        setLoading(false);
        return;
      }
      const me = await res.json();
      setEffectiveUser(me.effectiveUser);
      setRealUser(me.realUser);
      setIsImpersonating(Boolean(me.isImpersonating));
      setPermissions(me.permissions);
      setAppSettings(me.appSettings);
      setFeatureFlags(me.featureFlags || {});
      setSwitchableUsers(me.switchableUsers || []);

      const userId = me.effectiveUser.id as string;
      const cached = forceBootstrap ? null : await readCachedBootstrap(userId);
      const clientEpoch = cached?.catalogEpoch || 0;
      const bRes = await fetch(`/api/bootstrap?epoch=${clientEpoch}${forceBootstrap ? "&force=1" : ""}`, {
        cache: "no-store",
      });
      if (bRes.ok) {
        const bJson = await bRes.json();
        if (bJson.upToDate && cached) {
          setBootstrap(cached);
        } else if (!bJson.upToDate) {
          const fresh: CachedBootstrapData = {
            catalogEpoch: bJson.catalogEpoch,
            cachedAt: bJson.cachedAt,
            items: bJson.items,
            accounts: bJson.accounts,
            categories: bJson.categories,
            warehouses: bJson.warehouses,
            treasuries: bJson.treasuries,
            priceTiers: bJson.priceTiers,
            units: bJson.units,
          };
          setBootstrap(fresh);
          await writeCachedBootstrap(userId, fresh);
        }
      }
    } catch (err) {
      console.error("Bootstrap error:", err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshSessionAndData(false);
  }, [refreshSessionAndData]);

  // Video 23: Auto-lock screen after N minutes of inactivity
  useEffect(() => {
    const minutes = effectiveUser?.userSettings?.auto_lock_minutes ?? 0;
    if (!effectiveUser || minutes <= 0) return;

    const bump = () => {
      lastActivityRef.current = Date.now();
    };
    window.addEventListener("mousemove", bump);
    window.addEventListener("keydown", bump);
    window.addEventListener("click", bump);

    const timer = window.setInterval(() => {
      if (Date.now() - lastActivityRef.current >= minutes * 60_000) {
        setLocked(true);
      }
    }, 15_000);

    return () => {
      window.removeEventListener("mousemove", bump);
      window.removeEventListener("keydown", bump);
      window.removeEventListener("click", bump);
      window.clearInterval(timer);
    };
  }, [effectiveUser]);

  const stopImpersonating = useCallback(async () => {
    await fetch("/api/auth/impersonate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ targetUserId: null }),
    });
    await invalidateCachedBootstrap();
    await refreshSessionAndData(true);
  }, [refreshSessionAndData]);

  const impersonateUser = useCallback(
    async (userId: string) => {
      await fetch("/api/auth/impersonate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetUserId: userId }),
      });
      await invalidateCachedBootstrap();
      await refreshSessionAndData(true);
    },
    [refreshSessionAndData]
  );

  const canPage = useCallback(
    (pageKey: string) => {
      if (!effectiveUser) return false;
      if (effectiveUser.isFullAdmin) return true;
      return permissions?.allowedPages.includes(pageKey) ?? false;
    },
    [effectiveUser, permissions]
  );

  const canTab = useCallback(
    (pageKey: string, tabKey: string) => {
      if (!effectiveUser) return false;
      if (effectiveUser.isFullAdmin) return true;
      if (!canPage(pageKey)) return false;
      const tabs = permissions?.allowedTabs?.[pageKey];
      if (!tabs) return true;
      return tabs.includes(tabKey);
    },
    [effectiveUser, permissions, canPage]
  );

  const canAction = useCallback(
    (actionKey: string) => {
      if (!effectiveUser) return false;
      if (effectiveUser.isFullAdmin) return true;
      return Boolean(permissions?.actionPermissions?.[actionKey]);
    },
    [effectiveUser, permissions]
  );

  const maxDiscountPct = useCallback(() => {
    if (!effectiveUser) return 0;
    if (effectiveUser.isFullAdmin) return 100;
    const val = permissions?.actionPermissions?.["pos.max_discount_pct"];
    return typeof val === "number" ? val : 0;
  }, [effectiveUser, permissions]);

  const isFlag = useCallback(
    (flagKey: string) => {
      return featureFlags[flagKey] ?? true;
    },
    [featureFlags]
  );

  const hiddenCols = useCallback(
    (screenKey: string) => {
      if (!effectiveUser || effectiveUser.isFullAdmin) return new Set<string>();
      const set = new Set(permissions?.columnRules?.[screenKey]?.hidden ?? []);
      if (!canAction("items.view_cost")) {
        for (const c of SCREEN_COLUMNS_CATALOG[screenKey] ?? []) {
          if (c.isCostSensitive) set.add(c.key);
        }
      }
      return set;
    },
    [effectiveUser, permissions, canAction]
  );

  const isColReadonly = useCallback(
    (screenKey: string, colKey: string) => {
      if (!effectiveUser || effectiveUser.isFullAdmin) return false;
      return permissions?.columnRules?.[screenKey]?.readonly?.includes(colKey) ?? false;
    },
    [effectiveUser, permissions]
  );

  const userSettings: Partial<UserSettingsJson> | undefined = effectiveUser?.userSettings;
  const currencySymbol = appSettings?.currencySymbol || "ج.م";

  const fmtCurrency = useCallback(
    (v: number | string | null | undefined) => formatCurrency(v, userSettings, currencySymbol),
    [userSettings, currencySymbol]
  );
  const fmtQty = useCallback((v: number | string | null | undefined) => formatQuantity(v, userSettings), [userSettings]);
  const fmtNum = useCallback((v: number | string | null | undefined) => formatNumber(v, userSettings), [userSettings]);
  const fmtDateTime = useCallback((v: string | Date | null | undefined) => formatDateTimeAr(v, userSettings), [userSettings]);
  const fmtDate = useCallback((v: string | Date | null | undefined) => formatDateOnly(v, userSettings), [userSettings]);

  const beep = useCallback(
    (type: "scan" | "save" | "error" | "click") => {
      playSound(type, effectiveUser?.userSettings?.sound_enabled ?? true);
    },
    [effectiveUser]
  );

  return (
    <ErpContext.Provider
      value={{
        loading,
        effectiveUser,
        realUser,
        isImpersonating,
        permissions,
        appSettings,
        featureFlags,
        switchableUsers,
        bootstrap,
        isLocked,
        setLocked,
        refreshSessionAndData,
        stopImpersonating,
        impersonateUser,
        canPage,
        canTab,
        canAction,
        maxDiscountPct,
        isFlag,
        hiddenCols,
        isColReadonly,
        fmtCurrency,
        fmtQty,
        fmtNum,
        fmtDateTime,
        fmtDate,
        beep,
      }}
    >
      {children}
    </ErpContext.Provider>
  );
}

export function useErp() {
  const ctx = useContext(ErpContext);
  if (!ctx) throw new Error("useErp must be used inside ErpProvider");
  return ctx;
}
