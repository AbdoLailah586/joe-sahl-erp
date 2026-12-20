// Browser-side IndexedDB Cache to eliminate Neon/Vercel polling, enable 0ms POS search,
// persist offline session metadata, offline transaction outbox, and optional local Windows folder handles.
export interface CachedBootstrapData {
  catalogEpoch: number;
  cachedAt: number;
  items: CachedItem[];
  accounts: CachedAccount[];
  categories: { id: string; nameAr: string }[];
  warehouses: { id: string; name: string; isDefault: boolean }[];
  treasuries: { id: string; name: string; treasuryType: string; isDefault: boolean }[];
  priceTiers: { id: string; code: string; nameAr: string }[];
  units: { id: string; nameAr: string }[];
}

export interface CachedItem {
  id: string;
  itemNumber: number;
  code: string | null;
  barcode: string | null;
  nameAr: string;
  nameEn: string;
  categoryId: string | null;
  categoryName: string;
  unitId: string | null;
  unitName: string;
  defaultSellPrice: number;
  minSellPrice: number;
  defaultDiscountPct: number;
  reorderPoint?: number;
  lastPurchaseAt?: string | null;
  specsText?: string;
  weightedAvgCost?: number;
  lastPurchasePrice?: number;
  lastPurchaseNetPrice?: number;
  quantity: number;
  reservedQuantity: number;
  stockByWarehouse?: Record<string, { qty: number; reserved: number }>;
  tierPrices: Record<string, number>;
  joeStoreProductId: string | null;
  isActive: boolean;
}

export interface CachedAccount {
  id: string;
  accountNumber: number;
  code: string | null;
  name: string;
  accountType: string;
  phone: string;
  defaultPriceTierId: string | null;
  currentBalance: number;
  notes: string;
  isActive: boolean;
}

export interface CachedSessionMeta {
  userId: string;
  effectiveUser: unknown;
  realUser: unknown;
  isImpersonating: boolean;
  permissions: unknown;
  appSettings: unknown;
  featureFlags: Record<string, boolean>;
  switchableUsers: unknown[];
  savedAt: number;
}

const DB_NAME = "joe_sahl_erp_cache";
const DB_VERSION = 2;
export const STORE_BOOTSTRAP = "bootstrap";
export const STORE_SESSION_META = "session_meta";
export const STORE_OFFLINE_QUEUE = "offline_queue";
export const STORE_FOLDER_HANDLES = "folder_handles";
const LAST_USER_KEY = "__last_user_id__";

export function openErpDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_BOOTSTRAP)) {
        db.createObjectStore(STORE_BOOTSTRAP);
      }
      if (!db.objectStoreNames.contains(STORE_SESSION_META)) {
        db.createObjectStore(STORE_SESSION_META);
      }
      if (!db.objectStoreNames.contains(STORE_OFFLINE_QUEUE)) {
        db.createObjectStore(STORE_OFFLINE_QUEUE, { keyPath: "clientOpId" });
      }
      if (!db.objectStoreNames.contains(STORE_FOLDER_HANDLES)) {
        db.createObjectStore(STORE_FOLDER_HANDLES);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function readCachedBootstrap(userId: string): Promise<CachedBootstrapData | null> {
  if (typeof window === "undefined" || !("indexedDB" in window)) return null;
  try {
    const idb = await openErpDb();
    return await new Promise((resolve) => {
      const tx = idb.transaction(STORE_BOOTSTRAP, "readonly");
      const req = tx.objectStore(STORE_BOOTSTRAP).get(userId);
      req.onsuccess = () => resolve((req.result as CachedBootstrapData) || null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function writeCachedBootstrap(userId: string, data: CachedBootstrapData): Promise<void> {
  if (typeof window === "undefined" || !("indexedDB" in window)) return;
  try {
    const idb = await openErpDb();
    await new Promise<void>((resolve) => {
      const tx = idb.transaction(STORE_BOOTSTRAP, "readwrite");
      tx.objectStore(STORE_BOOTSTRAP).put(data, userId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore storage quota errors
  }
}

export async function invalidateCachedBootstrap(userId?: string): Promise<void> {
  if (typeof window === "undefined" || !("indexedDB" in window)) return;
  try {
    const idb = await openErpDb();
    await new Promise<void>((resolve) => {
      const tx = idb.transaction(STORE_BOOTSTRAP, "readwrite");
      if (userId) {
        tx.objectStore(STORE_BOOTSTRAP).delete(userId);
      } else {
        tx.objectStore(STORE_BOOTSTRAP).clear();
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore
  }
}

export async function writeCachedSessionMeta(meta: CachedSessionMeta): Promise<void> {
  if (typeof window === "undefined" || !("indexedDB" in window)) return;
  try {
    const idb = await openErpDb();
    await new Promise<void>((resolve) => {
      const tx = idb.transaction(STORE_SESSION_META, "readwrite");
      const store = tx.objectStore(STORE_SESSION_META);
      store.put(meta, meta.userId);
      store.put(meta.userId, LAST_USER_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore
  }
}

export async function readLastCachedSessionMeta(): Promise<CachedSessionMeta | null> {
  if (typeof window === "undefined" || !("indexedDB" in window)) return null;
  try {
    const idb = await openErpDb();
    return await new Promise((resolve) => {
      const tx = idb.transaction(STORE_SESSION_META, "readonly");
      const store = tx.objectStore(STORE_SESSION_META);
      const lastReq = store.get(LAST_USER_KEY);
      lastReq.onsuccess = () => {
        const uid = lastReq.result as string | undefined;
        if (!uid) {
          resolve(null);
          return;
        }
        const metaReq = store.get(uid);
        metaReq.onsuccess = () => resolve((metaReq.result as CachedSessionMeta) || null);
        metaReq.onerror = () => resolve(null);
      };
      lastReq.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function clearCachedSessionMeta(): Promise<void> {
  if (typeof window === "undefined" || !("indexedDB" in window)) return;
  try {
    const idb = await openErpDb();
    await new Promise<void>((resolve) => {
      const tx = idb.transaction(STORE_SESSION_META, "readwrite");
      tx.objectStore(STORE_SESSION_META).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore
  }
}
