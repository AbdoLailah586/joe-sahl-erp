// Browser-side IndexedDB Cache to eliminate Neon/Vercel polling and enable 0ms POS search.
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
  weightedAvgCost?: number;
  lastPurchasePrice?: number;
  lastPurchaseNetPrice?: number;
  quantity: number;
  reservedQuantity: number;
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

const DB_NAME = "joe_sahl_erp_cache";
const STORE_NAME = "bootstrap";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE_NAME)) {
        req.result.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function readCachedBootstrap(userId: string): Promise<CachedBootstrapData | null> {
  if (typeof window === "undefined" || !("indexedDB" in window)) return null;
  try {
    const idb = await openDb();
    return await new Promise((resolve) => {
      const tx = idb.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(userId);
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
    const idb = await openDb();
    await new Promise<void>((resolve) => {
      const tx = idb.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(data, userId);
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
    const idb = await openDb();
    await new Promise<void>((resolve) => {
      const tx = idb.transaction(STORE_NAME, "readwrite");
      if (userId) {
        tx.objectStore(STORE_NAME).delete(userId);
      } else {
        tx.objectStore(STORE_NAME).clear();
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore
  }
}
