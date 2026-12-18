"use client";

import React, { useCallback, useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { SahlPageHeader } from "@/components/SahlPageHeader";
import { useErp } from "@/context/ErpContext";
import { RefreshCw, Download, Database, UploadCloud, ArrowDownToLine, WifiOff, FolderOpen } from "lucide-react";

export default function SyncAndBackupPage() {
  const {
    canAction,
    fmtDateTime,
    fmtNum,
    refreshSessionAndData,
    isOffline,
    swReady,
    offlineQueue,
    offlineSyncing,
    boundFolderName,
    folderSupported,
    syncOfflineNow,
    connectLocalFolder,
    disconnectLocalFolder,
    warmOfflineAssets,
  } = useErp();

  const [syncData, setSyncData] = useState<{
    joeStoreConnected: boolean;
    stats: { total: number; linked: number };
    outbox: Array<Record<string, unknown>>;
    syncedOrders: Array<Record<string, unknown>>;
  }>({ joeStoreConnected: false, stats: { total: 0, linked: 0 }, outbox: [], syncedOrders: [] });

  const [snapshots, setSnapshots] = useState<Array<Record<string, unknown>>>([]);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  const loadAll = useCallback(async () => {
    if (isOffline) return;
    try {
      const [sRes, bRes] = await Promise.all([
        fetch("/api/sync", { cache: "no-store" }),
        fetch("/api/backup", { cache: "no-store" }),
      ]);
      if (sRes.ok) setSyncData(await sRes.json());
      if (bRes.ok) {
        const b = await bRes.json();
        setSnapshots(b.snapshots || []);
      }
    } catch {
      // Offline mode: sync dashboard stays readable via offline card & IndexedDB queue
    }
  }, [isOffline]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function runSyncAction(action: "flush" | "import" | "pull_orders" | "push_all") {
    setBusy(true);
    setMsg("");
    try {
      const res = await fetch("/api/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const d = await res.json();
      setMsg(d.message || `تم التنفيذ: تم مزامنة ${d.synced ?? 0} | فشل ${d.failed ?? 0}`);
      await refreshSessionAndData(true);
      await loadAll();
    } finally {
      setBusy(false);
    }
  }

  return (
    <AppShell pageKey="sync" title="مراقب ومزامنة Joe Store والنسخ الاحتياطي">
      <div className="space-y-3 text-xs">
        <SahlPageHeader title="مراقب ومزامنة Joe Store والأوفلاين" onRefresh={() => void loadAll()} />
        {/* Connection & Stats Banner */}
        <div className="bg-white p-4 rounded-2xl border border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className={`w-3 h-3 rounded-full ${syncData.joeStoreConnected ? "bg-emerald-500" : "bg-amber-500"}`} />
              <h2 className="font-extrabold text-sm text-slate-900">
                حالة ربط Joe Store المباشر: {syncData.joeStoreConnected ? "متصل (Live Sync Active)" : "في وضع Outbox (أضف JOE_STORE_DATABASE_URL في Vercel للتشغيل اللحظي)"}
              </h2>
            </div>
            <p className="text-slate-500">
              الأصناف المربوطة بالموقع: <strong>{fmtNum(syncData.stats.linked)}</strong> من أصل{" "}
              <strong>{fmtNum(syncData.stats.total)}</strong> صنف.
            </p>
          </div>

          {canAction("sync.manage") && (
            <div className="flex flex-wrap gap-2">
              <button disabled={busy} onClick={() => void runSyncAction("flush")} className="px-3 py-2 rounded-xl bg-blue-700 text-white font-bold flex items-center gap-1">
                <RefreshCw className="w-3.5 h-3.5" /> تنفيذ المعلق
              </button>
              <button disabled={busy} onClick={() => void runSyncAction("pull_orders")} className="px-3 py-2 rounded-xl bg-indigo-600 text-white font-bold flex items-center gap-1">
                <ArrowDownToLine className="w-3.5 h-3.5" /> سحب طلبات Joe Store
              </button>
              <button disabled={busy} onClick={() => void runSyncAction("push_all")} className="px-3 py-2 rounded-xl bg-emerald-600 text-white font-bold flex items-center gap-1">
                <UploadCloud className="w-3.5 h-3.5" /> دفع كل الأرصدة للموقع
              </button>
              <button disabled={busy} onClick={() => void runSyncAction("import")} className="px-3 py-2 rounded-xl bg-slate-800 text-white font-bold">
                استيراد من Joe Store
              </button>
            </div>
          )}
        </div>

        {msg && <div className="bg-blue-50 border border-blue-200 text-blue-900 px-4 py-2.5 rounded-xl font-bold">{msg}</div>}

        {/* PWA Offline Mode & Local Device Folder Card */}
        <div className="bg-white p-4 rounded-2xl border border-indigo-200 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-extrabold text-sm flex items-center gap-1.5 text-indigo-950">
                <WifiOff className="w-4 h-4 text-indigo-700" />
                <span>وضع العمل الأوفلاين (PWA) والحفظ في مجلد محلي على الجهاز</span>
              </h3>
              <p className="text-slate-500 mt-0.5">
                Service Worker: <strong className={swReady ? "text-emerald-700" : "text-amber-700"}>{swReady ? "مثبت وجاهز للأوفلاين" : "جاري التثبيت"}</strong>
                {" · "}العمليات المعلقة أوفلاين: <strong>{fmtNum(offlineQueue.length)}</strong>
                {boundFolderName && (
                  <>
                    {" · "}المجلد المحلي المربوط: <strong className="text-amber-800">{boundFolderName}</strong>
                  </>
                )}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                disabled={isOffline}
                onClick={async () => {
                  const r = await warmOfflineAssets();
                  setMsg(r.ok ? `تم تخزين شاشات الأوفلاين وكتالوج الأصناف محلياً بنجاح.` : "تم تحديث الكاش المحلي.");
                }}
                className="px-3 py-1.5 rounded-xl bg-blue-700 text-white font-bold disabled:opacity-50"
              >
                تجهيز شاشات الأوفلاين
              </button>
              {folderSupported && (
                <button
                  onClick={async () => {
                    const r = await connectLocalFolder();
                    setMsg(r.ok ? `تم ربط المجلد المحلي: ${r.folderName}` : r.error || "تعذر ربط المجلد");
                  }}
                  className="px-3 py-1.5 rounded-xl bg-amber-600 text-white font-bold flex items-center gap-1"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  <span>{boundFolderName ? "تغيير فولدر الجهاز" : "اختيار فولدر على الجهاز"}</span>
                </button>
              )}
              {boundFolderName && (
                <button
                  onClick={() => void disconnectLocalFolder()}
                  className="px-3 py-1.5 rounded-xl bg-slate-200 text-slate-800 font-bold"
                >
                  فصل الفولدر
                </button>
              )}
              {offlineQueue.length > 0 && !isOffline && (
                <button
                  disabled={offlineSyncing}
                  onClick={() => void syncOfflineNow(true)}
                  className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white font-bold"
                >
                  {offlineSyncing ? "جاري الرفع..." : `رفع العمليات الأوفلاين (${offlineQueue.length})`}
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Backups Section */}
        {canAction("backup.manage") && (
          <div className="bg-white p-4 rounded-2xl border border-slate-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-extrabold text-sm flex items-center gap-1.5">
                <Database className="w-4 h-4 text-emerald-700" />
                <span>النسخ الاحتياطي الفوري (Backup Export)</span>
              </h3>
              <div className="flex gap-2">
                <a href="/api/backup?download=json" className="px-3.5 py-2 rounded-xl bg-emerald-600 text-white font-bold flex items-center gap-1">
                  <Download className="w-3.5 h-3.5" /> تنزيل نسخة JSON كاملة
                </a>
                <a href="/api/backup?download=sql" className="px-3.5 py-2 rounded-xl bg-slate-800 text-white font-bold flex items-center gap-1">
                  <Download className="w-3.5 h-3.5" /> تنزيل نسخة SQL كاملة
                </a>
              </div>
            </div>

            <div className="overflow-x-auto max-h-48">
              <table className="w-full text-right">
                <thead className="bg-slate-50 border-b font-bold">
                  <tr>
                    <th className="p-2">التاريخ</th>
                    <th className="p-2">السبب</th>
                    <th className="p-2">اسم الملف</th>
                    <th className="p-2">الجداول / الصفوف</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {snapshots.map((sn) => (
                    <tr key={String(sn.id)}>
                      <td className="p-2">{fmtDateTime(String(sn.createdAt))}</td>
                      <td className="p-2 font-bold">{String(sn.triggerReason)}</td>
                      <td className="p-2 font-mono">{String(sn.fileName)}</td>
                      <td className="p-2">{String(sn.tablesCount)} جدول / {fmtNum(Number(sn.totalRows))} صف</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Outbox Queue */}
        <div className="bg-white p-4 rounded-2xl border border-slate-200 space-y-2 overflow-x-auto">
          <h3 className="font-extrabold text-sm">طابور مراقبة التزامن (Outbox Monitor)</h3>
          <table className="w-full text-right">
            <thead className="bg-slate-50 border-b font-bold">
              <tr>
                <th className="p-2">التوقيت</th>
                <th className="p-2">الصنف</th>
                <th className="p-2">الكمية المرسلة</th>
                <th className="p-2">حالة الموقع</th>
                <th className="p-2">المصدر</th>
                <th className="p-2">الحالة</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {syncData.outbox.map((o) => (
                <tr key={String(o.id)}>
                  <td className="p-2">{fmtDateTime(String(o.createdAt))}</td>
                  <td className="p-2 font-bold">{String(o.itemName)}</td>
                  <td className="p-2 font-bold">{String(o.newStock)}</td>
                  <td className="p-2">{o.newIsActive ? "Active (معروض)" : "Inactive (مغلق)"}</td>
                  <td className="p-2">{String(o.triggerSource)}</td>
                  <td className="p-2">
                    <span className={`px-2 py-0.5 rounded-full font-bold ${o.status === "synced" ? "bg-emerald-100 text-emerald-800" : o.status === "failed" ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-800"}`}>
                      {String(o.status)}
                    </span>
                  </td>
                </tr>
              ))}
              {syncData.outbox.length === 0 && (
                <tr>
                  <td colSpan={6} className="p-6 text-center text-slate-400">لا توجد أحداث مزامنة مسجلة بعد.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </AppShell>
  );
}
