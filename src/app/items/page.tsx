"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AppShell } from "@/components/AppShell";
import { useErp } from "@/context/ErpContext";
import { ViewCustomizerBar, type ActiveViewConfig } from "@/components/ViewCustomizerBar";
import type { CachedItem } from "@/lib/client-cache";
import { buildBarcodeSvgString } from "@/lib/barcode";
import {
  Plus,
  Search,
  Edit3,
  Trash2,
  Printer,
  BarChart3,
  ArrowUpDown,
  ChevronRight,
  ChevronLeft,
  X,
} from "lucide-react";

type CardTab = "general" | "opening" | "units" | "more";

export default function ItemsPage() {
  const {
    bootstrap,
    canAction,
    hiddenCols,
    fmtCurrency,
    fmtQty,
    fmtNum,
    beep,
    refreshSessionAndData,
  } = useErp();

  const items = bootstrap?.items || [];
  const categories = bootstrap?.categories || [];
  const units = bootstrap?.units || [];
  const priceTiers = bootstrap?.priceTiers || [];

  const [categoryFilter, setCategoryFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState<{ key: string; dir: "asc" | "desc" }>({ key: "itemNumber", dir: "asc" });
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [barcodePrintItems, setBarcodePrintItems] = useState<CachedItem[]>([]);

  const [viewConfig, setViewConfig] = useState<ActiveViewConfig>({
    viewMode: "compact_table",
    visibleColumns: ["itemNumber", "barcode", "nameAr", "categoryName", "unitName", "quantity", "defaultSellPrice", "weightedAvgCost", "joeStoreStatus"],
    columnOrder: ["itemNumber", "code", "barcode", "nameAr", "categoryName", "unitName", "quantity", "reservedQuantity", "defaultSellPrice", "wholesalePrice", "minSellPrice", "weightedAvgCost", "lastPurchasePrice", "lastPurchaseNetPrice", "expectedProfit", "joeStoreStatus"],
    hiddenWidgets: [],
  });

  // 4-Tab Sahl Item Card Modal
  const [cardOpen, setCardOpen] = useState(false);
  const [cardMode, setCardMode] = useState<"create" | "edit">("create");
  const [cardTab, setCardTab] = useState<CardTab>("general");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formNameAr, setFormNameAr] = useState("");
  const [formNameEn, setFormNameEn] = useState("");
  const [formCatId, setFormCatId] = useState("");
  const [formNewCat, setFormNewCat] = useState("");
  const [formSellPrice, setFormSellPrice] = useState(0);
  const [formTierPrices, setFormTierPrices] = useState<Record<string, number>>({});
  const [formMinSell, setFormMinSell] = useState(0);
  const [formDiscPct, setFormDiscPct] = useState(0);
  const [formOpeningQty, setFormOpeningQty] = useState(0);
  const [formOpeningCost, setFormOpeningCost] = useState(0);
  const [formUnitId, setFormUnitId] = useState("unit-piece");
  const [formBarcode, setFormBarcode] = useState("");
  const [formCode, setFormCode] = useState("");
  const [formSpecs, setFormSpecs] = useState("");
  const [formReorder, setFormReorder] = useState(3);
  const [cardMsg, setCardMsg] = useState("");

  const showCosts = canAction("items.view_cost");
  const restricted = hiddenCols("items");
  const visibleCols = viewConfig.visibleColumns.filter((c) => !restricted.has(c));

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = items.filter((i) => {
      if (categoryFilter !== "all" && i.categoryId !== categoryFilter) return false;
      if (q) {
        const hay = `${i.itemNumber} ${i.code || ""} ${i.barcode || ""} ${i.nameAr} ${i.nameEn}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      const va = (a as unknown as Record<string, unknown>)[sortBy.key];
      const vb = (b as unknown as Record<string, unknown>)[sortBy.key];
      const cmp =
        typeof va === "number" && typeof vb === "number"
          ? va - vb
          : String(va ?? "").localeCompare(String(vb ?? ""), "ar");
      return sortBy.dir === "asc" ? cmp : -cmp;
    });

    return list;
  }, [items, categoryFilter, search, sortBy]);

  useEffect(() => {
    if (viewConfig.viewMode === "split" && !selectedItemId && filtered[0]) {
      setSelectedItemId(filtered[0].id);
    }
  }, [viewConfig.viewMode, filtered, selectedItemId]);

  const splitItem = useMemo(() => filtered.find((i) => i.id === selectedItemId) || null, [filtered, selectedItemId]);

  function openNewCard(duplicateFrom?: CachedItem) {
    setCardMode("create");
    setEditingId(null);
    setCardTab("general");
    setCardMsg("");
    if (duplicateFrom) {
      setFormNameAr(duplicateFrom.nameAr);
      setFormNameEn(duplicateFrom.nameEn);
      setFormCatId(duplicateFrom.categoryId || "");
      setFormSellPrice(duplicateFrom.defaultSellPrice);
      setFormTierPrices(duplicateFrom.tierPrices || {});
      setFormMinSell(duplicateFrom.minSellPrice);
      setFormDiscPct(duplicateFrom.defaultDiscountPct);
      setFormUnitId(duplicateFrom.unitId || "unit-piece");
      setFormOpeningQty(0);
      setFormOpeningCost(duplicateFrom.weightedAvgCost || 0);
      setFormBarcode("");
      setFormCode("");
      setFormSpecs("");
    } else {
      setFormNameAr("");
      setFormNameEn("");
      setFormCatId(categories[0]?.id || "");
      setFormNewCat("");
      setFormSellPrice(0);
      setFormTierPrices({});
      setFormMinSell(0);
      setFormDiscPct(0);
      setFormOpeningQty(0);
      setFormOpeningCost(0);
      setFormUnitId("unit-piece");
      setFormBarcode("");
      setFormCode("");
      setFormSpecs("");
      setFormReorder(3);
    }
    setCardOpen(true);
  }

  function openEditCard(it: CachedItem) {
    setCardMode("edit");
    setEditingId(it.id);
    setCardTab("general");
    setCardMsg("");
    setFormNameAr(it.nameAr);
    setFormNameEn(it.nameEn);
    setFormCatId(it.categoryId || "");
    setFormNewCat("");
    setFormSellPrice(it.defaultSellPrice);
    setFormTierPrices(it.tierPrices || {});
    setFormMinSell(it.minSellPrice);
    setFormDiscPct(it.defaultDiscountPct);
    setFormOpeningQty(it.quantity);
    setFormOpeningCost(it.weightedAvgCost || 0);
    setFormUnitId(it.unitId || "unit-piece");
    setFormBarcode(it.barcode || "");
    setFormCode(it.code || "");
    setFormSpecs("");
    setCardOpen(true);
  }

  async function saveCard(after: "close" | "new" | "duplicate") {
    if (!formNameAr.trim()) {
      setCardMsg("اسم الصنف مطلوب");
      return;
    }
    setCardMsg("");
    const tierPayload = { ...formTierPrices, "tier-retail": formSellPrice };

    if (cardMode === "create") {
      const res = await fetch("/api/items", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nameAr: formNameAr,
          nameEn: formNameEn,
          categoryId: formNewCat ? null : formCatId || null,
          newCategoryName: formNewCat || undefined,
          defaultSellPrice: formSellPrice,
          tierPrices: tierPayload,
          minSellPrice: formMinSell,
          defaultDiscountPct: formDiscPct,
          openingQty: formOpeningQty,
          openingCost: formOpeningCost,
          unitId: formUnitId,
          barcode: formBarcode || undefined,
          code: formCode || undefined,
          specsText: formSpecs,
          reorderPoint: formReorder,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        setCardMsg(d.error || "فشل الحفظ");
        return;
      }
      beep("save");
      await refreshSessionAndData(true);
      if (after === "close") setCardOpen(false);
      else if (after === "new") openNewCard();
      else {
        // Video 1: Save & Duplicate keeps name, price, category, unit!
        setFormBarcode("");
        setFormCode("");
        setCardMsg("تم الحفظ وفتح نسخة مكررة!");
      }
    } else if (editingId) {
      const res = await fetch("/api/items", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: editingId,
          nameAr: formNameAr,
          nameEn: formNameEn,
          categoryId: formCatId || null,
          defaultSellPrice: formSellPrice,
          tierPrices: tierPayload,
          minSellPrice: formMinSell,
          defaultDiscountPct: formDiscPct,
          unitId: formUnitId,
          barcode: formBarcode || null,
          code: formCode || null,
          specsText: formSpecs,
          reorderPoint: formReorder,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        setCardMsg(d.error || "فشل التحديث");
        return;
      }
      beep("save");
      await refreshSessionAndData(true);
      if (after === "close") setCardOpen(false);
      else openNewCard();
    }
  }

  async function deleteItem(it: CachedItem) {
    if (!confirm(`هل أنت متأكد من حذف الصنف «${it.nameAr}»؟`)) return;
    const res = await fetch(`/api/items?id=${it.id}`, { method: "DELETE" });
    const d = await res.json();
    if (!res.ok) {
      alert(d.error || "تعذر الحذف");
      return;
    }
    await refreshSessionAndData(true);
  }

  function navigateEdit(step: -1 | 1) {
    if (!editingId) return;
    const idx = filtered.findIndex((i) => i.id === editingId);
    const target = filtered[idx + step];
    if (target) openEditCard(target);
  }

  const colHeaders: Record<string, string> = {
    itemNumber: "رقم",
    code: "الكود",
    barcode: "الباركود",
    nameAr: "اسم الصنف",
    categoryName: "التصنيف",
    unitName: "الوحدة",
    quantity: "الكمية",
    reservedQuantity: "محجوز",
    defaultSellPrice: "سعر البيع",
    wholesalePrice: "سعر الجملة",
    minSellPrice: "أقل سعر",
    weightedAvgCost: "متوسط الشراء",
    lastPurchasePrice: "آخر شراء",
    lastPurchaseNetPrice: "آخر شراء صافي",
    expectedProfit: "الربح المتوقع",
    joeStoreStatus: "Joe Store",
  };

  function toggleSort(key: string) {
    setSortBy((prev) => (prev.key === key ? { key, dir: prev.dir === "asc" ? "desc" : "asc" } : { key, dir: "asc" }));
  }

  function renderCell(it: CachedItem, colKey: string) {
    switch (colKey) {
      case "itemNumber":
        return <span className="font-mono text-slate-500">#{it.itemNumber}</span>;
      case "code":
        return <span className="font-mono text-[11px]">{it.code || "—"}</span>;
      case "barcode":
        return <span className="font-mono text-[11px]">{it.barcode || "—"}</span>;
      case "nameAr":
        return (
          <Link href={`/items/${it.id}`} className="font-bold text-blue-900 hover:underline">
            {it.nameAr}
          </Link>
        );
      case "categoryName":
        return <span className="px-2 py-0.5 rounded-full bg-slate-100 text-[11px]">{it.categoryName}</span>;
      case "unitName":
        return it.unitName;
      case "quantity":
        return (
          <span
            className={`font-extrabold ${
              it.quantity <= 0 ? "text-red-600" : it.quantity <= 3 ? "text-amber-600" : "text-emerald-700"
            }`}
          >
            {fmtQty(it.quantity)}
          </span>
        );
      case "reservedQuantity":
        return <span className="text-amber-700 font-bold">{fmtQty(it.reservedQuantity)}</span>;
      case "defaultSellPrice":
        return <span className="font-bold text-blue-800">{fmtCurrency(it.defaultSellPrice)}</span>;
      case "wholesalePrice":
        return fmtCurrency(it.tierPrices?.["tier-wholesale"] ?? it.defaultSellPrice);
      case "minSellPrice":
        return fmtCurrency(it.minSellPrice);
      case "weightedAvgCost":
        return fmtCurrency(it.weightedAvgCost);
      case "lastPurchasePrice":
        return fmtCurrency(it.lastPurchasePrice);
      case "lastPurchaseNetPrice":
        return fmtCurrency(it.lastPurchaseNetPrice);
      case "expectedProfit":
        return <span className="text-emerald-700 font-bold">{fmtCurrency((it.defaultSellPrice || 0) - (it.weightedAvgCost || 0))}</span>;
      case "joeStoreStatus":
        return it.joeStoreProductId ? (
          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${it.quantity > 0 ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-700"}`}>
            {it.quantity > 0 ? "متاح بالموقع" : "مغلق لنفاده"}
          </span>
        ) : (
          <span className="text-slate-400 text-[10px]">محلي فقط</span>
        );
      default:
        return "—";
    }
  }

  return (
    <AppShell pageKey="items" title="شاشة البضاعة وكارت الصنف">
      <div className="space-y-3">
        {/* Top Controls */}
        <div className="no-print flex flex-wrap items-center justify-between gap-2 bg-white p-3 rounded-2xl border border-slate-200 shadow-xs">
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
            <div className="relative flex-1 max-w-sm">
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-2.5" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="بحث بالاسم / الباركود / رقم الصنف..."
                className="w-full pr-9 pl-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold"
              />
            </div>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold"
            >
              <option value="all">كل التصنيفات ({fmtNum(items.length)})</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>{c.nameAr}</option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canAction("items.create") && (
              <button
                onClick={() => openNewCard()}
                className="px-3.5 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold flex items-center gap-1"
              >
                <Plus className="w-4 h-4" />
                <span>صنف جديد</span>
              </button>
            )}
            {canAction("items.print_barcode") && (
              <button
                onClick={() => {
                  setBarcodePrintItems(filtered.slice(0, 24));
                  setTimeout(() => window.print(), 100);
                }}
                className="px-3 py-2 rounded-xl bg-slate-800 text-white text-xs font-bold flex items-center gap-1"
              >
                <Printer className="w-4 h-4" />
                <span>طباعة باركود</span>
              </button>
            )}
            <ViewCustomizerBar
              screenKey="items"
              widgetOptions={[{ key: "summary_bar", labelAr: "شريط ملخص الأعداد" }]}
              value={viewConfig}
              onChange={setViewConfig}
            />
          </div>
        </div>

        {/* Summary Strip */}
        {!viewConfig.hiddenWidgets.includes("summary_bar") && (
          <div className="no-print flex flex-wrap gap-3 text-xs font-bold text-slate-600 px-1">
            <span>نتائج البحث: {fmtNum(filtered.length)} صنف</span>
            <span>|</span>
            <span>إجمالي الكميات: {fmtQty(filtered.reduce((s, i) => s + i.quantity, 0))}</span>
          </div>
        )}

        {/* View Mode: Cards */}
        {viewConfig.viewMode === "cards" && (
          <div className="no-print grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
            {filtered.slice(0, 80).map((it) => (
              <div key={it.id} className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2 shadow-xs">
                <div className="flex justify-between items-start gap-2">
                  <Link href={`/items/${it.id}`} className="font-bold text-sm text-blue-900 hover:underline">
                    {it.nameAr}
                  </Link>
                  <span className="text-[11px] font-mono text-slate-400">#{it.itemNumber}</span>
                </div>
                <div className="flex justify-between text-xs text-slate-500">
                  <span>{it.categoryName}</span>
                  <span className="font-mono">{it.barcode || "—"}</span>
                </div>
                <div className="flex justify-between items-center border-t pt-2">
                  <span className="font-extrabold text-blue-700 text-sm">{fmtCurrency(it.defaultSellPrice)}</span>
                  <span className={`text-xs font-extrabold ${it.quantity <= 0 ? "text-red-600" : "text-emerald-700"}`}>
                    المتاح: {fmtQty(it.quantity)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* View Mode: Kanban by Stock Health */}
        {viewConfig.viewMode === "kanban" && (
          <div className="no-print grid grid-cols-1 md:grid-cols-3 gap-4">
            {[
              { title: "نفد المخزون (مغلق بالموقع)", color: "border-red-300 bg-red-50/40", list: filtered.filter((i) => i.quantity <= 0) },
              { title: "رصيد حرج (1 - 3)", color: "border-amber-300 bg-amber-50/40", list: filtered.filter((i) => i.quantity > 0 && i.quantity <= 3) },
              { title: "متوفر بكثرة (> 3)", color: "border-emerald-300 bg-emerald-50/40", list: filtered.filter((i) => i.quantity > 3) },
            ].map((col) => (
              <div key={col.title} className={`rounded-2xl border p-3 space-y-2 ${col.color}`}>
                <h3 className="font-extrabold text-xs text-slate-800">
                  {col.title} ({fmtNum(col.list.length)})
                </h3>
                <div className="space-y-2 max-h-[65vh] overflow-y-auto">
                  {col.list.slice(0, 40).map((it) => (
                    <Link
                      key={it.id}
                      href={`/items/${it.id}`}
                      className="block bg-white p-2.5 rounded-xl border border-slate-200 text-xs hover:border-blue-400"
                    >
                      <div className="font-bold text-slate-900">{it.nameAr}</div>
                      <div className="flex justify-between mt-1 text-[11px] text-slate-500">
                        <span>{fmtCurrency(it.defaultSellPrice)}</span>
                        <span className="font-bold">كمية: {fmtQty(it.quantity)}</span>
                      </div>
                    </Link>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* View Mode: Table (compact / comfortable / split) */}
        {(viewConfig.viewMode === "compact_table" || viewConfig.viewMode === "comfortable_table" || viewConfig.viewMode === "split") && (
          <div className={`no-print grid gap-4 ${viewConfig.viewMode === "split" ? "grid-cols-1 lg:grid-cols-12" : "grid-cols-1"}`}>
            <div className={`${viewConfig.viewMode === "split" ? "lg:col-span-8" : ""} bg-white rounded-2xl border border-slate-200 shadow-xs overflow-x-auto`}>
              <table className="w-full text-xs text-right">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold">
                  <tr>
                    {visibleCols.map((colKey) => (
                      <th key={colKey} className="p-2.5 whitespace-nowrap">
                        <button onClick={() => toggleSort(colKey)} className="flex items-center gap-1 hover:text-blue-700">
                          <span>{colHeaders[colKey] || colKey}</span>
                          <ArrowUpDown className="w-3 h-3 text-slate-400" />
                        </button>
                      </th>
                    ))}
                    <th className="p-2.5 text-center">إجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filtered.slice(0, 120).map((it) => (
                    <tr
                      key={it.id}
                      onClick={() => setSelectedItemId(it.id)}
                      onDoubleClick={() => {
                        window.location.href = `/items/${it.id}`;
                      }}
                      className={`cursor-pointer ${
                        selectedItemId === it.id ? "bg-blue-50/70" : "hover:bg-slate-50"
                      } ${viewConfig.viewMode === "comfortable_table" ? "h-12" : "h-9"}`}
                    >
                      {visibleCols.map((colKey) => (
                        <td key={colKey} className="p-2 whitespace-nowrap">
                          {renderCell(it, colKey)}
                        </td>
                      ))}
                      <td className="p-2 text-center whitespace-nowrap">
                        <div className="flex items-center justify-center gap-1">
                          <Link href={`/items/${it.id}`} title="التحليل وحركة الصنف" className="p-1.5 rounded-lg text-indigo-700 hover:bg-indigo-50">
                            <BarChart3 className="w-3.5 h-3.5" />
                          </Link>
                          {canAction("items.edit") && (
                            <button onClick={() => openEditCard(it)} title="تعديل" className="p-1.5 rounded-lg text-blue-700 hover:bg-blue-50">
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {canAction("items.print_barcode") && (
                            <button
                              onClick={() => {
                                setBarcodePrintItems([it]);
                                setTimeout(() => window.print(), 100);
                              }}
                              title="ملصق باركود"
                              className="p-1.5 rounded-lg text-slate-700 hover:bg-slate-100"
                            >
                              <Printer className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {canAction("items.delete") && (
                            <button onClick={() => void deleteItem(it)} title="حذف" className="p-1.5 rounded-lg text-red-600 hover:bg-red-50">
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {viewConfig.viewMode === "split" && splitItem && (
              <div className="lg:col-span-4 bg-white rounded-2xl border border-slate-200 p-4 space-y-3 h-fit sticky top-16">
                <h3 className="font-extrabold text-base text-slate-900">{splitItem.nameAr}</h3>
                <div className="text-xs space-y-1.5 bg-slate-50 p-3 rounded-xl">
                  <div className="flex justify-between"><span>التصنيف:</span><strong>{splitItem.categoryName}</strong></div>
                  <div className="flex justify-between"><span>الباركود:</span><strong className="font-mono">{splitItem.barcode || "—"}</strong></div>
                  <div className="flex justify-between"><span>المتاح:</span><strong>{fmtQty(splitItem.quantity)}</strong></div>
                  <div className="flex justify-between"><span>سعر القطاعي:</span><strong>{fmtCurrency(splitItem.defaultSellPrice)}</strong></div>
                  {showCosts && (
                    <div className="flex justify-between"><span>متوسط التكلفة:</span><strong>{fmtCurrency(splitItem.weightedAvgCost)}</strong></div>
                  )}
                </div>
                {splitItem.barcode && (
                  <div
                    className="border rounded-xl p-2 bg-white"
                    dangerouslySetInnerHTML={{ __html: buildBarcodeSvgString(splitItem.barcode) }}
                  />
                )}
                <Link
                  href={`/items/${splitItem.id}`}
                  className="block text-center w-full py-2 rounded-xl bg-blue-700 text-white text-xs font-bold"
                >
                  فتح ملف ذكاء المنتج وحركة الصنف
                </Link>
              </div>
            )}
          </div>
        )}
      </div>

      {/* 4-Tab Sahl Item Card Modal (Video 1) */}
      {cardOpen && (
        <div className="no-print fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full p-5 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b pb-2.5">
              <div className="flex items-center gap-2">
                <h3 className="font-extrabold text-base text-slate-900">
                  {cardMode === "create" ? "كارت صنف جديد" : "تعديل كارت الصنف"}
                </h3>
                {cardMode === "edit" && (
                  <div className="flex gap-1">
                    <button onClick={() => navigateEdit(-1)} className="p-1 rounded border hover:bg-slate-50" title="الصنف السابق">
                      <ChevronRight className="w-4 h-4" />
                    </button>
                    <button onClick={() => navigateEdit(1)} className="p-1 rounded border hover:bg-slate-50" title="الصنف اللاحق">
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
              <button onClick={() => setCardOpen(false)}><X className="w-5 h-5" /></button>
            </div>

            {/* 4 Sahl Tabs */}
            <div className="flex gap-1.5 border-b pb-2">
              {[
                { key: "general", label: "1. عام" },
                { key: "opening", label: "2. الكمية الافتتاحية" },
                { key: "units", label: "3. وحدات القياس" },
                { key: "more", label: "4. المزيد والباركود" },
              ].map((t) => (
                <button
                  key={t.key}
                  onClick={() => setCardTab(t.key as CardTab)}
                  className={`px-3 py-1.5 rounded-xl font-bold ${
                    cardTab === t.key ? "bg-blue-700 text-white" : "bg-slate-100 text-slate-700"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {cardTab === "general" && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block font-bold mb-1">اسم الصنف *</label>
                  <input
                    type="text"
                    value={formNameAr}
                    onChange={(e) => setFormNameAr(e.target.value)}
                    placeholder="مثلاً: موبايل سامسونج الترا / جراب سيليكون..."
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 font-semibold"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">التصنيف</label>
                  <select
                    value={formCatId}
                    onChange={(e) => setFormCatId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2"
                  >
                    <option value="">-- بدون تصنيف --</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>{c.nameAr}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold mb-1">أو إنشاء تصنيف جديد</label>
                  <input
                    type="text"
                    value={formNewCat}
                    onChange={(e) => setFormNewCat(e.target.value)}
                    placeholder="اكتب اسم تصنيف جديد..."
                    className="w-full rounded-xl border border-slate-300 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">سعر البيع (قطاعي)</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={formSellPrice}
                    onChange={(e) => setFormSellPrice(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 font-bold"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">أقل سعر بيع مسموح</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={formMinSell}
                    onChange={(e) => setFormMinSell(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2"
                  />
                </div>
                {priceTiers
                  .filter((t) => t.id !== "tier-retail")
                  .map((t) => (
                    <div key={t.id}>
                      <label className="block font-bold mb-1">سعر {t.nameAr}</label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={formTierPrices[t.id] ?? 0}
                        onChange={(e) =>
                          setFormTierPrices((p) => ({ ...p, [t.id]: Number(e.target.value) }))
                        }
                        className="w-full rounded-xl border border-slate-300 px-3 py-2"
                      />
                    </div>
                  ))}
              </div>
            )}

            {cardTab === "opening" && (
              <div className="space-y-3">
                <div className="bg-amber-50 border border-amber-200 text-amber-900 p-3 rounded-xl font-semibold">
                  ملاحظة برنامج سهل: الكمية الافتتاحية وتكلفة الشراء (بدون ضريبة) تُسجل لأول مرة فقط؛ وبعد بدء البيع يُستخدم الجرد أو الشراء لتعديل الكميات.
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold mb-1">الكمية الافتتاحية</label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      disabled={cardMode === "edit"}
                      value={formOpeningQty}
                      onChange={(e) => setFormOpeningQty(Number(e.target.value))}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 font-bold disabled:bg-slate-100"
                    />
                  </div>
                  {showCosts && (
                    <div>
                      <label className="block font-bold mb-1">سعر شراء القطعة (بدون ضريبة)</label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        disabled={cardMode === "edit"}
                        value={formOpeningCost}
                        onChange={(e) => setFormOpeningCost(Number(e.target.value))}
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 font-bold disabled:bg-slate-100"
                      />
                    </div>
                  )}
                </div>
              </div>
            )}

            {cardTab === "units" && (
              <div>
                <label className="block font-bold mb-1">وحدة القياس الأساسية</label>
                <select
                  value={formUnitId}
                  onChange={(e) => setFormUnitId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2"
                >
                  {units.map((u) => (
                    <option key={u.id} value={u.id}>{u.nameAr}</option>
                  ))}
                </select>
              </div>
            )}

            {cardTab === "more" && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold mb-1">الباركود (Reference)</label>
                  <input
                    type="text"
                    value={formBarcode}
                    onChange={(e) => setFormBarcode(e.target.value)}
                    placeholder="يُترك فارغاً للتوليد التلقائي"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">كود الصنف اليدوي</label>
                  <input
                    type="text"
                    value={formCode}
                    onChange={(e) => setFormCode(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">حد إعادة الطلب</label>
                  <input
                    type="number"
                    min="0"
                    value={formReorder}
                    onChange={(e) => setFormReorder(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">نسبة الخصم الافتراضية %</label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    value={formDiscPct}
                    onChange={(e) => setFormDiscPct(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-bold mb-1">مواصفات الصنف (الوصف)</label>
                  <textarea
                    rows={3}
                    value={formSpecs}
                    onChange={(e) => setFormSpecs(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2"
                  />
                </div>
              </div>
            )}

            {cardMsg && <p className="text-xs font-bold text-blue-700 bg-blue-50 px-3 py-2 rounded-xl">{cardMsg}</p>}

            <div className="flex flex-wrap gap-2 justify-end border-t pt-3">
              <button onClick={() => setCardOpen(false)} className="px-4 py-2 rounded-xl bg-slate-100 font-bold">
                تراجع
              </button>
              {cardMode === "create" && (
                <>
                  <button onClick={() => void saveCard("duplicate")} className="px-4 py-2 rounded-xl bg-indigo-600 text-white font-bold">
                    حفظ وتكرار
                  </button>
                  <button onClick={() => void saveCard("new")} className="px-4 py-2 rounded-xl bg-emerald-600 text-white font-bold">
                    حفظ وجديد
                  </button>
                </>
              )}
              <button onClick={() => void saveCard("close")} className="px-5 py-2 rounded-xl bg-blue-700 text-white font-bold">
                حفظ
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Printable Barcode Stickers View */}
      {barcodePrintItems.length > 0 && (
        <div className="hidden print-only p-4 grid grid-cols-3 gap-3">
          {barcodePrintItems.map((it) => (
            <div key={it.id} className="border border-slate-400 p-2 text-center rounded">
              <div className="text-[10px] font-bold truncate">{it.nameAr}</div>
              <div
                className="my-1"
                dangerouslySetInnerHTML={{ __html: buildBarcodeSvgString(it.barcode || String(it.itemNumber), 34) }}
              />
              <div className="text-[11px] font-extrabold">{fmtCurrency(it.defaultSellPrice)}</div>
            </div>
          ))}
        </div>
      )}
    </AppShell>
  );
}
