// Offline Transaction Outbox (IndexedDB + Optional Chrome File System Access Local Folder Mirror)
import {
  type CachedBootstrapData,
  openErpDb,
  STORE_FOLDER_HANDLES,
  STORE_OFFLINE_QUEUE,
} from "@/lib/client-cache";

export type OfflineOpKind = "invoice" | "sales_scan" | "missing_item";

export interface OfflineOperation {
  clientOpId: string;
  kind: OfflineOpKind;
  endpoint: string;
  payload: Record<string, unknown>;
  localReceiptNumber: string;
  summaryAr: string;
  totalAmount?: number;
  stockDeltas?: Array<{ itemId: string; qtyDelta: number }>;
  createdAt: string;
  status: "pending" | "syncing" | "failed";
  attempts: number;
  lastError: string;
}

interface DirectoryHandleLike {
  name: string;
  queryPermission?: (opts: { mode: "read" | "readwrite" }) => Promise<PermissionState>;
  requestPermission?: (opts: { mode: "read" | "readwrite" }) => Promise<PermissionState>;
  getDirectoryHandle: (name: string, opts?: { create?: boolean }) => Promise<DirectoryHandleLike>;
  getFileHandle: (name: string, opts?: { create?: boolean }) => Promise<FileHandleLike>;
  removeEntry?: (name: string) => Promise<void>;
}

interface FileHandleLike {
  createWritable: () => Promise<{ write: (data: string) => Promise<void>; close: () => Promise<void> }>;
}

const FOLDER_KEY = "backup_dir";
let activeFlushPromise: Promise<{ synced: number; failed: number; remaining: number }> | null = null;

export function isOfflineNetworkError(err: unknown): boolean {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return true;
  if (err instanceof TypeError) return true;
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return /failed to fetch|networkerror|load failed|network request failed|err_internet_disconnected/i.test(msg);
}

export function supportsLocalFolderPicker(): boolean {
  return (
    typeof window !== "undefined" &&
    "showDirectoryPicker" in window &&
    typeof (window as unknown as Record<string, unknown>).showDirectoryPicker === "function"
  );
}

