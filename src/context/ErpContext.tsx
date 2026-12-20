"use client";

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { UserSettingsJson } from "@/db/schema";
import type { EffectivePermissions, AuthUser } from "@/lib/auth";
import {
  type CachedBootstrapData,
  clearCachedSessionMeta,
  invalidateCachedBootstrap,
  readCachedBootstrap,
  readLastCachedSessionMeta,
  writeCachedBootstrap,
  writeCachedSessionMeta,
} from "@/lib/client-cache";
import {
  applyQueuedDeltasToBootstrap,
  bindLocalBackupFolder,
  enqueueOfflineOp,
  flushOfflineQueue,
  getBoundLocalFolderStatus,
  isOfflineNetworkError,
  listOfflineOps,
  mirrorCatalogSnapshotToFolder,
  type OfflineOperation,
  removeOfflineOp,
  unbindLocalBackupFolder,
} from "@/lib/offline-queue";
import { formatCurrency, formatDateOnly, formatDateTimeAr, formatNumber, formatQuantity } from "@/lib/format";
import { playSound } from "@/lib/sound";
import { SCREEN_COLUMNS_CATALOG } from "@/lib/constants";
import { DEFAULT_SAHL_CONFIG, mergeSahlConfig, type SahlDesktopConfig } from "@/lib/sahl-config";

