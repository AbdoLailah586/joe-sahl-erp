"use client";

import React, { useEffect, useState } from "react";
import { useErp } from "@/context/ErpContext";
import { SCREEN_COLUMNS_CATALOG } from "@/lib/constants";
import { Columns, Eye, LayoutGrid, List, SplitSquareHorizontal, Save, Trash2, ArrowUp, ArrowDown, Kanban } from "lucide-react";

export type ViewMode = "compact_table" | "comfortable_table" | "cards" | "split" | "kanban";

export interface SavedViewRecord {
  id: string;
  userId: string | null;
  screenKey: string;
  name: string;
  viewMode: ViewMode;
  visibleColumns: string[];
  columnOrder: string[];
  hiddenWidgets: string[];
  isDefault: boolean;
}

export interface ActiveViewConfig {
  viewMode: ViewMode;
  visibleColumns: string[];
  columnOrder: string[];
  hiddenWidgets: string[];
}

export function ViewCustomizerBar({
  screenKey,
  widgetOptions = [],
  value,
  onChange,
}: {
  screenKey: string;
  widgetOptions?: { key: string; labelAr: string }[];
  value: ActiveViewConfig;
  onChange: (next: ActiveViewConfig) => void;
}) {
  const { hiddenCols, effectiveUser, isOffline } = useErp();
  const [views, setViews] = useState<SavedViewRecord[]>([]);
  const [panelOpen, setPanelOpen] = useState<"columns" | "views" | "widgets" | null>(null);
  const [newViewName, setNewViewName] = useState("");
  const [saveShared, setSaveShared] = useState(false);

  const restricted = hiddenCols(screenKey);
  const availableCols = (SCREEN_COLUMNS_CATALOG[screenKey] || []).filter((c) => !restricted.has(c.key));

  useEffect(() => {
    const cacheKey = `sahl_views_${screenKey}`;
    const applyViewsList = (list: SavedViewRecord[]) => {
      setViews(list);
      const def = list.find((v) => v.isDefault) || list[0];
      if (def) {
        onChange({
          viewMode: def.viewMode,
          visibleColumns: def.visibleColumns.filter((c) => !restricted.has(c)),
          columnOrder: def.columnOrder.filter((c) => !restricted.has(c)),
          hiddenWidgets: def.hiddenWidgets || [],
        });
      }
    };

    try {
      const cachedRaw = typeof window !== "undefined" ? localStorage.getItem(cacheKey) : null;
      if (cachedRaw) {
        const cachedList = JSON.parse(cachedRaw) as SavedViewRecord[];
        if (Array.isArray(cachedList) && cachedList.length > 0) {
          applyViewsList(cachedList);
        }
      }
    } catch {
      // ignore localStorage parse error
    }

    if (isOffline) return;

    void (async () => {
      try {
        const res = await fetch(`/api/views?screenKey=${screenKey}`, { cache: "no-store" });
        if (!res.ok) return;
        const data = await res.json();
        const list: SavedViewRecord[] = data.views || [];
        if (typeof window !== "undefined") {
          try {
            localStorage.setItem(cacheKey, JSON.stringify(list));
          } catch {
            // ignore storage quota
          }
        }
        applyViewsList(list);
      } catch {
        // Offline / transient network failure — cached layout already applied
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screenKey, isOffline]);

  function toggleCol(colKey: string) {
    const exists = value.visibleColumns.includes(colKey);
    const nextVis = exists ? value.visibleColumns.filter((c) => c !== colKey) : [...value.visibleColumns, colKey];
    const nextOrder = value.columnOrder.includes(colKey) ? value.columnOrder : [...value.columnOrder, colKey];
    onChange({ ...value, visibleColumns: nextVis, columnOrder: nextOrder });
  }

  function moveCol(colKey: string, dir: -1 | 1) {
    const order = value.columnOrder.length ? [...value.columnOrder] : availableCols.map((c) => c.key);
    const idx = order.indexOf(colKey);
    if (idx === -1) return;
    const swapIdx = idx + dir;
    if (swapIdx < 0 || swapIdx >= order.length) return;
    [order[idx], order[swapIdx]] = [order[swapIdx], order[idx]];
    onChange({ ...value, columnOrder: order });
  }

  function toggleWidget(wKey: string) {
    const hidden = value.hiddenWidgets.includes(wKey);
    onChange({
      ...value,
      hiddenWidgets: hidden ? value.hiddenWidgets.filter((w) => w !== wKey) : [...value.hiddenWidgets, wKey],
    });
  }

  async function saveCurrentView() {
    if (!newViewName.trim()) return;
    const res = await fetch("/api/views", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        screenKey,
        name: newViewName.trim(),
        viewMode: value.viewMode,
        visibleColumns: value.visibleColumns,
        columnOrder: value.columnOrder,
        hiddenWidgets: value.hiddenWidgets,
        shared: saveShared,
      }),
    });
    if (res.ok) {
      setNewViewName("");
      const reload = await fetch(`/api/views?screenKey=${screenKey}`, { cache: "no-store" });
      if (reload.ok) {
        const d = await reload.json();
        setViews(d.views || []);
      }
      setPanelOpen(null);
    }
  }

  async function deleteView(id: string) {
    await fetch(`/api/views?id=${id}`, { method: "DELETE" });
    setViews((prev) => prev.filter((v) => v.id !== id));
  }

  const orderedCols = [...availableCols].sort((a, b) => {
    const ia = value.columnOrder.indexOf(a.key);
    const ib = value.columnOrder.indexOf(b.key);
    if (ia === -1 && ib === -1) return 0;
    if (ia === -1) return 1;
    if (ib === -1) return -1;
    return ia - ib;
  });

  return (
    <div className="no-print relative flex flex-wrap items-center gap-1.5 bg-[#F5F6F8] border border-[#D4D8DF] rounded-[3px] px-2 py-1">
      {/* View Modes */}
      <div className="flex items-center gap-0.5 bg-[#E4E7EC] p-0.5 rounded-[2px]">
        {(
          [
            { mode: "compact_table", label: "مضغوط", icon: <List className="w-3.5 h-3.5" /> },
            { mode: "comfortable_table", label: "مريح", icon: <List className="w-3.5 h-3.5" /> },
            { mode: "cards", label: "كروت", icon: <LayoutGrid className="w-3.5 h-3.5" /> },
            { mode: "split", label: "مقسوم", icon: <SplitSquareHorizontal className="w-3.5 h-3.5" /> },
            { mode: "kanban", label: "لوحة", icon: <Kanban className="w-3.5 h-3.5" /> },
          ] as { mode: ViewMode; label: string; icon: React.ReactNode }[]
        ).map((m) => (
          <button
            key={m.mode}
            onClick={() => onChange({ ...value, viewMode: m.mode })}
            className={`flex items-center gap-1 px-2 py-1 rounded-[2px] text-[11px] font-bold transition ${
              value.viewMode === m.mode ? "bg-[#19B250] text-white" : "text-slate-700 hover:bg-white/70"
            }`}
          >
            {m.icon}
            <span className="hidden sm:inline">{m.label}</span>
          </button>
        ))}
      </div>

      {/* Columns Toggle (Sahl Triangular Columns Menu + Drag/Order) */}
      {availableCols.length > 0 && (
        <button
          onClick={() => setPanelOpen(panelOpen === "columns" ? null : "columns")}
          className={`flex items-center gap-1 px-2 py-1 rounded-[2px] text-[11px] font-bold border ${
            panelOpen === "columns" ? "bg-[#26A9E0] border-[#1F95C7] text-white" : "bg-white border-[#CBD2DC] text-slate-700 hover:bg-slate-50"
          }`}
        >
          <Columns className="w-3.5 h-3.5" />
          <span>الأعمدة ({value.visibleColumns.length})</span>
        </button>
      )}

      {/* Widgets Visibility */}
      {widgetOptions.length > 0 && (
        <button
          onClick={() => setPanelOpen(panelOpen === "widgets" ? null : "widgets")}
          className={`flex items-center gap-1 px-2 py-1 rounded-[2px] text-[11px] font-bold border ${
            panelOpen === "widgets" ? "bg-[#26A9E0] border-[#1F95C7] text-white" : "bg-white border-[#CBD2DC] text-slate-700 hover:bg-slate-50"
          }`}
        >
          <Eye className="w-3.5 h-3.5" />
          <span>العناصر</span>
        </button>
      )}

      {/* Saved Views Presets */}
      <button
        onClick={() => setPanelOpen(panelOpen === "views" ? null : "views")}
        className={`flex items-center gap-1 px-2 py-1 rounded-[2px] text-[11px] font-bold border ${
          panelOpen === "views" ? "bg-[#26A9E0] border-[#1F95C7] text-white" : "bg-white border-[#CBD2DC] text-slate-700 hover:bg-slate-50"
        }`}
      >
        <Save className="w-3.5 h-3.5" />
        <span>قوالب ({views.length})</span>
      </button>

      {/* Dropdown Popovers */}
      {panelOpen === "columns" && (
        <div className="absolute top-12 right-2 z-40 w-80 bg-white rounded-2xl shadow-xl border border-slate-200 p-3 space-y-2 max-h-96 overflow-y-auto">
          <div className="flex items-center justify-between border-b pb-2">
            <span className="text-xs font-bold text-slate-800">إظهار / إخفاء وترتيب الأعمدة</span>
            <button onClick={() => setPanelOpen(null)} className="text-xs text-blue-700 font-bold">
              تم
            </button>
          </div>
          {orderedCols.map((c) => {
            const checked = value.visibleColumns.includes(c.key);
            return (
              <div key={c.key} className="flex items-center justify-between text-xs py-1 px-1.5 rounded hover:bg-slate-50">
                <label className="flex items-center gap-2 cursor-pointer flex-1">
                  <input type="checkbox" checked={checked} onChange={() => toggleCol(c.key)} className="rounded" />
                  <span className="font-medium text-slate-800">{c.labelAr}</span>
                </label>
                <div className="flex items-center gap-1">
                  <button onClick={() => moveCol(c.key, -1)} className="p-1 text-slate-400 hover:text-slate-700" title="أعلى">
                    <ArrowUp className="w-3 h-3" />
                  </button>
                  <button onClick={() => moveCol(c.key, 1)} className="p-1 text-slate-400 hover:text-slate-700" title="أسفل">
                    <ArrowDown className="w-3 h-3" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {panelOpen === "widgets" && (
        <div className="absolute top-12 right-24 z-40 w-64 bg-white rounded-2xl shadow-xl border border-slate-200 p-3 space-y-2">
          <div className="flex items-center justify-between border-b pb-2">
            <span className="text-xs font-bold text-slate-800">إظهار / إخفاء أقسام الشاشة</span>
            <button onClick={() => setPanelOpen(null)} className="text-xs text-blue-700 font-bold">
              تم
            </button>
          </div>
          {widgetOptions.map((w) => (
            <label key={w.key} className="flex items-center gap-2 text-xs py-1 cursor-pointer">
              <input
                type="checkbox"
                checked={!value.hiddenWidgets.includes(w.key)}
                onChange={() => toggleWidget(w.key)}
              />
              <span>{w.labelAr}</span>
            </label>
          ))}
        </div>
      )}

      {panelOpen === "views" && (
        <div className="absolute top-12 right-40 z-40 w-80 bg-white rounded-2xl shadow-xl border border-slate-200 p-3 space-y-3">
          <div className="flex items-center justify-between border-b pb-2">
            <span className="text-xs font-bold text-slate-800">قوالب العرض المحفوظة</span>
            <button onClick={() => setPanelOpen(null)} className="text-xs text-blue-700 font-bold">
              إغلاق
            </button>
          </div>
          <div className="space-y-1.5 max-h-48 overflow-y-auto">
            {views.map((v) => (
              <div key={v.id} className="flex items-center justify-between gap-2 bg-slate-50 px-2.5 py-1.5 rounded-lg text-xs">
                <button
                  onClick={() => {
                    onChange({
                      viewMode: v.viewMode,
                      visibleColumns: v.visibleColumns.filter((c) => !restricted.has(c)),
                      columnOrder: v.columnOrder.filter((c) => !restricted.has(c)),
                      hiddenWidgets: v.hiddenWidgets || [],
                    });
                    setPanelOpen(null);
                  }}
                  className="font-semibold text-blue-800 hover:underline text-right flex-1"
                >
                  {v.name} {v.userId === null ? "(عام)" : ""}
                </button>
                {(v.userId === effectiveUser?.id || effectiveUser?.isFullAdmin) && (
                  <button onClick={() => void deleteView(v.id)} className="text-red-500 hover:text-red-700">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
          <div className="border-t pt-2 space-y-2">
            <input
              type="text"
              value={newViewName}
              onChange={(e) => setNewViewName(e.target.value)}
              placeholder="اسم العرض الجديد (مثلاً: عرض الشيخ)"
              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
            />
            {effectiveUser?.isFullAdmin && (
              <label className="flex items-center gap-2 text-xs text-slate-600">
                <input type="checkbox" checked={saveShared} onChange={(e) => setSaveShared(e.target.checked)} />
                <span>حفظ كقالب عام متاح لجميع المستخدمين</span>
              </label>
            )}
            <button
              onClick={() => void saveCurrentView()}
              className="w-full py-1.5 rounded-lg bg-blue-700 text-white text-xs font-bold hover:bg-blue-800"
            >
              حفظ الإعدادات الحالية كقالب
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