async function readFolderHandle(): Promise<DirectoryHandleLike | null> {
  if (typeof window === "undefined" || !("indexedDB" in window)) return null;
  try {
    const idb = await openErpDb();
    return await new Promise((resolve) => {
      const tx = idb.transaction(STORE_FOLDER_HANDLES, "readonly");
      const req = tx.objectStore(STORE_FOLDER_HANDLES).get(FOLDER_KEY);
      req.onsuccess = () => resolve((req.result as DirectoryHandleLike) || null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

async function ensureWritePermission(handle: DirectoryHandleLike, prompt = false): Promise<boolean> {
  try {
    if (handle.queryPermission) {
      const state = await handle.queryPermission({ mode: "readwrite" });
      if (state === "granted") return true;
    }
    if (prompt && handle.requestPermission) {
      const res = await handle.requestPermission({ mode: "readwrite" });
      return res === "granted";
    }
  } catch {
    return false;
  }
  return false;
}

export async function getBoundLocalFolderStatus(): Promise<{
  supported: boolean;
  boundName: string | null;
  permissionGranted: boolean;
}> {
  const supported = supportsLocalFolderPicker();
  const handle = await readFolderHandle();
  if (!handle) return { supported, boundName: null, permissionGranted: false };
  const permissionGranted = await ensureWritePermission(handle, false);
  return { supported, boundName: handle.name || "Local Folder", permissionGranted };
}

export async function bindLocalBackupFolder(): Promise<{ ok: boolean; folderName?: string; error?: string }> {
  if (!supportsLocalFolderPicker()) {
    return { ok: false, error: "المتصفح الحالي لا يدعم اختيار مجلد مباشر (استخدم Google Chrome أو Edge)." };
  }
  try {
    const picker = (window as unknown as { showDirectoryPicker: (o?: unknown) => Promise<DirectoryHandleLike> })
      .showDirectoryPicker;
    const handle = await picker({ mode: "readwrite" });
    const granted = await ensureWritePermission(handle, true);
    if (!granted) {
      return { ok: false, error: "لم يتم منح صلاحية الكتابة على المجلد." };
    }
    const idb = await openErpDb();
    await new Promise<void>((resolve, reject) => {
      const tx = idb.transaction(STORE_FOLDER_HANDLES, "readwrite");
      tx.objectStore(STORE_FOLDER_HANDLES).put(handle, FOLDER_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });

    const fh = await handle.getFileHandle("README-JOE-SAHL-OFFLINE.txt", { create: true });
    const wr = await fh.createWritable();
    await wr.write(
      `مجلد النسخ المحلي التلقائي - نظام سهل السحابي (Joe Sahl ERP)\r\nتم الربط بتاريخ: ${new Date().toISOString()}\r\nتُحفظ هنا ملفات الفواتير المعلقة (pending/) والمرفوعة (synced/) تلقائياً.\r\n`
    );
    await wr.close();
    return { ok: true, folderName: handle.name };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/abort/i.test(msg)) return { ok: false, error: "تم إلغاء اختيار المجلد." };
    return { ok: false, error: msg };
  }
}

export async function unbindLocalBackupFolder(): Promise<void> {
  if (typeof window === "undefined" || !("indexedDB" in window)) return;
  try {
    const idb = await openErpDb();
    await new Promise<void>((resolve) => {
      const tx = idb.transaction(STORE_FOLDER_HANDLES, "readwrite");
      tx.objectStore(STORE_FOLDER_HANDLES).delete(FOLDER_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore
  }
}

async function mirrorOpFileToFolder(op: OfflineOperation, subdir: "pending" | "synced"): Promise<void> {
  try {
    const root = await readFolderHandle();
    if (!root) return;
    if (!(await ensureWritePermission(root, false))) return;
    const dir = await root.getDirectoryHandle(subdir, { create: true });
    const file = await dir.getFileHandle(`${op.clientOpId}.json`, { create: true });
    const wr = await file.createWritable();
    await wr.write(JSON.stringify(op, null, 2));
    await wr.close();

    if (subdir === "synced") {
      try {
        const pendingDir = await root.getDirectoryHandle("pending", { create: false });
        await pendingDir.removeEntry?.(`${op.clientOpId}.json`);
      } catch {
        // ignore if not present
      }
    }
  } catch {
    // Silent fallback: IndexedDB already holds authoritative local queue
  }
}

export async function mirrorCatalogSnapshotToFolder(bootstrap: CachedBootstrapData): Promise<boolean> {
  try {
    const root = await readFolderHandle();
    if (!root) return false;
    if (!(await ensureWritePermission(root, false))) return false;
    const file = await root.getFileHandle("catalog-snapshot.json", { create: true });
    const wr = await file.createWritable();
    await wr.write(
      JSON.stringify(
        {
          exportedAt: new Date().toISOString(),
          catalogEpoch: bootstrap.catalogEpoch,
          itemsCount: bootstrap.items.length,
          accountsCount: bootstrap.accounts.length,
          items: bootstrap.items,
          accounts: bootstrap.accounts,
        },
        null,
        2
      )
    );
    await wr.close();
    return true;
  } catch {
    return false;
  }
}

export async function listOfflineOps(): Promise<OfflineOperation[]> {
  if (typeof window === "undefined" || !("indexedDB" in window)) return [];
  try {
    const idb = await openErpDb();
    return await new Promise((resolve) => {
      const tx = idb.transaction(STORE_OFFLINE_QUEUE, "readonly");
      const req = tx.objectStore(STORE_OFFLINE_QUEUE).getAll();
      req.onsuccess = () => {
        const list = ((req.result as OfflineOperation[]) || []).sort((a, b) =>
          a.createdAt.localeCompare(b.createdAt)
        );
        resolve(list);
      };
      req.onerror = () => resolve([]);
    });
  } catch {
    return [];
  }
}

export async function enqueueOfflineOp(op: OfflineOperation): Promise<void> {
  if (typeof window === "undefined" || !("indexedDB" in window)) return;
  const idb = await openErpDb();
  await new Promise<void>((resolve, reject) => {
    const tx = idb.transaction(STORE_OFFLINE_QUEUE, "readwrite");
    tx.objectStore(STORE_OFFLINE_QUEUE).put(op);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  await mirrorOpFileToFolder(op, "pending");
}

export async function saveOfflineOp(op: OfflineOperation): Promise<void> {
  if (typeof window === "undefined" || !("indexedDB" in window)) return;
  const idb = await openErpDb();
  await new Promise<void>((resolve) => {
    const tx = idb.transaction(STORE_OFFLINE_QUEUE, "readwrite");
    tx.objectStore(STORE_OFFLINE_QUEUE).put(op);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

export async function removeOfflineOp(clientOpId: string): Promise<void> {
  if (typeof window === "undefined" || !("indexedDB" in window)) return;
  const idb = await openErpDb();
  await new Promise<void>((resolve) => {
    const tx = idb.transaction(STORE_OFFLINE_QUEUE, "readwrite");
    tx.objectStore(STORE_OFFLINE_QUEUE).delete(clientOpId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

export function applyQueuedDeltasToBootstrap(
  bootstrap: CachedBootstrapData,
  ops: OfflineOperation[]
): CachedBootstrapData {
  const activeOps = ops.filter((o) => o.stockDeltas && o.stockDeltas.length > 0);
  if (activeOps.length === 0) return bootstrap;

  const deltaMap = new Map<string, number>();
  for (const op of activeOps) {
    for (const d of op.stockDeltas || []) {
      deltaMap.set(d.itemId, (deltaMap.get(d.itemId) || 0) + d.qtyDelta);
    }
  }
  if (deltaMap.size === 0) return bootstrap;

  return {
    ...bootstrap,
    items: bootstrap.items.map((it) => {
      const delta = deltaMap.get(it.id);
      if (!delta) return it;
      return {
        ...it,
        quantity: Math.max(0, it.quantity + delta),
      };
    }),
  };
}

export async function flushOfflineQueue(opts?: {
  includeFailed?: boolean;
  onItemSynced?: (op: OfflineOperation) => void;
}): Promise<{ synced: number; failed: number; remaining: number }> {
  if (activeFlushPromise) return activeFlushPromise;

  activeFlushPromise = (async () => {
    const all = await listOfflineOps();
    const candidates = all.filter((o) =>
      opts?.includeFailed ? o.status === "pending" || o.status === "failed" || o.status === "syncing" : o.status === "pending" || o.status === "syncing"
    );
    let synced = 0;
    let failed = 0;

    for (const op of candidates) {
      if (typeof navigator !== "undefined" && navigator.onLine === false) break;
      await saveOfflineOp({ ...op, status: "syncing" });
      try {
        const res = await fetch(op.endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...op.payload,
            clientOpId: op.clientOpId,
            offlineCreatedAt: op.createdAt,
          }),
        });

        if (res.ok) {
          await removeOfflineOp(op.clientOpId);
          await mirrorOpFileToFolder({ ...op, status: "pending" }, "synced");
          synced++;
          opts?.onItemSynced?.(op);
          continue;
        }

        if (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429) {
          const errBody = await res.json().catch(() => ({}));
          await saveOfflineOp({
            ...op,
            status: "failed",
            attempts: op.attempts + 1,
            lastError: String(errBody.error || `HTTP ${res.status}`),
          });
          failed++;
          continue;
        }

        // Transient server/5xx error -> leave pending and stop
        await saveOfflineOp({
          ...op,
          status: "pending",
          attempts: op.attempts + 1,
          lastError: `خطأ مؤقت بالسيرفر (${res.status})`,
        });
        break;
      } catch (err) {
        if (isOfflineNetworkError(err)) {
          await saveOfflineOp({ ...op, status: "pending" });
          break;
        }
        await saveOfflineOp({
          ...op,
          status: "failed",
          attempts: op.attempts + 1,
          lastError: err instanceof Error ? err.message : "خطأ غير متوقع",
        });
        failed++;
      }
    }

    const left = await listOfflineOps();
    return { synced, failed, remaining: left.length };
  })().finally(() => {
    activeFlushPromise = null;
  });

  return activeFlushPromise;
}