const SAHL_LOCAL_CONFIG_KEY = "sahl_desktop_config_v1";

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
  sahlConfig?: Partial<SahlDesktopConfig>;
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
  sahlConfig: SahlDesktopConfig;
  updateSahlConfig: (patch: Partial<SahlDesktopConfig>, persistToServer?: boolean) => Promise<{ ok: boolean; error?: string }>;
  featureFlags: Record<string, boolean>;
  switchableUsers: SwitchableUser[];
  bootstrap: CachedBootstrapData | null;
  isLocked: boolean;
  setLocked: (v: boolean) => void;
  isOffline: boolean;
  swReady: boolean;
  offlineQueue: OfflineOperation[];
  offlineSyncing: boolean;
  offlineSyncMsg: string | null;
  boundFolderName: string | null;
  folderSupported: boolean;
  refreshSessionAndData: (forceBootstrap?: boolean) => Promise<void>;
  stopImpersonating: () => Promise<void>;
  impersonateUser: (userId: string) => Promise<void>;
  queueOfflineAction: (op: Omit<OfflineOperation, "status" | "attempts" | "lastError">) => Promise<OfflineOperation>;
  syncOfflineNow: (includeFailed?: boolean) => Promise<{ synced: number; failed: number; remaining: number }>;
  discardOfflineOp: (clientOpId: string) => Promise<void>;
  connectLocalFolder: () => Promise<{ ok: boolean; folderName?: string; error?: string }>;
  disconnectLocalFolder: () => Promise<void>;
  warmOfflineAssets: () => Promise<{ ok: boolean; count: number }>;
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
  const [localSahlConfig, setLocalSahlConfig] = useState<SahlDesktopConfig>(() => {
    if (typeof window !== "undefined") {
      try {
        const raw = localStorage.getItem(SAHL_LOCAL_CONFIG_KEY);
        if (raw) return mergeSahlConfig(JSON.parse(raw) as Partial<SahlDesktopConfig>);
      } catch {
        // ignore
      }
    }
    return DEFAULT_SAHL_CONFIG;
  });
  const [featureFlags, setFeatureFlags] = useState<Record<string, boolean>>({});
  const [switchableUsers, setSwitchableUsers] = useState<SwitchableUser[]>([]);
  const [bootstrap, setBootstrap] = useState<CachedBootstrapData | null>(null);
  const [isLocked, setLocked] = useState(false);
  const [isOffline, setIsOffline] = useState(() => (typeof navigator !== "undefined" && navigator.onLine === false));
  const [swReady, setSwReady] = useState(false);
  const [offlineQueue, setOfflineQueue] = useState<OfflineOperation[]>([]);
  const [offlineSyncing, setOfflineSyncing] = useState(false);
  const [offlineSyncMsg, setOfflineSyncMsg] = useState<string | null>(null);
  const [boundFolderName, setBoundFolderName] = useState<string | null>(null);
  const [folderSupported, setFolderSupported] = useState(false);
  const lastActivityRef = useRef<number>(Date.now());

  const refreshQueueAndFolderState = useCallback(async () => {
    const [ops, folder] = await Promise.all([listOfflineOps(), getBoundLocalFolderStatus()]);
    setOfflineQueue(ops);
    setFolderSupported(folder.supported);
    setBoundFolderName(folder.boundName);
    return ops;
  }, []);

  const refreshSessionAndData = useCallback(
    async (forceBootstrap = false) => {
      const currentOps = await listOfflineOps();
      setOfflineQueue(currentOps);

      try {
        const res = await fetch("/api/auth/me", { cache: "no-store" });
        if (!res.ok) {
          await clearCachedSessionMeta();
          setEffectiveUser(null);
          setRealUser(null);
          setPermissions(null);
          setBootstrap(null);
          setIsOffline(false);
          setLoading(false);
          return;
        }
        setIsOffline(false);
        const me = await res.json();
        setEffectiveUser(me.effectiveUser);
        setRealUser(me.realUser);
        setIsImpersonating(Boolean(me.isImpersonating));
        setPermissions(me.permissions);
        setAppSettings(me.appSettings);
        setFeatureFlags(me.featureFlags || {});
        setSwitchableUsers(me.switchableUsers || []);

        const userId = me.effectiveUser.id as string;
        await writeCachedSessionMeta({
          userId,
          effectiveUser: me.effectiveUser,
          realUser: me.realUser,
          isImpersonating: Boolean(me.isImpersonating),
          permissions: me.permissions,
          appSettings: me.appSettings,
          featureFlags: me.featureFlags || {},
          switchableUsers: me.switchableUsers || [],
          savedAt: Date.now(),
        });

        // Auto-flush queued offline operations before reading bootstrap so stock stays up-to-date
        let postFlushOps = currentOps;
        if (currentOps.some((o) => o.status === "pending" || o.status === "syncing")) {
          setOfflineSyncing(true);
          const syncRes = await flushOfflineQueue();
          postFlushOps = await listOfflineOps();
          setOfflineQueue(postFlushOps);
          setOfflineSyncing(false);
          if (syncRes.synced > 0) {
            setOfflineSyncMsg(`تمت مزامنة ${syncRes.synced} عملية أوفلاين بنجاح مع السيرفر و Joe Store.`);
            forceBootstrap = true;
          }
        }

        const cached = forceBootstrap ? null : await readCachedBootstrap(userId);
        const clientEpoch = cached?.catalogEpoch || 0;
        const bRes = await fetch(`/api/bootstrap?epoch=${clientEpoch}${forceBootstrap ? "&force=1" : ""}`, {
          cache: "no-store",
        });
        if (bRes.ok) {
          const bJson = await bRes.json();
          if (bJson.upToDate && cached) {
            setBootstrap(applyQueuedDeltasToBootstrap(cached, postFlushOps));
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
            await writeCachedBootstrap(userId, fresh);
            setBootstrap(applyQueuedDeltasToBootstrap(fresh, postFlushOps));
            void mirrorCatalogSnapshotToFolder(fresh);
          }
        }
      } catch (err) {
        if (isOfflineNetworkError(err)) {
          setIsOffline(true);
          const cachedMeta = await readLastCachedSessionMeta();
          if (cachedMeta) {
            setEffectiveUser(cachedMeta.effectiveUser as AuthUser);
            setRealUser(cachedMeta.realUser as AuthUser);
            setIsImpersonating(Boolean(cachedMeta.isImpersonating));
            setPermissions(cachedMeta.permissions as EffectivePermissions);
            setAppSettings(cachedMeta.appSettings as AppSettingsClient);
            setFeatureFlags(cachedMeta.featureFlags || {});
            setSwitchableUsers((cachedMeta.switchableUsers as SwitchableUser[]) || []);
            const cachedBoot = await readCachedBootstrap(cachedMeta.userId);
            if (cachedBoot) {
              setBootstrap(applyQueuedDeltasToBootstrap(cachedBoot, currentOps));
            }
          }
        } else {
          console.error("Bootstrap error:", err);
        }
      } finally {
        setLoading(false);
      }
    },
    []
  );

  const syncOfflineNow = useCallback(
    async (includeFailed = false) => {
      setOfflineSyncing(true);
      setOfflineSyncMsg(null);
      try {
        const res = await flushOfflineQueue({ includeFailed });
        const ops = await listOfflineOps();
        setOfflineQueue(ops);
        if (res.synced > 0) {
          setOfflineSyncMsg(`تم رفع ${res.synced} عملية أوفلاين للسيرفر وتحديث المخزون و Joe Store بنجاح.`);
          await refreshSessionAndData(true);
        } else if (res.failed > 0) {
          setOfflineSyncMsg(`تعذر رفع ${res.failed} عملية (يرجى مراجعة التفاصيل في طابور الأوفلاين).`);
        }
        return res;
      } finally {
        setOfflineSyncing(false);
      }
    },
    [refreshSessionAndData]
  );

  const queueOfflineAction = useCallback(
    async (opInput: Omit<OfflineOperation, "status" | "attempts" | "lastError">) => {
      const fullOp: OfflineOperation = {
        ...opInput,
        status: "pending",
        attempts: 0,
        lastError: "",
      };
      await enqueueOfflineOp(fullOp);
      const ops = await listOfflineOps();
      setOfflineQueue(ops);
      setBootstrap((prev) => (prev ? applyQueuedDeltasToBootstrap(prev, [fullOp]) : prev));
      return fullOp;
    },
    []
  );

  const discardOfflineOp = useCallback(
    async (clientOpId: string) => {
      await removeOfflineOp(clientOpId);
      await refreshQueueAndFolderState();
      await refreshSessionAndData(true);
    },
    [refreshQueueAndFolderState, refreshSessionAndData]
  );

  const connectLocalFolder = useCallback(async () => {
    const res = await bindLocalBackupFolder();
    await refreshQueueAndFolderState();
    if (res.ok && bootstrap) {
      await mirrorCatalogSnapshotToFolder(bootstrap);
    }
    return res;
  }, [refreshQueueAndFolderState, bootstrap]);

  const disconnectLocalFolder = useCallback(async () => {
    await unbindLocalBackupFolder();
    await refreshQueueAndFolderState();
  }, [refreshQueueAndFolderState]);

  const warmOfflineAssets = useCallback(async () => {
    await refreshSessionAndData(true);
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
      return { ok: false, count: 0 };
    }
    const reg = await navigator.serviceWorker.ready.catch(() => null);
    if (!reg?.active) return { ok: false, count: 0 };
    return new Promise<{ ok: boolean; count: number }>((resolve) => {
      const timeout = setTimeout(() => resolve({ ok: true, count: 0 }), 8000);
      const listener = (ev: MessageEvent) => {
        if (ev.data?.type === "WARM_DONE") {
          clearTimeout(timeout);
          navigator.serviceWorker.removeEventListener("message", listener);
          resolve({ ok: true, count: Number(ev.data.count || 0) });
        }
      };
      navigator.serviceWorker.addEventListener("message", listener);
      reg.active!.postMessage({ type: "WARM_ERP_ROUTES" });
    });
  }, [refreshSessionAndData]);

  // Register PWA Service Worker & online/offline event sync listeners
  useEffect(() => {
    void refreshQueueAndFolderState();
    if (typeof window !== "undefined") {
      if ("serviceWorker" in navigator) {
        navigator.serviceWorker
          .register("/sw.js")
          .then(() => setSwReady(true))
          .catch(() => {});
      }
      const onOnline = () => {
        setIsOffline(false);
        void syncOfflineNow(false);
      };
      const onOffline = () => {
        setIsOffline(true);
      };
      window.addEventListener("online", onOnline);
      window.addEventListener("offline", onOffline);
      return () => {
        window.removeEventListener("online", onOnline);
        window.removeEventListener("offline", onOffline);
      };
    }
  }, [refreshQueueAndFolderState, syncOfflineNow]);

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

  const sahlConfig = React.useMemo(() => {
    if (appSettings?.sahlConfig) {
      return mergeSahlConfig(appSettings.sahlConfig);
    }
    return localSahlConfig;
  }, [appSettings, localSahlConfig]);

  const updateSahlConfig = useCallback(
    async (patch: Partial<SahlDesktopConfig>, persistToServer = true): Promise<{ ok: boolean; error?: string }> => {
      const next = mergeSahlConfig({
        ...sahlConfig,
        ...patch,
        printOptions: { ...sahlConfig.printOptions, ...(patch.printOptions || {}) },
        barcodeConfig: { ...sahlConfig.barcodeConfig, ...(patch.barcodeConfig || {}) },
        templateDefaults: { ...sahlConfig.templateDefaults, ...(patch.templateDefaults || {}) },
        touchPanel: { ...sahlConfig.touchPanel, ...(patch.touchPanel || {}) },
        inquiryFields: { ...sahlConfig.inquiryFields, ...(patch.inquiryFields || {}) },
      });
      setLocalSahlConfig(next);
      if (typeof window !== "undefined") {
        try {
          localStorage.setItem(SAHL_LOCAL_CONFIG_KEY, JSON.stringify(next));
        } catch {
          // ignore
        }
      }
      setAppSettings((prev) => (prev ? { ...prev, sahlConfig: next } : prev));
      if (!persistToServer) return { ok: true };
      try {
        const res = await fetch("/api/settings", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sahlConfig: patch }),
        });
        if (!res.ok) {
          const d = await res.json().catch(() => ({}));
          return { ok: false, error: d.error || "تم الحفظ محلياً فقط (يتطلب صلاحية إدارة الإعدادات للحفظ للسيرفر)" };
        }
        return { ok: true };
      } catch {
        return { ok: true }; // saved locally for offline use
      }
    },
    [sahlConfig]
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
        sahlConfig,
        updateSahlConfig,
        featureFlags,
        switchableUsers,
        bootstrap,
        isLocked,
        setLocked,
        isOffline,
        swReady,
        offlineQueue,
        offlineSyncing,
        offlineSyncMsg,
        boundFolderName,
        folderSupported,
        refreshSessionAndData,
        stopImpersonating,
        impersonateUser,
        queueOfflineAction,
        syncOfflineNow,
        discardOfflineOp,
        connectLocalFolder,
        disconnectLocalFolder,
        warmOfflineAssets,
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
