"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { SahlPageHeader } from "@/components/SahlPageHeader";
import { useErp } from "@/context/ErpContext";
import { ViewCustomizerBar, type ActiveViewConfig } from "@/components/ViewCustomizerBar";
import type { CachedItem } from "@/lib/client-cache";
import { buildBarcodeSvgString } from "@/lib/barcode";
import { formatCategoryLabel } from "@/lib/format";
import { triggerSahlBarcodePrint, triggerSahlPrint } from "@/lib/sahl-print";
import { searchErpItems, smartErpTextMatches } from "@/lib/nlp-search";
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
  Save,
  Lock,
  SlidersHorizontal,
  X,
  FileText,
  Warehouse,
  Tag,
  Barcode,
  ScanSearch,
  Share2,
  AlertTriangle,
  Camera,
  Check,
  Wand2,
} from "lucide-react";

type CardTab = "general" | "opening" | "units" | "more";

interface InlineItemEdit {
  nameAr?: string;
  barcode?: string;
  currentQty?: number;
  defaultSellPrice?: number;
}

export default function ItemsPage() {
  const router = useRouter();
  const {
    bootstrap,
    appSettings,
    sahlConfig,
    canAction,
    isFlag,
    hiddenCols,
    fmtCurrency,
    fmtQty,
    fmtNum,
    beep,
    refreshSessionAndData,
  } = useErp();

  const items = bootstrap?.items || [];
  const categories = bootstrap?.categories || [];
  const warehouses = bootstrap?.warehouses || [];
  const units = bootstrap?.units || [];
  const priceTiers = bootstrap?.priceTiers || [];

  const [categoryFilter, setCategoryFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "out" | "inactive">("all");
  const [search, setSearch] = useState("");
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [customizerOpen, setCustomizerOpen] = useState(false);
  const [sortBy, setSortBy] = useState<{ key: string; dir: "asc" | "desc" }>({ key: "itemNumber", dir: "asc" });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(100);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set());
  const [barcodePrintItems, setBarcodePrintItems] = useState<CachedItem[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  // Sahl Extra Action Modals (Screenshot 1 left tiles + menu links)
  const [serialModalOpen, setSerialModalOpen] = useState(false);
  const [serialQuery, setSerialQuery] = useState("");
  const [validityModalOpen, setValidityModalOpen] = useState(false);
  const [inquiryModalOpen, setInquiryModalOpen] = useState(false);
  const [inquiryQuery, setInquiryQuery] = useState("");
  const [lowStockOnly, setLowStockOnly] = useState(false);

  // Quick Inline Multi-Product Edit (Name / Price / Quantity / Barcode)
  const [quickEditMode, setQuickEditMode] = useState(false);
  const [inlineEdits, setInlineEdits] = useState<Record<string, InlineItemEdit>>({});
  const [inlineSaving, setInlineSaving] = useState(false);
  const [inlineMsg, setInlineMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const [viewConfig, setViewConfig] = useState<ActiveViewConfig>({
    viewMode: "compact_table",
    visibleColumns: ["itemNumber", "nameAr", "quantity", "weightedAvgCost", "lastPurchasePrice", "defaultSellPrice", "categoryName"],
    columnOrder: ["itemNumber", "code", "barcode", "nameAr", "quantity", "reservedQuantity", "weightedAvgCost", "lastPurchasePrice", "lastPurchaseNetPrice", "defaultSellPrice", "wholesalePrice", "minSellPrice", "expectedProfit", "unitName", "categoryName", "joeStoreStatus"],
    hiddenWidgets: [],
  });

  // 4-Tab Sahl Item Card Modal
  const [cardOpen, setCardOpen] = useState(false);
  const [cardMode, setCardMode] = useState<"create" | "edit">("create");
  const [cardTab, setCardTab] = useState<CardTab>("general");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingOriginal, setEditingOriginal] = useState<CachedItem | null>(null);
  const [formNameAr, setFormNameAr] = useState("");
  const [formNameEn, setFormNameEn] = useState("");
  const [formCatId, setFormCatId] = useState("");
  const [formNewCat, setFormNewCat] = useState("");
  const [formSellPrice, setFormSellPrice] = useState(0);
  const [formTierPrices, setFormTierPrices] = useState<Record<string, number>>({});
  const [formMinSell, setFormMinSell] = useState(0);
  const [formDiscPct, setFormDiscPct] = useState(0);
  const [formOpeningQty, setFormOpeningQty] = useState(0);
  const [formCurrentQty, setFormCurrentQty] = useState(0);
  const [formOpeningCost, setFormOpeningCost] = useState(0);
  const [formUnitId, setFormUnitId] = useState("unit-piece");
  const [formBarcode, setFormBarcode] = useState("");
  const [formCode, setFormCode] = useState("");
  const [formSpecs, setFormSpecs] = useState("");
  const [formReorder, setFormReorder] = useState(3);
  const [formIsActive, setFormIsActive] = useState(true);
  const [formPublishStore, setFormPublishStore] = useState(true);
  const [cardMsg, setCardMsg] = useState("");

  const showCosts = canAction("items.view_cost");
  const canEditName = canAction("items.edit_name");
  const canEditPrice = canAction("items.edit_price");
  const canEditQty = canAction("items.edit_quantity");
  const canEditBarcode = canAction("items.edit_barcode");
  const canEditMeta = canAction("items.edit");
  const canEditAny = canEditName || canEditPrice || canEditQty || canEditBarcode || canEditMeta;
  const canQuickInline =
    isFlag("items_quick_inline_edit") &&
    (canEditName || canEditPrice || canEditQty || canEditBarcode);

  const newParamHandledRef = useRef(false);
  useEffect(() => {
    if (newParamHandledRef.current || !bootstrap || typeof window === "undefined") return;
    const sp = new URLSearchParams(window.location.search);
    if (sp.get("new") === "1") {
      newParamHandledRef.current = true;
      if (canAction("items.create")) openNewCard();
    } else if (sp.get("modal") === "inquiry") {
      newParamHandledRef.current = true;
      setInquiryModalOpen(true);
    } else if (sp.get("modal") === "serial") {
      newParamHandledRef.current = true;
      setSerialModalOpen(true);
    } else if (sp.get("modal") === "validity") {
      newParamHandledRef.current = true;
      setValidityModalOpen(true);
    } else if (sp.get("filter") === "low_stock") {
      newParamHandledRef.current = true;
      setLowStockOnly(true);
    } else if (sp.get("action") === "movement" && bootstrap.items[0]) {
      newParamHandledRef.current = true;
      setSelectedItemId(bootstrap.items[0].id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bootstrap]);

  const restricted = hiddenCols("items");
  const visibleCols = viewConfig.visibleColumns.filter((c) => !restricted.has(c));

  const filtered = useMemo(() => {
    const q = search.trim();
    const baseList = items.filter((i) => {
      if (lowStockOnly && Number(i.quantity || 0) > Number(i.reorderPoint ?? 3)) return false;
      if (statusFilter === "active" && (!i.isActive || i.quantity <= 0)) return false;
      if (statusFilter === "out" && (!i.isActive || i.quantity > 0)) return false;
      if (statusFilter === "inactive" && i.isActive) return false;
      if (categoryFilter !== "all" && i.categoryId !== categoryFilter) return false;
      return true;
    });

    if (q) {
      const allowedIds = new Set(baseList.map((i) => i.id));
      return searchErpItems(items, q, { topK: items.length })
        .results.map((h) => h.item)
        .filter((i) => allowedIds.has(i.id));
    }

    const list = [...baseList];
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
  }, [items, categoryFilter, statusFilter, search, sortBy, lowStockOnly]);

  useEffect(() => {
    setPage(1);
  }, [search, categoryFilter, statusFilter, pageSize]);

  const totalPages = pageSize <= 0 ? 1 : Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedItems = useMemo(() => {
    if (pageSize <= 0) return filtered;
    const start = (safePage - 1) * pageSize;
    return filtered.slice(start, start + pageSize);
  }, [filtered, pageSize, safePage]);

  useEffect(() => {
    if (!selectedItemId && filtered[0]) {
      setSelectedItemId(filtered[0].id);
    }
  }, [filtered, selectedItemId]);

  const activeItem = useMemo(
    () => filtered.find((i) => i.id === selectedItemId) || items.find((i) => i.id === selectedItemId) || null,
    [filtered, items, selectedItemId]
  );

  const serialMatches = useMemo(() => {
    const q = serialQuery.trim();
    if (!q) return [];
    const exact = items.filter(
      (i) =>
        String(i.itemNumber) === q ||
        smartErpTextMatches(q, `${i.barcode || ""} ${i.code || ""}`)
    );
    if (exact.length > 0) return exact.slice(0, 20);
    return searchErpItems(items, q, { topK: 20 }).results.map((h) => h.item);
  }, [items, serialQuery]);

  function toggleChecked(id: string) {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function openNewCard(duplicateFrom?: CachedItem) {
    setCardMode("create");
    setEditingId(null);
    setEditingOriginal(null);
    setCardTab("general");
    setCardMsg("");
    setFormIsActive(true);
    setFormPublishStore(true);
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
      setFormCurrentQty(0);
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
      setFormCurrentQty(0);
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
    setEditingOriginal(it);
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
    setFormCurrentQty(it.quantity);
    setFormOpeningCost(it.weightedAvgCost || 0);
    setFormUnitId(it.unitId || "unit-piece");
    setFormBarcode(it.barcode || "");
    setFormCode(it.code || "");
    setFormSpecs("");
    setFormIsActive(it.isActive);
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
          publishToJoeStore: formPublishStore,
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
        setFormBarcode("");
        setFormCode("");
        setCardMsg("تم الحفظ وفتح نسخة مكررة!");
      }
    } else if (editingId && editingOriginal) {
      const payload: Record<string, unknown> = { id: editingId };
      if (canEditName) {
        if (formNameAr.trim() !== editingOriginal.nameAr) payload.nameAr = formNameAr.trim();
        if (formNameEn.trim() !== editingOriginal.nameEn) payload.nameEn = formNameEn.trim();
      }
      if (canEditBarcode) {
        if ((formBarcode.trim() || null) !== editingOriginal.barcode) payload.barcode = formBarcode.trim() || null;
        if ((formCode.trim() || null) !== editingOriginal.code) payload.code = formCode.trim() || null;
      }
      if (canEditPrice) {
        if (formSellPrice !== editingOriginal.defaultSellPrice) payload.defaultSellPrice = formSellPrice;
        if (formMinSell !== editingOriginal.minSellPrice) payload.minSellPrice = formMinSell;
        if (formDiscPct !== editingOriginal.defaultDiscountPct) payload.defaultDiscountPct = formDiscPct;
        payload.tierPrices = tierPayload;
      }
      if (canEditQty && formCurrentQty !== editingOriginal.quantity) {
        payload.currentQty = formCurrentQty;
      }
      if (canEditMeta) {
        payload.categoryId = formCatId || null;
        payload.unitId = formUnitId;
        payload.isActive = formIsActive;
        if (formSpecs) payload.specsText = formSpecs;
        payload.reorderPoint = formReorder;
      }

      const res = await fetch("/api/items", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const d = await res.json();
      if (!res.ok) {
        beep("error");
        setCardMsg(d.error || "فشل التحديث");
        return;
      }
      beep("save");
      await refreshSessionAndData(true);
      if (after === "close") setCardOpen(false);
      else openNewCard();
    }
  }

  function updateInlineField(itemId: string, field: keyof InlineItemEdit, value: string | number) {
    setInlineEdits((prev) => ({
      ...prev,
      [itemId]: {
        ...prev[itemId],
        [field]: value,
      },
    }));
  }

  async function saveInlineEdits() {
    const entries = Object.entries(inlineEdits);
    if (entries.length === 0) return;
    setInlineSaving(true);
    setInlineMsg(null);
    try {
      const edits = entries.map(([id, patch]) => ({ id, ...patch }));
      const res = await fetch("/api/items/bulk-edit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ edits, takeBackupFirst: edits.length >= 10 }),
      });
      const d = await res.json();
      if (!res.ok) {
        beep("error");
        setInlineMsg({ ok: false, text: d.error || "فشل حفظ التعديلات" });
        return;
      }
      beep("save");
      setInlineEdits({});
      setInlineMsg({
        ok: true,
        text: `تم حفظ تعديل ${d.updatedCount} منتج ومزامنة ${d.sync?.synced ?? 0} منتج مع متجر Joe Store.`,
      });
      await refreshSessionAndData(true);
    } finally {
      setInlineSaving(false);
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

  async function exportExcelList() {
    const writeXlsxFile = (await import("write-excel-file/browser")).default;
    if (filtered.length === 0) return;
    const header = [
      { value: "رقم الصنف", fontWeight: "bold" as const },
      { value: "الباركود", fontWeight: "bold" as const },
      { value: "اسم الصنف", fontWeight: "bold" as const },
      { value: "الكمية", fontWeight: "bold" as const },
      { value: "سعر البيع", fontWeight: "bold" as const },
      ...(showCosts ? [{ value: "متوسط الشراء", fontWeight: "bold" as const }] : []),
      { value: "التصنيف", fontWeight: "bold" as const },
    ];
    const data = filtered.map((i) => [
      { value: String(i.itemNumber) },
      { value: String(i.barcode || "") },
      { value: i.nameAr },
      { value: String(i.quantity) },
      { value: String(i.defaultSellPrice) },
      ...(showCosts ? [{ value: String(i.weightedAvgCost ?? 0) }] : []),
      { value: i.categoryName },
    ]);
    await writeXlsxFile([header, ...data], { rightToLeft: true }, { worker: false }).toFile("sahl-items-list.xlsx");
  }

  function navigateEdit(step: -1 | 1) {
    if (!editingId) return;
    const idx = filtered.findIndex((i) => i.id === editingId);
    const target = filtered[idx + step];
    if (target) openEditCard(target);
  }

  const colHeaders: Record<string, string> = {
    itemNumber: "رقم الصنف",
    code: "الكود",
    barcode: "الباركود",
    nameAr: "اسم الصنف",
    categoryName: "التصنيف",
    unitName: "الوحدة",
    quantity: "إجمالي الكمية",
    reservedQuantity: "محجوز",
    defaultSellPrice: "سعر البيع",
    wholesalePrice: "سعر الجملة",
    minSellPrice: "أقل سعر",
    weightedAvgCost: "متوسط سعر شراء",
    lastPurchasePrice: "آخر سعر شراء",
    lastPurchaseNetPrice: "آخر شراء صافي",
    expectedProfit: "الربح المتوقع",
    joeStoreStatus: "Joe Store",
  };

  function toggleSort(key: string) {
    setSortBy((prev) => (prev.key === key ? { key, dir: prev.dir === "asc" ? "desc" : "asc" } : { key, dir: "asc" }));
  }

  function renderCell(it: CachedItem, colKey: string) {
    const ed = inlineEdits[it.id];
    switch (colKey) {
      case "itemNumber":
        return <span className="font-mono font-bold">{it.itemNumber}</span>;
      case "code":
        return <span className="font-mono text-[11px]">{it.code || "—"}</span>;
      case "barcode":
        if (quickEditMode && canEditBarcode) {
          return (
            <input
              type="text"
              value={ed?.barcode ?? (it.barcode || "")}
              onClick={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
              onChange={(e) => updateInlineField(it.id, "barcode", e.target.value)}
              className="sahl-input w-28 px-2 py-0.5 font-mono text-[11px] font-bold"
            />
          );
        }
        return <span className="font-mono text-[11px]">{it.barcode || "—"}</span>;
      case "nameAr":
        if (quickEditMode && canEditName) {
          return (
            <input
              type="text"
              value={ed?.nameAr ?? it.nameAr}
              onClick={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
              onChange={(e) => updateInlineField(it.id, "nameAr", e.target.value)}
              className="sahl-input min-w-[200px] w-full px-2 py-0.5 font-bold"
            />
          );
        }
        return (
          <Link href={`/items/${it.id}`} onClick={(e) => e.stopPropagation()} title={it.nameAr} className="font-bold hover:underline block max-w-[260px] truncate">
            {it.nameAr}
          </Link>
        );
      case "categoryName":
        return <span className="text-[11px]">{formatCategoryLabel(it.categoryName)}</span>;
      case "unitName":
        return it.unitName;
      case "quantity":
        if (quickEditMode && canEditQty) {
          return (
            <input
              type="number"
              min="0"
              step="any"
              value={ed?.currentQty ?? it.quantity}
              onClick={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
              onChange={(e) => updateInlineField(it.id, "currentQty", Number(e.target.value))}
              className="sahl-input w-20 px-1.5 py-0.5 text-center font-extrabold"
            />
          );
        }
        return (
          <span className={`font-extrabold ${it.quantity <= 0 ? "text-red-700" : it.quantity <= 3 ? "text-amber-700" : ""}`}>
            {fmtQty(it.quantity)}
          </span>
        );
      case "reservedQuantity":
        return <span className="font-bold">{fmtQty(it.reservedQuantity)}</span>;
      case "defaultSellPrice":
        if (quickEditMode && canEditPrice) {
          return (
            <input
              type="number"
              min="0"
              step="any"
              value={ed?.defaultSellPrice ?? it.defaultSellPrice}
              onClick={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
              onChange={(e) => updateInlineField(it.id, "defaultSellPrice", Number(e.target.value))}
              className="sahl-input w-24 px-1.5 py-0.5 text-center font-extrabold"
            />
          );
        }
        return <span className="font-bold">{fmtCurrency(it.defaultSellPrice)}</span>;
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
        return <span className="font-bold">{fmtCurrency((it.defaultSellPrice || 0) - (it.weightedAvgCost || 0))}</span>;
      case "joeStoreStatus":
        return !it.isActive ? (
          <span className="px-1.5 py-0.5 rounded-[2px] text-[10px] font-bold bg-slate-200 text-slate-700">موقوف</span>
        ) : it.joeStoreProductId ? (
          <span className={`px-1.5 py-0.5 rounded-[2px] text-[10px] font-bold ${it.quantity > 0 ? "bg-[#E8FAEE] text-[#148A3E]" : "bg-red-100 text-red-700"}`}>
            {it.quantity > 0 ? "متاح" : "مغلق"}
          </span>
        ) : (
          <span className="text-slate-400 text-[10px]">محلي</span>
        );
      default:
        return "—";
    }
  }

  const totalFilteredQty = useMemo(() => filtered.reduce((s, i) => s + Number(i.quantity || 0), 0), [filtered]);

  return (
    <AppShell pageKey="items" title="البضاعة">
      <div className="space-y-2 text-xs">
        {/* TOP SAHL HEADER (Screenshot 1) */}
        <SahlPageHeader
          title="البضاعة"
          refreshing={refreshing}
          onRefresh={async () => {
            setRefreshing(true);
            await refreshSessionAndData(true);
            setRefreshing(false);
          }}
          leftActions={
            <>
              <button
                type="button"
                onClick={() => setAdvancedOpen((v) => !v)}
                className="sahl-btn-yellow px-3 py-1.5 text-xs flex items-center gap-1.5"
              >
                <Search className="w-3.5 h-3.5" />
                <span>بحث متقدم</span>
              </button>
              {canQuickInline && (
                <button
                  type="button"
                  onClick={() => {
                    setQuickEditMode((v) => !v);
                    setInlineMsg(null);
                  }}
                  className={`px-3 py-1.5 rounded-[3px] border text-xs font-extrabold flex items-center gap-1 ${
                    quickEditMode
                      ? "bg-[#19B250] border-[#138C3E] text-white"
                      : "sahl-tile"
                  }`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>{quickEditMode ? "إغلاق التعديل السريع" : "تعديل سريع"}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setCustomizerOpen((v) => !v)}
                title="الأعمدة والعروض"
                className="sahl-tile px-2.5 py-1.5 text-xs font-black"
              >
                ...
              </button>
            </>
          }
        />

        {customizerOpen && (
          <ViewCustomizerBar
            screenKey="items"
            widgetOptions={[{ key: "summary_bar", labelAr: "شريط ملخص الأعداد" }]}
            value={viewConfig}
            onChange={setViewConfig}
          />
        )}

        {lowStockOnly && (
          <div className="no-print bg-[#FFF8DF] border border-[#E5C547] px-3 py-1.5 flex items-center justify-between font-bold text-amber-950 rounded-[2px]">
            <span>عرض الأصناف التي تجاوزت أقل كمية (الرصيد &le; حد الطلب) فقط — {fmtNum(filtered.length)} صنف</span>
            <button type="button" onClick={() => setLowStockOnly(false)} className="sahl-tile px-2.5 py-0.5 text-[11px]">إظهار الكل</button>
          </div>
        )}

        {/* RIGHT-ALIGNED SEARCH & CATEGORY FILTER STRIP (Screenshot 1) */}
        <div className="no-print sahl-panel p-2 bg-white space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5 flex-1 min-w-[220px] max-w-md">
              <span className="font-extrabold text-slate-700 whitespace-nowrap">بحث عن</span>
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="اسم الصنف / الباركود / رقم الصنف..."
                className="sahl-input flex-1 px-2.5 py-1.5 text-xs font-bold"
              />
            </div>

            <div className="flex items-center gap-1.5">
              <span className="font-extrabold text-slate-700">التصنيف</span>
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="sahl-input px-2.5 py-1.5 text-xs font-bold min-w-[160px]"
              >
                <option value="all">كل التصنيفات ({fmtNum(items.length)})</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>{formatCategoryLabel(c.nameAr)}</option>
                ))}
              </select>
              {(search || categoryFilter !== "all" || statusFilter !== "all") && (
                <button
                  type="button"
                  onClick={() => {
                    setSearch("");
                    setCategoryFilter("all");
                    setStatusFilter("all");
                  }}
                  title="مسح البحث"
                  className="sahl-tile px-2 py-1.5 text-slate-600 hover:text-red-600"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Pagination Compact Controls */}
            <div className="mr-auto flex items-center gap-1.5 text-[11px] font-bold text-slate-600">
              <span>عرض:</span>
              <select
                value={pageSize}
                onChange={(e) => setPageSize(Number(e.target.value))}
                className="sahl-input px-1.5 py-1 text-[11px] font-bold"
              >
                <option value={50}>50</option>
                <option value={100}>100</option>
                <option value={250}>250</option>
                <option value={0}>الكل ({fmtNum(filtered.length)})</option>
              </select>
              {pageSize > 0 && totalPages > 1 && (
                <div className="flex items-center gap-1">
                  <button
                    disabled={safePage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="sahl-tile px-2 py-1 disabled:opacity-40"
                  >
                    السابق
                  </button>
                  <span>{fmtNum(safePage)}/{fmtNum(totalPages)}</span>
                  <button
                    disabled={safePage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="sahl-tile px-2 py-1 disabled:opacity-40"
                  >
                    التالي
                  </button>
                </div>
              )}
            </div>
          </div>

          {advancedOpen && (
            <div className="flex flex-wrap items-center gap-2 pt-1.5 border-t border-slate-200">
              <span className="font-bold text-slate-600">حالة المخزون والمتجر:</span>
              {[
                { k: "all", l: "كل الأصناف" },
                { k: "active", l: "متوفر بالمخزن" },
                { k: "out", l: "رصيد صفر (مغلق بالموقع)" },
                { k: "inactive", l: "أصناف موقوفة" },
              ].map((st) => (
                <button
                  key={st.k}
                  type="button"
                  onClick={() => setStatusFilter(st.k as "all" | "active" | "out" | "inactive")}
                  className={`px-2.5 py-1 rounded-[2px] border text-[11px] font-bold ${
                    statusFilter === st.k
                      ? "bg-[#26A9E0] border-[#1B90C2] text-white"
                      : "bg-[#F4F5F7] border-[#D4D8DF] text-slate-700"
                  }`}
                >
                  {st.l}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Sticky Quick Edit Save Bar */}
        {quickEditMode && (
          <div className="no-print bg-[#FFF8DF] border border-[#E5C547] p-2.5 rounded-[3px] flex flex-wrap items-center justify-between gap-3 sticky top-16 z-20">
            <div className="space-y-0.5">
              <div className="font-extrabold text-amber-950">
                وضع التعديل السريع للمنتجات ({Object.keys(inlineEdits).length} تعديل معلق)
              </div>
              <div className="text-[11px] text-amber-900 flex flex-wrap gap-3">
                <span className={canEditName ? "text-[#169F47] font-bold" : "text-slate-500"}>{canEditName ? "✓ الاسم" : "🔒 الاسم"}</span>
                <span className={canEditPrice ? "text-[#169F47] font-bold" : "text-slate-500"}>{canEditPrice ? "✓ السعر" : "🔒 السعر"}</span>
                <span className={canEditQty ? "text-[#169F47] font-bold" : "text-slate-500"}>{canEditQty ? "✓ الكمية" : "🔒 الكمية"}</span>
                <span className={canEditBarcode ? "text-[#169F47] font-bold" : "text-slate-500"}>{canEditBarcode ? "✓ الباركود" : "🔒 الباركود"}</span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {Object.keys(inlineEdits).length > 0 && (
                <>
                  <button onClick={() => setInlineEdits({})} disabled={inlineSaving} className="sahl-tile px-3 py-1.5">
                    إلغاء
                  </button>
                  <button onClick={() => void saveInlineEdits()} disabled={inlineSaving} className="sahl-btn-green px-4 py-1.5 flex items-center gap-1">
                    <Save className="w-3.5 h-3.5" />
                    <span>{inlineSaving ? "جاري الحفظ..." : `حفظ (${Object.keys(inlineEdits).length}) ومزامنة مع Joe Store`}</span>
                  </button>
                </>
              )}
            </div>
          </div>
        )}

        {inlineMsg && (
          <div className={`no-print px-3 py-2 rounded-[3px] border font-bold ${inlineMsg.ok ? "bg-[#E8FAEE] border-[#8AD7A4] text-[#0E6D31]" : "bg-red-50 border-red-300 text-red-800"}`}>
            {inlineMsg.text}
          </div>
        )}

        {/* MAIN SPLIT LAYOUT: CENTER SAHL DATA GRID + LEFT SAHL METRO ACTION DOCK (Screenshot 1) */}
        <div className="no-print flex flex-col xl:flex-row gap-2.5 items-start">
          {/* Center Table / View Area */}
          <div className="flex-1 w-full min-w-0">
            {viewConfig.viewMode === "cards" && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {pagedItems.map((it) => (
                  <div
                    key={it.id}
                    onClick={() => setSelectedItemId(it.id)}
                    className={`sahl-panel p-3 space-y-1.5 cursor-pointer ${
                      selectedItemId === it.id ? "border-[#19B250] bg-[#E8FAEE]" : "bg-white"
                    }`}
                  >
                    <div className="flex justify-between items-start gap-2">
                      <Link href={`/items/${it.id}`} className="font-extrabold text-slate-900 hover:underline">
                        {it.nameAr}
                      </Link>
                      <span className="font-mono text-slate-500">#{it.itemNumber}</span>
                    </div>
                    <div className="flex justify-between text-[11px] text-slate-500">
                      <span>{it.categoryName}</span>
                      <span className="font-mono">{it.barcode || "—"}</span>
                    </div>
                    <div className="flex justify-between items-center border-t pt-1.5">
                      <span className="font-black text-[#169F47]">{fmtCurrency(it.defaultSellPrice)}</span>
                      <span className={`font-extrabold ${it.quantity <= 0 ? "text-red-600" : "text-slate-800"}`}>
                        المتاح: {fmtQty(it.quantity)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {viewConfig.viewMode === "kanban" && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                {[
                  { title: "نفد المخزون (مغلق بالموقع)", color: "border-red-300 bg-red-50/40", list: filtered.filter((i) => i.quantity <= 0) },
                  { title: "رصيد حرج (1 - 3)", color: "border-amber-300 bg-amber-50/40", list: filtered.filter((i) => i.quantity > 0 && i.quantity <= 3) },
                  { title: "متوفر بكثرة (> 3)", color: "border-emerald-300 bg-emerald-50/40", list: filtered.filter((i) => i.quantity > 3) },
                ].map((col) => (
                  <div key={col.title} className={`rounded-[3px] border p-2.5 space-y-2 ${col.color}`}>
                    <h3 className="font-extrabold text-xs text-slate-800">{col.title} ({fmtNum(col.list.length)})</h3>
                    <div className="space-y-1.5 max-h-[60vh] overflow-y-auto">
                      {col.list.slice(0, 40).map((it) => (
                        <Link
                          key={it.id}
                          href={`/items/${it.id}`}
                          className="block bg-white p-2 rounded-[2px] border border-[#D4D8DF] hover:border-[#19B250]"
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

            {(viewConfig.viewMode === "compact_table" || viewConfig.viewMode === "comfortable_table" || viewConfig.viewMode === "split") && (
              <div className={`grid gap-2.5 ${viewConfig.viewMode === "split" ? "grid-cols-1 lg:grid-cols-12" : "grid-cols-1"}`}>
                <div className={`${viewConfig.viewMode === "split" ? "lg:col-span-8" : ""} sahl-panel overflow-x-auto max-h-[68vh] overflow-y-auto`}>
                  <table className="sahl-grid">
                    <thead className="sticky top-0 z-10">
                      <tr>
                        <th className="w-8 text-center">
                          <input
                            type="checkbox"
                            checked={pagedItems.length > 0 && pagedItems.every((i) => checkedIds.has(i.id))}
                            onChange={(e) => {
                              if (e.target.checked) setCheckedIds(new Set(pagedItems.map((i) => i.id)));
                              else setCheckedIds(new Set());
                            }}
                          />
                        </th>
                        {visibleCols.map((colKey) => (
                          <th key={colKey}>
                            <button type="button" onClick={() => toggleSort(colKey)} className="flex items-center gap-1 hover:text-[#169F47]">
                              <span>{colHeaders[colKey] || colKey}</span>
                              <ArrowUpDown className="w-3 h-3 text-slate-500" />
                            </button>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {pagedItems.map((it) => {
                        const isDirty = Boolean(inlineEdits[it.id]);
                        const isSelected = selectedItemId === it.id;
                        return (
                          <tr
                            key={it.id}
                            onClick={() => setSelectedItemId(it.id)}
                            onDoubleClick={() => {
                              if (!quickEditMode) router.push(`/items/${it.id}`);
                            }}
                            className={`cursor-pointer ${
                              isDirty
                                ? "!bg-amber-100"
                                : isSelected
                                  ? "sahl-row-selected font-bold"
                                  : ""
                            } ${viewConfig.viewMode === "comfortable_table" ? "h-11" : "h-7"}`}
                          >
                            <td className="text-center" onClick={(e) => e.stopPropagation()}>
                              <input
                                type="checkbox"
                                checked={checkedIds.has(it.id)}
                                onChange={() => toggleChecked(it.id)}
                              />
                            </td>
                            {visibleCols.map((colKey) => (
                              <td key={colKey} className="whitespace-nowrap">
                                {renderCell(it, colKey)}
                              </td>
                            ))}
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot className="sticky bottom-0 z-20 bg-[#1db954] shadow-[0_-2px_0_#138c3e]">
                      <tr>
                        <td className="text-center">{fmtNum(filtered.length)}</td>
                        {visibleCols.map((colKey) => (
                          <td key={colKey}>
                            {colKey === "nameAr"
                              ? `الإجمالي (${fmtNum(filtered.length)} صنف)`
                              : colKey === "quantity"
                                ? fmtQty(totalFilteredQty)
                                : ""}
                          </td>
                        ))}
                      </tr>
                    </tfoot>
                  </table>
                </div>

                {viewConfig.viewMode === "split" && activeItem && (
                  <div className="lg:col-span-4 sahl-panel p-3.5 space-y-2.5 h-fit sticky top-16 bg-white">
                    <h3 className="font-extrabold text-sm text-slate-900">{activeItem.nameAr}</h3>
                    <div className="space-y-1.5 bg-[#F5F6F8] border border-[#D4D8DF] p-2.5 rounded-[2px]">
                      <div className="flex justify-between"><span>التصنيف:</span><strong>{activeItem.categoryName}</strong></div>
                      <div className="flex justify-between"><span>الباركود:</span><strong className="font-mono">{activeItem.barcode || "—"}</strong></div>
                      <div className="flex justify-between"><span>المتاح:</span><strong>{fmtQty(activeItem.quantity)}</strong></div>
                      <div className="flex justify-between"><span>سعر القطاعي:</span><strong>{fmtCurrency(activeItem.defaultSellPrice)}</strong></div>
                      {showCosts && <div className="flex justify-between"><span>متوسط التكلفة:</span><strong>{fmtCurrency(activeItem.weightedAvgCost)}</strong></div>}
                    </div>
                    {activeItem.barcode && (
                      <div
                        className="border p-2 bg-white rounded-[2px]"
                        dangerouslySetInnerHTML={{ __html: buildBarcodeSvgString(activeItem.barcode) }}
                      />
                    )}
                    <Link href={`/items/${activeItem.id}`} className="sahl-btn-green block text-center w-full py-2">
                      فتح ملف ذكاء المنتج وحركة الصنف
                    </Link>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* LEFT ACTION TILES PANEL + WAREHOUSE QUANTITIES MINI-TABLE (Screenshot 1) */}
          <aside className="w-full xl:w-56 shrink-0 space-y-2">
            {/* Row 1: New / Edit / Delete Square Tiles */}
            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                disabled={!canAction("items.create")}
                onClick={() => openNewCard()}
                className="sahl-tile py-2.5 px-1 flex flex-col items-center justify-center gap-1"
              >
                <Plus className="w-5 h-5 text-[#26A9E0] stroke-[2.5]" />
                <span>جديد</span>
              </button>

              <button
                type="button"
                disabled={!canEditAny || !activeItem}
                onClick={() => activeItem && openEditCard(activeItem)}
                className="sahl-tile py-2.5 px-1 flex flex-col items-center justify-center gap-1"
              >
                <Edit3 className="w-5 h-5 text-[#D97706]" />
                <span>تعديل</span>
              </button>

              <button
                type="button"
                disabled={!canAction("items.delete") || !activeItem}
                onClick={() => activeItem && void deleteItem(activeItem)}
                className="sahl-tile py-2.5 px-1 flex flex-col items-center justify-center gap-1"
              >
                <Trash2 className="w-5 h-5 text-red-600" />
                <span>حذف</span>
              </button>
            </div>

            {/* Print + Share/Export Excel */}
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => {
                  const list = filtered.slice(0, 100);
                  triggerSahlPrint(
                    {
                      kind: "stocktake",
                      titleAr: lowStockOnly ? "الأصناف التي تجاوزت أقل كمية" : "قائمة الأصناف",
                      docNumber: new Date().toISOString().slice(0, 10),
                      dateStr: new Date().toLocaleString("en-GB"),
                      lines: list.map((it) => ({
                        code: it.code || String(it.itemNumber),
                        barcode: it.barcode || "",
                        name: it.nameAr,
                        unitName: it.unitName,
                        quantity: it.quantity,
                        unitPrice: it.defaultSellPrice,
                        total: Math.round(it.quantity * it.defaultSellPrice * 100) / 100,
                      })),
                      total: Math.round(list.reduce((s, it) => s + it.quantity * it.defaultSellPrice, 0) * 100) / 100,
                    },
                    {
                      businessName: appSettings?.businessName || "like sahl",
                      businessPhone: appSettings?.businessPhone,
                      businessAddress: appSettings?.businessAddress,
                      taxNumber: appSettings?.taxNumber,
                      receiptFooter: appSettings?.receiptFooter,
                      currencySymbol: appSettings?.currencySymbol,
                    },
                    sahlConfig
                  );
                }}
                className="sahl-tile flex-1 py-2 px-2 flex items-center justify-center gap-1.5"
              >
                <Printer className="w-4 h-4 text-slate-800" />
                <span>طباعة قائمة الأصناف</span>
              </button>
              <button
                type="button"
                onClick={() => void exportExcelList()}
                title="تصدير قائمة الأصناف إلى Excel"
                className="sahl-tile px-2.5 py-2 flex items-center justify-center gap-1 text-[#15803D]"
              >
                <Share2 className="w-3.5 h-3.5 text-[#26A9E0]" />
                <span className="text-[10px]">Excel</span>
              </button>
            </div>

            {/* Reports & Operations Tiles */}
            <button
              type="button"
              disabled={!activeItem}
              onClick={() => activeItem && router.push(`/items/${activeItem.id}`)}
              className="sahl-tile w-full py-2 px-3 flex items-center justify-between"
            >
              <span>تقرير حركة الصنف</span>
              <span className="w-5 h-5 rounded-[2px] bg-[#F3C832] flex items-center justify-center text-slate-900">
                <FileText className="w-3.5 h-3.5" />
              </span>
            </button>

            <Link
              href="/reports?tab=inventory_value"
              className="sahl-tile w-full py-2 px-3 flex items-center justify-between"
            >
              <span>تقرير بضاعة مخزن</span>
              <span className="w-5 h-5 rounded-[2px] bg-[#F3C832] flex items-center justify-center text-slate-900">
                <BarChart3 className="w-3.5 h-3.5" />
              </span>
            </Link>

            <div className="grid grid-cols-2 gap-1.5">
              <Link
                href="/stocktake?tab=ledger"
                className="sahl-tile py-2 px-2 flex items-center justify-center gap-1 text-[11px]"
              >
                <Warehouse className="w-3.5 h-3.5 text-[#26A9E0]" />
                <span>حركة مخزن</span>
              </Link>
              <button
                type="button"
                onClick={() => setValidityModalOpen(true)}
                className="sahl-tile py-2 px-2 flex items-center justify-center gap-1 text-[11px]"
              >
                <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                <span>صلاحية الأصناف</span>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <Link
                href="/pricing"
                className="sahl-tile py-2 px-1.5 text-center text-[11px] flex items-center justify-center gap-1"
              >
                <Tag className="w-3.5 h-3.5 text-[#D97706]" />
                <span>تعديل أسعار البيع</span>
              </Link>
              <button
                type="button"
                disabled={!canAction("items.print_barcode")}
                onClick={() => {
                  const chosen =
                    checkedIds.size > 0
                      ? filtered.filter((i) => checkedIds.has(i.id))
                      : activeItem
                        ? [activeItem]
                        : filtered.slice(0, 24);
                  setBarcodePrintItems(chosen);
                  triggerSahlBarcodePrint(
                    chosen.map((it) => ({
                      nameAr: it.nameAr,
                      barcode: it.barcode,
                      itemNumber: it.itemNumber,
                      defaultSellPrice: it.defaultSellPrice,
                      tierPrices: it.tierPrices,
                    })),
                    {
                      businessName: appSettings?.businessName || "like sahl",
                      currencySymbol: appSettings?.currencySymbol,
                      taxEnabled: appSettings?.taxEnabled,
                      defaultTaxRate: appSettings?.defaultTaxRate,
                    },
                    sahlConfig
                  );
                }}
                className="sahl-tile py-2 px-1.5 text-[11px] flex items-center justify-center gap-1"
              >
                <Barcode className="w-3.5 h-3.5 text-slate-800" />
                <span>طباعة ملصقات الباركود</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => setSerialModalOpen(true)}
              className="sahl-tile w-full py-2 px-3 flex items-center justify-center gap-1.5"
            >
              <ScanSearch className="w-4 h-4 text-[#169F47]" />
              <span>بحث عن رقم سيريال</span>
            </button>

            {/* Bottom-Left Warehouse Breakdown Mini-Widget (Screenshot 1) */}
            <div className="sahl-panel bg-white p-2 space-y-1">
              <div className="text-[11px] font-extrabold text-[#26A9E0]">
                كمية الصنف في المخازن
              </div>
              <table className="sahl-grid text-[11px]">
                <thead>
                  <tr>
                    <th>المخزن</th>
                    <th className="text-center">المتاح</th>
                    <th className="text-center">كمية حجز</th>
                  </tr>
                </thead>
                <tbody>
                  {warehouses.map((w) => {
                    const whData = activeItem?.stockByWarehouse?.[w.id];
                    const qty = whData ? whData.qty : w.isDefault ? activeItem?.quantity ?? 0 : 0;
                    const res = whData ? whData.reserved : w.isDefault ? activeItem?.reservedQuantity ?? 0 : 0;
                    return (
                      <tr key={w.id} className="sahl-row-selected font-bold">
                        <td>{w.name}</td>
                        <td className="text-center">{fmtQty(qty)}</td>
                        <td className="text-center">{fmtQty(res)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </aside>
        </div>
      </div>

      {/* Serial / Barcode Quick Lookup Modal */}
      {serialModalOpen && (
        <div className="no-print fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-[4px] border border-[#D4D8DF] shadow-xl max-w-lg w-full p-4 space-y-3 text-xs">
            <div className="flex justify-between items-center border-b pb-2">
              <h3 className="font-extrabold text-sm">بحث عن رقم سيريال / باركود / كود صنف</h3>
              <button type="button" onClick={() => setSerialModalOpen(false)}><X className="w-4 h-4" /></button>
            </div>
            <input
              type="text"
              autoFocus
              value={serialQuery}
              onChange={(e) => setSerialQuery(e.target.value)}
              placeholder="امسح أو اكتب الباركود / السيريال / رقم الصنف..."
              className="sahl-input w-full px-3 py-2 font-mono font-bold"
            />
            <div className="max-h-64 overflow-y-auto">
              <table className="sahl-grid">
                <thead>
                  <tr>
                    <th>رقم</th>
                    <th>الباركود</th>
                    <th>الصنف</th>
                    <th>المتاح</th>
                    <th>البيع</th>
                  </tr>
                </thead>
                <tbody>
                  {serialMatches.map((m) => (
                    <tr
                      key={m.id}
                      onClick={() => {
                        setSelectedItemId(m.id);
                        setSerialModalOpen(false);
                      }}
                      className="cursor-pointer"
                    >
                      <td className="font-mono">#{m.itemNumber}</td>
                      <td className="font-mono">{m.barcode || "—"}</td>
                      <td className="font-bold">{m.nameAr}</td>
                      <td className="font-extrabold">{fmtQty(m.quantity)}</td>
                      <td className="font-bold text-[#169F47]">{fmtCurrency(m.defaultSellPrice)}</td>
                    </tr>
                  ))}
                  {serialQuery.trim() && serialMatches.length === 0 && (
                    <tr><td colSpan={5} className="text-center p-4 text-slate-400">لا توجد نتائج مطابقة.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Item Validity / Reorder & Store Status Alerts Modal */}
      {validityModalOpen && (
        <div className="no-print fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-[4px] border border-[#D4D8DF] shadow-xl max-w-2xl w-full p-4 space-y-3 text-xs max-h-[85vh] flex flex-col">
            <div className="flex justify-between items-center border-b pb-2">
              <h3 className="font-extrabold text-sm">متابعة صلاحية ونشاط الأصناف والتنبيهات المخزنية</h3>
              <button type="button" onClick={() => setValidityModalOpen(false)}><X className="w-4 h-4" /></button>
            </div>
            <div className="overflow-y-auto flex-1">
              <table className="sahl-grid">
                <thead>
                  <tr>
                    <th>رقم</th>
                    <th>الصنف</th>
                    <th>الكمية</th>
                    <th>الحالة</th>
                    <th>فحص</th>
                  </tr>
                </thead>
                <tbody>
                  {items
                    .filter((i) => !i.isActive || i.quantity <= 3)
                    .slice(0, 80)
                    .map((i) => (
                      <tr key={i.id}>
                        <td className="font-mono">#{i.itemNumber}</td>
                        <td className="font-bold">{i.nameAr}</td>
                        <td className="font-extrabold text-red-700">{fmtQty(i.quantity)}</td>
                        <td>{!i.isActive ? "موقوف" : i.quantity <= 0 ? "نفد (0)" : "رصيد منخفض"}</td>
                        <td>
                          <Link href={`/items/${i.id}`} className="text-[#26A9E0] font-bold hover:underline">
                            ملف الصنف
                          </Link>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 4-Tab Real Sahl Vibrant Green Item Card Modal (11_item_card_general.png) */}
      {cardOpen && (
        <div className="no-print fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-3">
          <div className="sahl-modal-green rounded-[3px] border border-[#0E873A] shadow-2xl max-w-3xl w-full overflow-hidden text-xs">
            {/* Modal Title Strip */}
            <div className="flex items-center justify-between px-4 py-2 bg-[#149F47] border-b border-[#0E873A]">
              <div className="flex items-center gap-2">
                <h3 className="font-black text-sm text-white">
                  {cardMode === "create" ? "كارت صنف جديد" : `تعديل الصنف — ${editingOriginal?.nameAr || ""}`}
                </h3>
                {cardMode === "edit" && (
                  <div className="flex gap-1">
                    <button onClick={() => navigateEdit(-1)} className="px-1.5 py-0.5 bg-white/15 hover:bg-white/25 rounded-[2px] text-white" title="الصنف السابق">
                      <ChevronRight className="w-4 h-4" />
                    </button>
                    <button onClick={() => navigateEdit(1)} className="px-1.5 py-0.5 bg-white/15 hover:bg-white/25 rounded-[2px] text-white" title="الصنف اللاحق">
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
              <button onClick={() => setCardOpen(false)} className="p-1 hover:bg-white/15 rounded-[2px] text-white">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3">
              {/* Top Section: Main Item Fields Right + Sahl Photo Box Left */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-start">
                <div className="sm:col-span-9 space-y-2">
                  <div>
                    <label className="font-extrabold mb-1 flex items-center gap-1 text-white">
                      <span>اسم الصنف *</span>
                      {cardMode === "edit" && !canEditName && <Lock className="w-3 h-3 text-amber-200" />}
                    </label>
                    <input
                      type="text"
                      disabled={cardMode === "edit" && !canEditName}
                      value={formNameAr}
                      onChange={(e) => setFormNameAr(e.target.value)}
                      placeholder="أدخل اسم الصنف..."
                      className="w-full px-3 py-1.5 bg-white text-slate-900 font-extrabold rounded-[2px] border border-white/70 focus:ring-2 focus:ring-[#F5D23B] outline-none disabled:bg-slate-200"
                    />
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="font-extrabold mb-1 flex items-center gap-1 text-white">
                        <span>سعر البيع</span>
                        {cardMode === "edit" && !canEditPrice && <Lock className="w-3 h-3 text-amber-200" />}
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        disabled={cardMode === "edit" && !canEditPrice}
                        value={formSellPrice}
                        onChange={(e) => setFormSellPrice(Number(e.target.value))}
                        className="w-full px-2.5 py-1.5 bg-white text-slate-900 font-black text-center rounded-[2px] outline-none disabled:bg-slate-200"
                      />
                    </div>
                    <div>
                      <label className="font-extrabold mb-1 flex items-center gap-1 text-white">
                        <span>أقل سعر بيع</span>
                        {cardMode === "edit" && !canEditPrice && <Lock className="w-3 h-3 text-amber-200" />}
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        disabled={cardMode === "edit" && !canEditPrice}
                        value={formMinSell}
                        onChange={(e) => setFormMinSell(Number(e.target.value))}
                        className="w-full px-2.5 py-1.5 bg-white text-slate-900 font-extrabold text-center rounded-[2px] outline-none disabled:bg-slate-200"
                      />
                    </div>
                    <div>
                      <label className="block font-extrabold mb-1 text-white">نسبة الخصم %</label>
                      <input
                        type="number"
                        min="0"
                        max="100"
                        disabled={cardMode === "edit" && !canEditPrice}
                        value={formDiscPct}
                        onChange={(e) => setFormDiscPct(Number(e.target.value))}
                        className="w-full px-2.5 py-1.5 bg-white text-slate-900 font-extrabold text-center rounded-[2px] outline-none disabled:bg-slate-200"
                      />
                    </div>
                  </div>
                </div>

                {/* Sahl Camera Preview Box (left top corner of card) */}
                <div className="sm:col-span-3 flex flex-col items-center justify-center">
                  <div className="w-full h-24 rounded-[2px] border-2 border-white/60 bg-[#149F47] flex flex-col items-center justify-center gap-1 text-white/90">
                    <Camera className="w-9 h-9 stroke-[1.6]" />
                    <span className="text-[10px] font-bold">
                      {editingOriginal ? `صنف #${editingOriginal.itemNumber}` : "صورة الصنف"}
                    </span>
                  </div>
                </div>
              </div>

              {/* Sahl Folder Tab Strip with Sky Cyan (#00B0F0) Active Tab */}
              <div className="flex gap-1 border-b-2 border-[#00B0F0] pt-1">
                {[
                  { key: "general", label: "عام" },
                  { key: "opening", label: "الكميات الإفتتاحية" },
                  { key: "units", label: "وحدات القياس" },
                  { key: "more", label: "المزيد" },
                ].map((t) => (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => setCardTab(t.key as CardTab)}
                    className={`px-4 py-1.5 rounded-t-[3px] font-extrabold transition ${
                      cardTab === t.key
                        ? "bg-[#00B0F0] text-slate-950"
                        : "bg-[#ECEFF3] text-slate-800 hover:bg-white"
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {/* Tab Content Panels wrapped in Inner Darker Green Sahl Group Boxes */}
              {cardTab === "general" && (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                  <div className="sahl-group-green rounded-[2px] p-3 space-y-2">
                    <div className="font-extrabold text-center text-white border-b border-white/20 pb-1">تصنيفات</div>
                    <div>
                      <label className="font-bold mb-1 flex items-center gap-1 text-white/95">
                        <span>التصنيف</span>
                        {cardMode === "edit" && !canEditMeta && <Lock className="w-3 h-3 text-amber-200" />}
                      </label>
                      <select
                        disabled={cardMode === "edit" && !canEditMeta}
                        value={formCatId}
                        onChange={(e) => setFormCatId(e.target.value)}
                        className="w-full px-2 py-1.5 bg-white text-slate-900 rounded-[2px] font-bold disabled:bg-slate-200"
                      >
                        <option value="">-- بدون تصنيف --</option>
                        {categories.map((c) => (
                          <option key={c.id} value={c.id}>{formatCategoryLabel(c.nameAr)}</option>
                        ))}
                      </select>
                    </div>
                    {cardMode === "create" ? (
                      <div>
                        <label className="block font-bold mb-1 text-white/95">أو تصنيف جديد</label>
                        <input
                          type="text"
                          value={formNewCat}
                          onChange={(e) => setFormNewCat(e.target.value)}
                          placeholder="اكتب اسماً جديداً..."
                          className="w-full px-2 py-1.5 bg-white text-slate-900 rounded-[2px]"
                        />
                      </div>
                    ) : (
                      <div>
                        <label className="block font-bold mb-1 text-white/95">الكمية الحالية بالمخزن</label>
                        <input
                          type="number"
                          min="0"
                          step="any"
                          disabled={!canEditQty}
                          value={formCurrentQty}
                          onChange={(e) => setFormCurrentQty(Number(e.target.value))}
                          className="w-full px-2 py-1.5 bg-white text-slate-900 rounded-[2px] font-black text-center disabled:bg-slate-200"
                        />
                      </div>
                    )}
                  </div>

                  <div className="sahl-group-green rounded-[2px] p-3 space-y-2">
                    <div className="font-extrabold text-center text-white border-b border-white/20 pb-1">أكواد الصنف</div>
                    <div>
                      <label className="font-bold mb-1 flex items-center gap-1 text-white/95">
                        <span>باركود</span>
                        {cardMode === "edit" && !canEditBarcode && <Lock className="w-3 h-3 text-amber-200" />}
                      </label>
                      <div className="flex gap-1">
                        <input
                          type="text"
                          disabled={cardMode === "edit" && !canEditBarcode}
                          value={formBarcode}
                          onChange={(e) => setFormBarcode(e.target.value)}
                          placeholder="تلقائي أو امسح..."
                          className="flex-1 min-w-0 px-2 py-1.5 bg-white text-slate-900 rounded-[2px] font-mono disabled:bg-slate-200"
                        />
                        {(cardMode === "create" || canEditBarcode) && (
                          <button
                            type="button"
                            onClick={() => setFormBarcode(`200${Math.floor(100000000 + Math.random() * 899999999)}`)}
                            title="توليد باركود تلقائي"
                            className="px-2 bg-[#ECEFF3] hover:bg-white text-slate-800 rounded-[2px]"
                          >
                            <Wand2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                    <div>
                      <label className="block font-bold mb-1 text-white/95">كود الصنف ١</label>
                      <input
                        type="text"
                        disabled={cardMode === "edit" && !canEditBarcode}
                        value={formCode}
                        onChange={(e) => setFormCode(e.target.value)}
                        className="w-full px-2 py-1.5 bg-white text-slate-900 rounded-[2px] font-mono disabled:bg-slate-200"
                      />
                    </div>
                  </div>

                  <div className="sahl-group-green rounded-[2px] p-3 space-y-2">
                    <div className="font-extrabold text-center text-white border-b border-white/20 pb-1">عام</div>
                    <div>
                      <label className="block font-bold mb-1 text-white/95">أقل كمية للصنف</label>
                      <input
                        type="number"
                        min="0"
                        disabled={cardMode === "edit" && !canEditMeta}
                        value={formReorder}
                        onChange={(e) => setFormReorder(Number(e.target.value))}
                        className="w-full px-2 py-1.5 bg-white text-slate-900 rounded-[2px] text-center font-bold disabled:bg-slate-200"
                      />
                    </div>
                    {cardMode === "edit" && (
                      <label className="flex items-center gap-2 font-bold text-white cursor-pointer pt-1">
                        <input type="checkbox" disabled={!canEditMeta} checked={formIsActive} onChange={(e) => setFormIsActive(e.target.checked)} />
                        <span>صنف نشط ومتاح</span>
                      </label>
                    )}
                    {cardMode === "create" && (
                      <label className="flex items-center gap-2 font-bold text-white cursor-pointer pt-1">
                        <input type="checkbox" checked={formPublishStore} onChange={(e) => setFormPublishStore(e.target.checked)} />
                        <span>نشر ومزامنة مع Joe Store</span>
                      </label>
                    )}
                  </div>
                </div>
              )}

              {cardTab === "opening" && (
                <div className="sahl-group-green rounded-[2px] p-3 space-y-3">
                  <div className="bg-[#FDF1C6] text-amber-950 p-2.5 rounded-[2px] font-bold">
                    ملاحظة سهل: الكمية الإفتتاحية وتكلفة الشراء تُسجل لأول مرة فقط؛ وفي وضع التعديل يمكنك ضبط الكمية الحالية (إذا امتلكت الصلاحية).
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block font-bold mb-1 text-white">{cardMode === "edit" ? "الكمية الحالية بالمخزن" : "الكمية الافتتاحية"}</label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        disabled={cardMode === "edit" && !canEditQty}
                        value={cardMode === "edit" ? formCurrentQty : formOpeningQty}
                        onChange={(e) =>
                          cardMode === "edit" ? setFormCurrentQty(Number(e.target.value)) : setFormOpeningQty(Number(e.target.value))
                        }
                        className="w-full px-3 py-1.5 bg-white text-slate-900 rounded-[2px] font-black disabled:bg-slate-200"
                      />
                    </div>
                    {showCosts && (
                      <div>
                        <label className="block font-bold mb-1 text-white">سعر شراء القطعة</label>
                        <input
                          type="number"
                          min="0"
                          step="any"
                          disabled={cardMode === "edit"}
                          value={formOpeningCost}
                          onChange={(e) => setFormOpeningCost(Number(e.target.value))}
                          className="w-full px-3 py-1.5 bg-white text-slate-900 rounded-[2px] font-black disabled:bg-slate-200"
                        />
                      </div>
                    )}
                  </div>
                </div>
              )}

              {cardTab === "units" && (
                <div className="sahl-group-green rounded-[2px] p-3 space-y-2">
                  <label className="block font-bold text-white">وحدة القياس الأساسية</label>
                  <select
                    disabled={cardMode === "edit" && !canEditMeta}
                    value={formUnitId}
                    onChange={(e) => setFormUnitId(e.target.value)}
                    className="w-full px-3 py-2 bg-white text-slate-900 rounded-[2px] font-bold disabled:bg-slate-200"
                  >
                    {units.map((u) => <option key={u.id} value={u.id}>{u.nameAr}</option>)}
                  </select>
                </div>
              )}

              {cardTab === "more" && (
                <div className="sahl-group-green rounded-[2px] p-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {priceTiers
                    .filter((t) => t.id !== "tier-retail")
                    .map((t) => (
                      <div key={t.id}>
                        <label className="block font-bold mb-1 text-white">سعر {t.nameAr}</label>
                        <input
                          type="number"
                          min="0"
                          step="any"
                          disabled={cardMode === "edit" && !canEditPrice}
                          value={formTierPrices[t.id] ?? 0}
                          onChange={(e) => setFormTierPrices((p) => ({ ...p, [t.id]: Number(e.target.value) }))}
                          className="w-full px-3 py-1.5 bg-white text-slate-900 rounded-[2px] font-bold disabled:bg-slate-200"
                        />
                      </div>
                    ))}
                  <div className="sm:col-span-2">
                    <label className="block font-bold mb-1 text-white">مواصفات الصنف</label>
                    <textarea
                      rows={3}
                      disabled={cardMode === "edit" && !canEditMeta}
                      value={formSpecs}
                      onChange={(e) => setFormSpecs(e.target.value)}
                      className="w-full px-3 py-1.5 bg-white text-slate-900 rounded-[2px] disabled:bg-slate-200"
                    />
                  </div>
                </div>
              )}

              {cardMsg && (
                <p className="text-xs font-extrabold text-slate-950 bg-[#F5D23B] px-3 py-1.5 rounded-[2px]">
                  {cardMsg}
                </p>
              )}

              {/* Bottom 4 Action Buttons matching 11_item_card_general.png */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/25">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void saveCard("close")}
                    className="bg-[#F5D23B] hover:bg-[#E7BE1E] text-slate-950 font-black px-7 py-2 rounded-[2px] flex flex-col items-center leading-tight shadow-xs"
                  >
                    <span className="flex items-center gap-1 text-xs"><Check className="w-4 h-4 text-[#00A8E8] stroke-[3]" /> حفظ</span>
                    <span className="text-[9px] text-slate-700 font-bold">ENTER</span>
                  </button>
                  {cardMode === "create" && (
                    <>
                      <button
                        type="button"
                        onClick={() => void saveCard("new")}
                        className="bg-[#ECEFF3] hover:bg-white text-slate-900 font-extrabold px-5 py-2 rounded-[2px] flex flex-col items-center leading-tight"
                      >
                        <span className="text-xs">+ حفظ | جديد</span>
                        <span className="text-[9px] text-slate-500 font-bold">CTRL+ENTER</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void saveCard("duplicate")}
                        className="bg-[#ECEFF3] hover:bg-white text-slate-900 font-extrabold px-5 py-2 rounded-[2px] flex flex-col items-center leading-tight"
                      >
                        <span className="text-xs">+ حفظ | تكرار</span>
                        <span className="text-[9px] text-slate-500 font-bold">ALT+ENTER</span>
                      </button>
                    </>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setCardOpen(false)}
                  className="bg-[#E2E5EA] hover:bg-white text-slate-900 font-extrabold px-6 py-2.5 rounded-[2px]"
                >
                  تراجع
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Item Inquiry Modal ("استعلام عن صنف" matching Sahl CustomersInqueryForm) */}
      {inquiryModalOpen && (() => {
        const iq = inquiryQuery.trim();
        const hit = iq
          ? (items.find((i) => `${i.barcode || ""}`.toLowerCase() === iq.toLowerCase() || String(i.itemNumber) === iq) ||
            searchErpItems(items, iq, { topK: 1 }).results[0]?.item ||
            null)
          : activeItem || items[0] || null;
        const f = sahlConfig.inquiryFields;
        const tierList = priceTiers.slice(0, 4);
        return (
          <div className="no-print fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4">
            <div className="bg-white rounded-[4px] border-2 border-[#00A2E8] shadow-2xl max-w-xl w-full p-4 space-y-3 text-xs">
              <div className="flex justify-between items-center border-b pb-2">
                <h3 className="font-extrabold text-sm text-[#00A2E8]">استعلام عن صنف</h3>
                <button type="button" onClick={() => setInquiryModalOpen(false)}><X className="w-4 h-4" /></button>
              </div>
              <input
                type="text"
                autoFocus
                value={inquiryQuery}
                onChange={(e) => setInquiryQuery(e.target.value)}
                placeholder="امسح الباركود أو اكتب اسم الصنف..."
                className="w-full h-11 px-3 bg-[#C84B2C] text-white placeholder:text-white/80 font-extrabold text-sm rounded-[2px] outline-none"
              />
              {hit ? (
                <div className="space-y-3">
                  <div className="bg-[#F4F5F7] border border-[#D4D8DF] p-3 text-center">
                    <div className="text-lg font-black text-slate-900">{hit.nameAr}</div>
                    <div className="text-[11px] font-mono text-slate-500 mt-0.5">#{hit.itemNumber} · باركود: {hit.barcode || "—"}</div>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-center">
                    {f.showQty && (
                      <div className="bg-[#1AB353] text-white p-3">
                        <div className="text-[11px] font-bold">الكمية المتاحة</div>
                        <div className="text-2xl font-black">{fmtQty(hit.quantity)}</div>
                      </div>
                    )}
                    {tierList.map((tier, idx) => {
                      const showFlag = idx === 0 ? f.showPrice1 : idx === 1 ? f.showPrice2 : idx === 2 ? f.showPrice3 : f.showPrice4;
                      if (!showFlag) return null;
                      const val = hit.tierPrices?.[tier.id] ?? (idx === 0 ? hit.defaultSellPrice : 0);
                      return (
                        <div key={tier.id} className="bg-[#F5D23B] text-slate-950 p-3 border border-[#D8B41D]">
                          <div className="text-[11px] font-bold">{tier.nameAr}</div>
                          <div className="text-xl font-black">{fmtCurrency(val)}</div>
                        </div>
                      );
                    })}
                  </div>
                  <div className="flex justify-between gap-2 pt-1">
                    <Link href={`/items/${hit.id}`} className="sahl-btn-green px-4 py-1.5">فتح حركة وتفاصيل الصنف</Link>
                    <button type="button" onClick={() => setInquiryModalOpen(false)} className="sahl-tile px-5 py-1.5">إغلاق</button>
                  </div>
                </div>
              ) : (
                <div className="p-6 text-center text-slate-400 font-bold">لا يوجد صنف مطابق.</div>
              )}
            </div>
          </div>
        );
      })()}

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
