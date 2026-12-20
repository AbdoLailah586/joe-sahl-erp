"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useErp } from "@/context/ErpContext";
import type { CachedAccount, CachedItem } from "@/lib/client-cache";
import { computeInvoiceTotals, round2 } from "@/lib/accounting";
import { isOfflineNetworkError } from "@/lib/offline-queue";
import { buildBarcodeSvgString } from "@/lib/barcode";
import { formatCategoryLabel } from "@/lib/format";
import { triggerSahlBarcodePrint, triggerSahlPrint } from "@/lib/sahl-print";
import type { SahlDocTemplateKind } from "@/lib/sahl-config";
import { ViewCustomizerBar, type ActiveViewConfig } from "@/components/ViewCustomizerBar";
import {
  Search,
  Trash2,
  Printer,
  Settings2,
  Pin,
  AlertTriangle,
  Percent,
  UserPlus,
  RotateCcw,
  Sparkles,
  X,
  ShoppingCart,
  Check,
  Wallet,
  ChevronsRight,
  ChevronRight,
  ChevronLeft,
  ChevronsLeft,
  ChevronUp,
  ChevronDown,
  Tag,
  HelpCircle,
  FileSpreadsheet,
  Power,
  Plus,
  SlidersHorizontal,
  Wifi,
  WifiOff,
  Save,
} from "lucide-react";

export type InvoiceScreenMode = "sale" | "quote" | "purchase" | "sale_return" | "purchase_return";

interface CartLine {
  rowKey: string;
  item: CachedItem;
  quantity: number;
  unitPrice: number;
  itemDiscountType: "fixed" | "percent";
  itemDiscountValue: number;
  sourceInvoiceItemId?: string;
}

export function InvoiceEditor({ mode }: { mode: InvoiceScreenMode }) {
  const {
    bootstrap,
    appSettings,
    sahlConfig,
    effectiveUser,
    isOffline,
    canAction,
    canTab,
    maxDiscountPct,
    isFlag,
    hiddenCols,
    isColReadonly,
    fmtCurrency,
    fmtQty,
    fmtDateTime,
    beep,
    refreshSessionAndData,
    queueOfflineAction,
  } = useErp();

  const items = bootstrap?.items || [];
  const accounts = bootstrap?.accounts || [];
  const warehouses = bootstrap?.warehouses || [];
  const treasuries = bootstrap?.treasuries || [];
  const priceTiers = bootstrap?.priceTiers || [];
  const categories = bootstrap?.categories || [];

  // Settings toggles
  const [instantAdd, setInstantAdd] = useState(() => isFlag("pos_instant_add"));
  const [duplicateLines, setDuplicateLines] = useState(() => isFlag("pos_duplicate_lines"));
  const [showRefField, setShowRefField] = useState(() => isFlag("pos_reference_no"));
  const [autoPrint, setAutoPrint] = useState(() => sahlConfig.printOptions.autoPrintOnSave);
  useEffect(() => {
    setAutoPrint(sahlConfig.printOptions.autoPrintOnSave);
  }, [sahlConfig.printOptions.autoPrintOnSave]);
  const [autoInvoiceReturnModal, setAutoInvoiceReturnModal] = useState(
    () => (mode === "sale_return" ? isFlag("returns_auto_invoice_prompt") : false)
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [customizerModalOpen, setCustomizerModalOpen] = useState(false);

  // Header fields
  const [warehouseId, setWarehouseId] = useState(warehouses[0]?.id || "wh-main");
  const [treasuryId, setTreasuryId] = useState(() => {
    if (typeof window !== "undefined") {
      return localStorage.getItem("sahl_pinned_treasury") || treasuries[0]?.id || "tr-cash";
    }
    return treasuries[0]?.id || "tr-cash";
  });
  const [treasuryPinned, setTreasuryPinned] = useState(true);
  const [tierPinned, setTierPinned] = useState(true);
  const [paymentMode, setPaymentMode] = useState<"cash" | "credit" | "partial">("cash");
  const [accountId, setAccountId] = useState<string>("");
  const [priceTierId, setPriceTierId] = useState<string>(() => {
    if (typeof window !== "undefined") {
      return localStorage.getItem("sahl_pinned_price_tier") || "tier-retail";
    }
    return "tier-retail";
  });
  const [referenceNo, setReferenceNo] = useState("");
  const [notes, setNotes] = useState("");
  const [isReserved, setIsReserved] = useState(false);
  const [originalInvoiceId, setOriginalInvoiceId] = useState<string | null>(null);

  // Discounts & Extras
  const [discountType, setDiscountType] = useState<"fixed" | "percent">("fixed");
  const [discountValue, setDiscountValue] = useState<number>(0);
  const [roundingDiscount, setRoundingDiscount] = useState<number>(0);
  const [extraChargeName, setExtraChargeName] = useState("");
  const [extraChargeType, setExtraChargeType] = useState<"fixed" | "percent">("fixed");
  const [extraChargeValue, setExtraChargeValue] = useState<number>(0);

  // Entry Bar (1 Search -> 2 Qty -> 3 Price -> 4 Add)
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedItem, setSelectedItem] = useState<CachedItem | null>(null);
  const [entryQty, setEntryQty] = useState<number>(1);
  const [entryPrice, setEntryPrice] = useState<number>(0);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [selectedRowKey, setSelectedRowKey] = useState<string | null>(null);
  const [activeCatFilter, setActiveCatFilter] = useState<string | null>(null);

  const searchRef = useRef<HTMLInputElement>(null);
  const qtyRef = useRef<HTMLInputElement>(null);
  const priceRef = useRef<HTMLInputElement>(null);

  // Modals & History Navigator
  const [inquiryItem, setInquiryItem] = useState<CachedItem | null>(null);
  const [inquiryListOpen, setInquiryListOpen] = useState(false);
  const [inquiryFilter, setInquiryFilter] = useState("");
  const [lineMoreModal, setLineMoreModal] = useState<CartLine | null>(null);
  const [partialPayModalOpen, setPartialPayModalOpen] = useState(false);
  const [partialPaidAmount, setPartialPaidAmount] = useState<number>(0);
  const [cashTendered, setCashTendered] = useState<number>(0);
  const [quickAccModal, setQuickAccModal] = useState(false);
  const [quickAccName, setQuickAccName] = useState("");
  const [quickAccPhone, setQuickAccPhone] = useState("");
  const [quickItemModal, setQuickItemModal] = useState(false);
  const [quickItemName, setQuickItemName] = useState("");
  const [quickItemSell, setQuickItemSell] = useState(0);
  const [returnFromInvModal, setReturnFromInvModal] = useState(autoInvoiceReturnModal);
  const [invLookupQuery, setInvLookupQuery] = useState("");
  const [foundInvoices, setFoundInvoices] = useState<Array<Record<string, unknown>>>([]);
  const [pickedReturnInv, setPickedReturnInv] = useState<Record<string, unknown> | null>(null);
  const [returnLineQtys, setReturnLineQtys] = useState<Record<string, number>>({});

  const [recentInvoices, setRecentInvoices] = useState<Array<Record<string, unknown>>>([]);
  const [historyIndex, setHistoryIndex] = useState<number>(-1);
  const [historyModalOpen, setHistoryModalOpen] = useState(false);

  const [printMode, setPrintMode] = useState<"receipt" | "barcodes">("receipt");
  const [savedInvoiceResult, setSavedInvoiceResult] = useState<{
    id: string;
    invoiceNumber: number | string;
    total: number;
    lines: CartLine[];
  } | null>(null);
  const [statusMsg, setStatusMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [hoverProfitVisible, setHoverProfitVisible] = useState(false);

  const [viewConfig, setViewConfig] = useState<ActiveViewConfig>({
    viewMode: "compact_table",
    visibleColumns: ["barcode", "nameAr", "unitName", "availableQty", "quantity", "unitPrice", "itemDiscount", "lineSubtotal", "lineFinal"],
    columnOrder: ["barcode", "nameAr", "unitName", "availableQty", "quantity", "unitPrice", "itemDiscount", "lineSubtotal", "lineFinal", "unitCost", "lineProfit"],
    hiddenWidgets: [],
  });

  useEffect(() => {
    if (warehouses[0] && !warehouses.some((w) => w.id === warehouseId)) {
      setWarehouseId(warehouses[0].id);
    }
  }, [warehouses, warehouseId]);

  useEffect(() => {
    if (treasuryPinned && treasuryId && typeof window !== "undefined") {
      localStorage.setItem("sahl_pinned_treasury", treasuryId);
    }
  }, [treasuryPinned, treasuryId]);

  useEffect(() => {
    if (tierPinned && priceTierId && typeof window !== "undefined") {
      localStorage.setItem("sahl_pinned_price_tier", priceTierId);
    }
  }, [tierPinned, priceTierId]);

  const loadRecentInvoices = useCallback(async () => {
    if (isOffline) return;
    try {
      const res = await fetch(`/api/invoices?type=${mode}`, { cache: "no-store" });
      if (res.ok) {
        const d = await res.json();
        setRecentInvoices(d.invoices || []);
      }
    } catch {
      // Ignore while offline
    }
  }, [mode, isOffline]);

  useEffect(() => {
    void loadRecentInvoices();
  }, [loadRecentInvoices]);

  const selectedAccount = useMemo<CachedAccount | null>(
    () => accounts.find((a) => a.id === accountId) || null,
    [accounts, accountId]
  );

  function handleSelectAccount(newAccId: string) {
    setAccountId(newAccId);
    const acc = accounts.find((a) => a.id === newAccId);
    if (acc?.defaultPriceTierId && (mode === "sale" || mode === "quote")) {
      setPriceTierId(acc.defaultPriceTierId);
    }
  }

  function resolveItemDefaultPrice(it: CachedItem, tier = priceTierId): number {
    if (mode === "purchase" || mode === "purchase_return") {
      return Number(it.lastPurchasePrice ?? it.weightedAvgCost ?? 0);
    }
    return Number(it.tierPrices?.[tier] ?? it.defaultSellPrice ?? 0);
  }

  function handleChangePriceTier(nextTierId: string) {
    setPriceTierId(nextTierId);
    if (selectedItem) {
      setEntryPrice(resolveItemDefaultPrice(selectedItem, nextTierId));
    }
    setCart((prev) =>
      prev.map((l) => ({
        ...l,
        unitPrice: resolveItemDefaultPrice(l.item, nextTierId),
      }))
    );
  }

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return items
      .filter((i) => {
        if (!i.isActive) return false;
        const hay = `${i.itemNumber} ${i.code || ""} ${i.barcode || ""} ${i.nameAr} ${i.nameEn}`.toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 12);
  }, [items, searchQuery]);

  const categoryQuickItems = useMemo(() => {
    if (!activeCatFilter) return [];
    return items
      .filter((i) => i.isActive && (activeCatFilter === "__all__" || i.categoryId === activeCatFilter))
      .slice(0, 18);
  }, [items, activeCatFilter]);

  const addItemToCart = useCallback(
    async (it: CachedItem, qty: number, priceOverride?: number) => {
      setHistoryIndex(-1);
      let unitPrice = priceOverride !== undefined ? priceOverride : resolveItemDefaultPrice(it);

      if (mode === "sale_return" && !originalInvoiceId && accountId && priceOverride === undefined) {
        const r = await fetch(`/api/invoices/last-customer-price?accountId=${accountId}&itemId=${it.id}`);
        if (r.ok) {
          const d = await r.json();
          if (d.unitPrice != null) unitPrice = Number(d.unitPrice);
        }
      }

      const defaultDisc = mode === "sale" || mode === "quote" ? Number(it.defaultDiscountPct || 0) : 0;

      setCart((prev) => {
        if (!duplicateLines) {
          const idx = prev.findIndex((l) => l.item.id === it.id && !l.sourceInvoiceItemId);
          if (idx !== -1) {
            const copy = [...prev];
            copy[idx] = { ...copy[idx], quantity: copy[idx].quantity + qty };
            setSelectedRowKey(copy[idx].rowKey);
            return copy;
          }
        }
        const rowKey = `${it.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        setSelectedRowKey(rowKey);
        return [
          ...prev,
          {
            rowKey,
            item: it,
            quantity: qty,
            unitPrice,
            itemDiscountType: "percent",
            itemDiscountValue: defaultDisc,
          },
        ];
      });

      beep("scan");
      setSearchQuery("");
      setSelectedItem(null);
      setEntryQty(1);
      setEntryPrice(0);
      searchRef.current?.focus();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [duplicateLines, mode, originalInvoiceId, accountId, priceTierId, beep]
  );

  async function pickItemFromSearch(it: CachedItem) {
    if (instantAdd) {
      await addItemToCart(it, 1);
      return;
    }
    let price = resolveItemDefaultPrice(it);
    if (mode === "sale_return" && !originalInvoiceId && accountId) {
      const r = await fetch(`/api/invoices/last-customer-price?accountId=${accountId}&itemId=${it.id}`);
      if (r.ok) {
        const d = await r.json();
        if (d.unitPrice != null) price = Number(d.unitPrice);
      }
    }
    setSelectedItem(it);
    setSearchQuery(it.nameAr);
    setEntryQty(1);
    setEntryPrice(price);
    setTimeout(() => qtyRef.current?.select(), 20);
  }

  async function handleSearchKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter") {
      e.preventDefault();
      const q = searchQuery.trim();
      if (!q) return;
      const exactBarcode = items.find(
        (i) => i.barcode?.toLowerCase() === q.toLowerCase() || i.code?.toLowerCase() === q.toLowerCase()
      );
      if (exactBarcode) {
        if (instantAdd) {
          await addItemToCart(exactBarcode, 1);
        } else {
          await pickItemFromSearch(exactBarcode);
        }
        return;
      }
      if (searchResults.length > 0) {
        await pickItemFromSearch(searchResults[0]);
      } else if (mode === "purchase") {
        setQuickItemName(q);
        setQuickItemModal(true);
      }
    }
  }

  const taxRate = appSettings?.taxEnabled ? Number(appSettings.defaultTaxRate || 0) : 0;
  const computed = useMemo(
    () =>
      computeInvoiceTotals({
        lines: cart.map((c) => ({
          itemId: c.item.id,
          quantity: c.quantity,
          unitPrice: c.unitPrice,
          itemDiscountType: c.itemDiscountType,
          itemDiscountValue: c.itemDiscountValue,
          unitCostSnapshot: Number(c.item.weightedAvgCost ?? 0),
        })),
        discountType,
        discountValue,
        roundingDiscount,
        extraChargeType,
        extraChargeValue,
        taxRatePct: taxRate,
      }),
    [cart, discountType, discountValue, roundingDiscount, extraChargeType, extraChargeValue, taxRate]
  );

  const balanceBefore = selectedAccount ? Number(selectedAccount.currentBalance) : 0;
  const balanceAfter = useMemo(() => {
    if (!selectedAccount || mode === "quote" || paymentMode === "cash") return balanceBefore;
    if (mode === "sale") return round2(balanceBefore + computed.total - (paymentMode === "partial" ? partialPaidAmount : 0));
    if (mode === "sale_return") return round2(balanceBefore - computed.total);
    if (mode === "purchase") return round2(balanceBefore - computed.total + (paymentMode === "partial" ? partialPaidAmount : 0));
    if (mode === "purchase_return") return round2(balanceBefore + computed.total);
    return balanceBefore;
  }, [selectedAccount, mode, paymentMode, balanceBefore, computed.total, partialPaidAmount]);

  const modeLabels: Record<InvoiceScreenMode, { title: string; badge: string; bg: string; border: string }> = {
    sale: { title: "فاتورة بيع", badge: "بيع", bg: "bg-[#00C167]", border: "border-[#009950]" },
    quote: { title: "عرض أسعار وحجز", badge: "عرض أسعار", bg: "bg-[#008E7B]", border: "border-[#006F60]" },
    purchase: { title: "فاتورة مشتريات", badge: "شراء", bg: "bg-[#D8432E]", border: "border-[#B23220]" },
    sale_return: { title: "مرتجع بيع", badge: "مرتجع بيع", bg: "bg-[#00A86D]", border: "border-[#008354]" },
    purchase_return: { title: "مرتجع شراء", badge: "مرتجع شراء", bg: "bg-[#983352]", border: "border-[#78233E]" },
  };

  function resetForm() {
    setCart([]);
    setSelectedRowKey(null);
    setDiscountValue(0);
    setRoundingDiscount(0);
    setExtraChargeName("");
    setExtraChargeValue(0);
    setReferenceNo("");
    setNotes("");
    setOriginalInvoiceId(null);
    setHistoryIndex(-1);
    searchRef.current?.focus();
  }

  async function submitInvoice(
    finalPayMode: "cash" | "credit" | "partial",
    paidAmt: number,
    options?: { printAfter?: boolean; resetAfter?: boolean }
  ) {
    if (cart.length === 0) {
      setStatusMsg({ type: "err", text: "أضف صنفاً واحداً على الأقل قبل الحفظ" });
      beep("error");
      return false;
    }
    if (mode !== "quote" && (finalPayMode === "credit" || finalPayMode === "partial") && !accountId) {
      setStatusMsg({ type: "err", text: "الفاتورة الآجلة تتطلب اختيار حساب عميل أو مورد" });
      beep("error");
      return false;
    }

    setSaving(true);
    setStatusMsg(null);
    const invoicePayload = {
      invoiceType: mode,
      warehouseId,
      treasuryId: finalPayMode === "credit" ? null : treasuryId,
      accountId: accountId || null,
      priceTierId,
      paymentMode: finalPayMode,
      paidAmount: paidAmt,
      referenceNo,
      originalInvoiceId,
      discountType,
      discountValue,
      roundingDiscount,
      extraChargeName,
      extraChargeType,
      extraChargeValue,
      isReserved: mode === "quote" ? isReserved : false,
      notes,
      lines: cart.map((c) => ({
        itemId: c.item.id,
        quantity: c.quantity,
        unitPrice: c.unitPrice,
        itemDiscountType: c.itemDiscountType,
        itemDiscountValue: c.itemDiscountValue,
        sourceInvoiceItemId: c.sourceInvoiceItemId,
      })),
    };

    const queueAsOffline = async () => {
      if (!isFlag("offline_pos_mode")) {
        setStatusMsg({ type: "err", text: "لا يوجد اتصال بالإنترنت، وميزة البيع الأوفلاين معطلة من الإعدادات." });
        beep("error");
        return false;
      }
      const clientOpId = `off-inv-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const localNo = `OFF-${String(Date.now()).slice(-5)}`;
      const stockDeltas =
        mode === "quote"
          ? []
          : cart.map((c) => ({
              itemId: c.item.id,
              qtyDelta: mode === "sale" || mode === "purchase_return" ? -c.quantity : c.quantity,
            }));

      await queueOfflineAction({
        clientOpId,
        kind: "invoice",
        endpoint: "/api/invoices",
        payload: invoicePayload,
        localReceiptNumber: localNo,
        summaryAr: `${modeLabels[mode].title} (${cart.length} أصناف)`,
        totalAmount: computed.total,
        stockDeltas,
        createdAt: new Date().toISOString(),
      });

      beep("save");
      const snapLines = [...cart];
      setSavedInvoiceResult({
        id: clientOpId,
        invoiceNumber: localNo,
        total: computed.total,
        lines: snapLines,
      });
      setStatusMsg({
        type: "ok",
        text: `تم حفظ الفاتورة محلياً برقم ${localNo} (وضع الأوفلاين) — سيتم رفعها للسيرفر تلقائياً فور عودة الإنترنت.`,
      });
      if (options?.printAfter || autoPrint) {
        setPrintMode("receipt");
        printInvoiceWithSahlEngine(localNo, snapLines, computed.total, paidAmt);
      }
      if (options?.resetAfter) resetForm();
      return true;
    };

    try {
      if (isOffline || (typeof navigator !== "undefined" && navigator.onLine === false)) {
        return await queueAsOffline();
      }

      const res = await fetch("/api/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(invoicePayload),
      });
      const d = await res.json();
      if (!res.ok) {
        setStatusMsg({ type: "err", text: d.error || "فشل حفظ الفاتورة" });
        beep("error");
        return false;
      }

      beep("save");
      const snapLines = [...cart];
      setSavedInvoiceResult({
        id: d.id,
        invoiceNumber: d.invoiceNumber,
        total: computed.total,
        lines: snapLines,
      });
      setStatusMsg({ type: "ok", text: `تم حفظ الفاتورة رقم #${d.invoiceNumber} بنجاح (${fmtCurrency(computed.total)})` });
      if (options?.printAfter || autoPrint) {
        setPrintMode("receipt");
        printInvoiceWithSahlEngine(d.invoiceNumber, snapLines, computed.total, paidAmt);
      }
      if (options?.resetAfter) resetForm();
      await refreshSessionAndData(true);
      await loadRecentInvoices();
      return true;
    } catch (err) {
      if (isOfflineNetworkError(err)) {
        return await queueAsOffline();
      }
      setStatusMsg({ type: "err", text: "حدث خطأ غير متوقع أثناء الحفظ" });
      beep("error");
      return false;
    } finally {
      setSaving(false);
    }
  }

  function printInvoiceWithSahlEngine(docNumber: string | number, linesToPrint: CartLine[], totalToPrint: number, paidAmt?: number) {
    const kindMap: Record<InvoiceScreenMode, SahlDocTemplateKind> = {
      sale: "sale",
      quote: "quote",
      purchase: "purchase",
      sale_return: "sale_return",
      purchase_return: "purchase_return",
    };
    const acc = accounts.find((a) => a.id === accountId);
    const wh = warehouses.find((w) => w.id === warehouseId);
    const tr = treasuries.find((t) => t.id === treasuryId);
    triggerSahlPrint(
      {
        kind: kindMap[mode],
        titleAr: modeLabels[mode].title,
        titleEn: mode.toUpperCase(),
        docNumber,
        dateStr: new Date().toLocaleString("en-GB"),
        accountName: acc?.name,
        accountPhone: acc?.phone,
        previousBalance: acc ? Number(acc.currentBalance || 0) : null,
        currentBalance:
          acc && paymentMode !== "cash"
            ? round2(Number(acc.currentBalance || 0) + (totalToPrint - Number(paidAmt || 0)))
            : acc
              ? Number(acc.currentBalance || 0)
              : null,
        paymentMode: paymentMode === "cash" ? "نقدي" : paymentMode === "credit" ? "آجل" : "جزئي",
        warehouseName: wh?.name,
        treasuryName: tr?.name,
        cashierName: effectiveUser?.displayName || "",
        referenceNo: referenceNo || undefined,
        notes: notes || undefined,
        lines: linesToPrint.map((l) => ({
          code: l.item.code || String(l.item.itemNumber),
          barcode: l.item.barcode || "",
          name: l.item.nameAr,
          unitName: l.item.unitName,
          quantity: l.quantity,
          unitPrice: l.unitPrice,
          discount: l.itemDiscountType === "percent" ? round2((l.quantity * l.unitPrice * l.itemDiscountValue) / 100) : l.itemDiscountValue,
          total: round2(l.quantity * l.unitPrice - (l.itemDiscountType === "percent" ? (l.quantity * l.unitPrice * l.itemDiscountValue) / 100 : l.itemDiscountValue)),
        })),
        subtotal: computed.subtotal,
        discountAmount: computed.discountAmount + computed.roundingDiscount,
        extraChargeName: extraChargeName || undefined,
        extraChargeAmount: computed.extraChargeAmount,
        taxAmount: computed.taxAmount,
        total: totalToPrint,
        paidAmount: paidAmt,
        remainingAmount: paidAmt != null ? Math.max(0, round2(totalToPrint - paidAmt)) : undefined,
      },
      {
        businessName: appSettings?.businessName || "like sahl",
        businessPhone: appSettings?.businessPhone,
        businessAddress: appSettings?.businessAddress,
        taxNumber: appSettings?.taxNumber,
        receiptFooter: appSettings?.receiptFooter,
        currencySymbol: appSettings?.currencySymbol,
        taxEnabled: appSettings?.taxEnabled,
        defaultTaxRate: appSettings?.defaultTaxRate,
      },
      sahlConfig
    );
  }

  function printCartBarcodesWithSahlEngine() {
    if (cart.length === 0) return;
    triggerSahlBarcodePrint(
      cart.map((l) => ({
        nameAr: l.item.nameAr,
        barcode: l.item.barcode,
        itemNumber: l.item.itemNumber,
        defaultSellPrice: l.unitPrice,
        tierPrices: l.item.tierPrices,
        copies: Math.max(1, Math.round(l.quantity)),
      })),
      {
        businessName: appSettings?.businessName || "like sahl",
        currencySymbol: appSettings?.currencySymbol,
        taxEnabled: appSettings?.taxEnabled,
        defaultTaxRate: appSettings?.defaultTaxRate,
      },
      sahlConfig
    );
  }

  function handleSaveClick(options?: { printAfter?: boolean; resetAfter?: boolean }) {
    if (mode !== "quote" && paymentMode === "credit" && isFlag("pos_credit_sales")) {
      setPartialPaidAmount(0);
      setCashTendered(0);
      setPartialPayModalOpen(true);
      return;
    }
    void submitInvoice(
      paymentMode,
      paymentMode === "cash" ? computed.total : partialPaidAmount,
      options
    );
  }

  // Record Navigation (History Viewer)
  function viewHistoryAt(idx: number) {
    if (idx < 0 || idx >= recentInvoices.length) return;
    const inv = recentInvoices[idx];
    const lines = ((inv.lines as Array<Record<string, unknown>>) || []).map((l) => {
      const matched = items.find((i) => i.id === l.itemId) || {
        id: String(l.itemId),
        itemNumber: 0,
        code: null,
        barcode: null,
        nameAr: String(l.itemName || l.itemId),
        nameEn: "",
        categoryId: null,
        categoryName: "عام",
        unitId: null,
        unitName: "قطعة",
        defaultSellPrice: Number(l.unitPrice || 0),
        minSellPrice: 0,
        defaultDiscountPct: 0,
        quantity: 0,
        reservedQuantity: 0,
        tierPrices: {},
        joeStoreProductId: null,
        isActive: true,
      };
      return {
        rowKey: `hist-${l.id}`,
        item: matched,
        quantity: Number(l.quantity),
        unitPrice: Number(l.unitPrice),
        itemDiscountType: "fixed" as const,
        itemDiscountValue: Number(l.itemDiscountAmount || 0),
      };
    });
    setHistoryIndex(idx);
    setCart(lines);
    if (lines[0]) setSelectedRowKey(lines[0].rowKey);
    if (inv.accountId) setAccountId(String(inv.accountId));
    setPaymentMode((inv.paymentMode as "cash" | "credit" | "partial") || "cash");
    setNotes(String(inv.notes || ""));
    setSavedInvoiceResult({
      id: String(inv.id),
      invoiceNumber: String(inv.invoiceNumber),
      total: Number(inv.total),
      lines,
    });
  }

  function moveSelectedRow(dir: -1 | 1) {
    if (!selectedRowKey) return;
    setCart((prev) => {
      const idx = prev.findIndex((r) => r.rowKey === selectedRowKey);
      if (idx === -1) return prev;
      const target = idx + dir;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      [copy[idx], copy[target]] = [copy[target], copy[idx]];
      return copy;
    });
  }

  async function exportCartExcel() {
    if (cart.length === 0) return;
    const writeXlsxFile = (await import("write-excel-file/browser")).default;
    const header = [
      { value: "رقم الصنف", fontWeight: "bold" as const },
      { value: "الباركود", fontWeight: "bold" as const },
      { value: "اسم الصنف", fontWeight: "bold" as const },
      { value: "الكمية", fontWeight: "bold" as const },
      { value: "السعر", fontWeight: "bold" as const },
      { value: "النهائي", fontWeight: "bold" as const },
    ];
    const rows = cart.map((l, i) => [
      { value: String(l.item.itemNumber) },
      { value: String(l.item.barcode || "") },
      { value: l.item.nameAr },
      { value: String(l.quantity) },
      { value: String(l.unitPrice) },
      { value: String(computed.lines[i]?.lineFinal ?? round2(l.quantity * l.unitPrice)) },
    ]);
    await writeXlsxFile([header, ...rows], { rightToLeft: true }, { worker: false }).toFile(`sahl-${mode}-invoice.xlsx`);
  }

  async function handleQuickCreateAccount(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/accounts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: quickAccName,
        phone: quickAccPhone,
        accountType: mode === "purchase" || mode === "purchase_return" ? "supplier" : "customer",
      }),
    });
    const d = await res.json();
    if (res.ok) {
      await refreshSessionAndData(true);
      setAccountId(d.id);
      setQuickAccModal(false);
      setQuickAccName("");
      setQuickAccPhone("");
    }
  }

  async function handleQuickCreateItem(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/items", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        nameAr: quickItemName,
        defaultSellPrice: quickItemSell,
        openingQty: 0,
        openingCost: 0,
        warehouseId,
      }),
    });
    if (res.ok) {
      await refreshSessionAndData(true);
      setQuickItemModal(false);
      setQuickItemName("");
      setQuickItemSell(0);
      setStatusMsg({ type: "ok", text: "تم إنشاء الصنف الجديد بدون كمية افتتاحية — يمكنك الآن إضافته لفاتورة الشراء." });
    }
  }

  async function searchInvoicesForReturn() {
    const res = await fetch(`/api/invoices?type=sale&q=${encodeURIComponent(invLookupQuery)}`);
    if (res.ok) {
      const d = await res.json();
      setFoundInvoices(d.invoices || []);
    }
  }

  function applyReturnFromPickedInvoice() {
    if (!pickedReturnInv) return;
    const lines = (pickedReturnInv.lines as Array<Record<string, unknown>>) || [];
    const nextCart: CartLine[] = [];
    for (const l of lines) {
      const q = returnLineQtys[String(l.id)] || 0;
      const avail = Number(l.availableToReturn ?? l.quantity ?? 0);
      if (q <= 0 || q > avail) continue;
      const it = items.find((x) => x.id === l.itemId);
      if (!it) continue;
      nextCart.push({
        rowKey: `ret-${l.id}`,
        item: it,
        quantity: q,
        unitPrice: Number(l.unitPrice),
        itemDiscountType: "fixed",
        itemDiscountValue: 0,
        sourceInvoiceItemId: String(l.id),
      });
    }
    if (nextCart.length > 0) {
      setCart(nextCart);
      setSelectedRowKey(nextCart[0].rowKey);
      setOriginalInvoiceId(String(pickedReturnInv.id));
      if (pickedReturnInv.accountId) setAccountId(String(pickedReturnInv.accountId));
      setReturnFromInvModal(false);
    }
  }

  function convertQuoteToSale(qInv: Record<string, unknown>) {
    const qLines = (qInv.lines as Array<Record<string, unknown>>) || [];
    const mapped: CartLine[] = [];
    for (const l of qLines) {
      const it = items.find((x) => x.id === l.itemId);
      if (!it) continue;
      mapped.push({
        rowKey: `q-${l.id}-${Date.now()}`,
        item: it,
        quantity: Number(l.quantity),
        unitPrice: Number(l.unitPrice),
        itemDiscountType: "fixed",
        itemDiscountValue: Number(l.itemDiscountAmount || 0),
      });
    }
    if (typeof window !== "undefined") {
      sessionStorage.setItem("sahl_quote_to_sale", JSON.stringify({
        accountId: qInv.accountId || "",
        notes: `تحويل من عرض سعر #${qInv.invoiceNumber}`,
        lines: mapped.map((m) => ({ itemId: m.item.id, quantity: m.quantity, unitPrice: m.unitPrice })),
      }));
      window.location.href = "/pos";
    }
  }

  useEffect(() => {
    if (mode === "sale" && typeof window !== "undefined" && items.length > 0) {
      const raw = sessionStorage.getItem("sahl_quote_to_sale");
      if (raw) {
        sessionStorage.removeItem("sahl_quote_to_sale");
        try {
          const parsed = JSON.parse(raw);
          if (parsed.accountId) setAccountId(parsed.accountId);
          if (parsed.notes) setNotes(parsed.notes);
          const restored: CartLine[] = [];
          for (const l of parsed.lines || []) {
            const it = items.find((x) => x.id === l.itemId);
            if (it) {
              restored.push({
                rowKey: `conv-${it.id}-${Math.random()}`,
                item: it,
                quantity: Number(l.quantity),
                unitPrice: Number(l.unitPrice),
                itemDiscountType: "fixed",
                itemDiscountValue: 0,
              });
            }
          }
          if (restored.length) {
            setCart(restored);
            setSelectedRowKey(restored[0].rowKey);
          }
        } catch {
          // ignore
        }
      }
    }
  }, [mode, items]);

  // Keyboard shortcuts matching Sahl POS (F4 Print, F5 Qty, F6 Price, F7 More, F8 Delete, F9 Save, F10 New, F11 Settle, F12 Save+Print+New, Ctrl+S Save)
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "F4") {
        e.preventDefault();
        if (savedInvoiceResult || cart.length > 0) {
          setPrintMode("receipt");
          const targetLines = savedInvoiceResult?.lines || cart;
          const targetNo = savedInvoiceResult?.invoiceNumber || "مسودة";
          const targetTot = savedInvoiceResult?.total ?? computed.total;
          printInvoiceWithSahlEngine(targetNo, targetLines, targetTot);
        }
      } else if (e.key === "F5") {
        e.preventDefault();
        const input = document.getElementById(`qty-${selectedRowKey}`) as HTMLInputElement | null;
        input?.focus();
        input?.select();
      } else if (e.key === "F6") {
        e.preventDefault();
        const input = document.getElementById(`price-${selectedRowKey}`) as HTMLInputElement | null;
        input?.focus();
        input?.select();
      } else if (e.key === "F7" && selectedRowKey && isFlag("pos_item_discount")) {
        e.preventDefault();
        const row = cart.find((c) => c.rowKey === selectedRowKey);
        if (row) setLineMoreModal(row);
      } else if (e.key === "F8" && selectedRowKey) {
        e.preventDefault();
        setCart((prev) => prev.filter((l) => l.rowKey !== selectedRowKey));
      } else if (e.key === "F9" || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s")) {
        e.preventDefault();
        handleSaveClick({ printAfter: false, resetAfter: false });
      } else if (e.key === "F10") {
        e.preventDefault();
        resetForm();
      } else if (e.key === "F11") {
        e.preventDefault();
        setCashTendered(computed.total);
        setPartialPaidAmount(paymentMode === "credit" ? 0 : computed.total);
        setPartialPayModalOpen(true);
      } else if (e.key === "F12") {
        e.preventDefault();
        handleSaveClick({ printAfter: true, resetAfter: true });
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedRowKey, cart, paymentMode, computed.total, savedInvoiceResult]);

  const showCosts = canAction("items.view_cost");
  const canSeeProfit = showCosts && canAction("pos.view_profit") && isFlag("pos_live_profit");
  const canChangePrice = mode === "purchase" || canAction("pos.change_price");
  const restrictedCols = hiddenCols("pos");
  const visibleCols = viewConfig.visibleColumns.filter((c) => !restrictedCols.has(c));

  const viewedHistoryInv = historyIndex >= 0 ? recentInvoices[historyIndex] : null;
  const activeInvoiceNumberDisplay = viewedHistoryInv
    ? String(viewedHistoryInv.invoiceNumber)
    : savedInvoiceResult?.invoiceNumber
      ? String(savedInvoiceResult.invoiceNumber)
      : recentInvoices[0]
        ? String(Number(recentInvoices[0].invoiceNumber || 0) + 1)
        : "جديد";

  return (
    <div className="space-y-1.5 text-xs">
      {/* Main Sahl Split Frame: Right Dock + Center Invoice Workspace */}
      <div className="no-print flex flex-col lg:flex-row gap-2 items-stretch">
        {/* RIGHT DOCK: Brand Block + Record Navigator + F12 Yellow CTA + F11 Settle Tile */}
        <aside className="lg:w-[164px] shrink-0 flex lg:flex-col gap-1.5">
          {/* Sahl Emerald Brand Card */}
          <div className="bg-[#1AB353] border border-[#149643] text-white rounded-[2px] p-2.5 h-[106px] flex lg:flex-col items-center justify-center gap-1 shadow-xs">
            <svg viewBox="0 0 64 64" className="w-12 h-12 text-white" fill="none" stroke="currentColor" strokeWidth="2.8">
              <path d="M8 10h10l6 30h28" strokeLinecap="round" strokeLinejoin="round" />
              <circle cx="27" cy="48" r="3.8" fill="currentColor" />
              <rect x="30" y="10" width="11" height="11" rx="1.2" />
              <rect x="43" y="10" width="11" height="11" rx="1.2" />
              <rect x="30" y="23" width="11" height="11" rx="1.2" />
              <rect x="43" y="23" width="11" height="11" rx="1.2" />
            </svg>
            <span className="font-black text-base tracking-wide leading-none">سهل</span>
          </div>

          {/* Mode Pill */}
          <div className={`${modeLabels[mode].bg} border ${modeLabels[mode].border} text-white rounded-[2px] py-2 px-2 text-center font-black text-base`}>
            {modeLabels[mode].badge}
          </div>

          {/* History Navigator (Search + First / Prev / Next / Last) */}
          <div className="bg-white border border-[#D4D8DF] rounded-[2px] p-1 flex items-center justify-between gap-0.5 text-slate-800">
            <button
              type="button"
              onClick={() => setHistoryModalOpen(true)}
              title="بحث في الفواتير السابقة"
              className="p-1 hover:bg-slate-100 rounded-[2px]"
            >
              <Search className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={recentInvoices.length === 0}
              onClick={() => viewHistoryAt(0)}
              title="أحدث فاتورة"
              className="p-1 hover:bg-slate-100 rounded-[2px] disabled:opacity-30"
            >
              <ChevronsRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={recentInvoices.length === 0}
              onClick={() => viewHistoryAt(historyIndex === -1 ? 0 : Math.max(0, historyIndex - 1))}
              title="الفاتورة الأحدث"
              className="p-1 hover:bg-slate-100 rounded-[2px] disabled:opacity-30"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={recentInvoices.length === 0}
              onClick={() =>
                viewHistoryAt(
                  historyIndex === -1 ? 0 : Math.min(recentInvoices.length - 1, historyIndex + 1)
                )
              }
              title="الفاتورة الأقدم"
              className="p-1 hover:bg-slate-100 rounded-[2px] disabled:opacity-30"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={recentInvoices.length === 0}
              onClick={() => viewHistoryAt(recentInvoices.length - 1)}
              title="أول فاتورة"
              className="p-1 hover:bg-slate-100 rounded-[2px] disabled:opacity-30"
            >
              <ChevronsLeft className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Giant Signature Yellow CTA: Save | Print | New (F12) */}
          <button
            type="button"
            disabled={saving}
            onClick={() => handleSaveClick({ printAfter: true, resetAfter: true })}
            className="bg-[#F5D23B] hover:bg-[#E7BE1E] border border-[#D8B41D] rounded-[2px] flex-1 lg:flex-none lg:h-[136px] px-2 py-3 flex flex-col items-center justify-center gap-1.5 shadow-xs transition"
          >
            <span className="w-11 h-11 rounded-full bg-[#00A8E8] text-white flex items-center justify-center shadow-xs">
              <Check className="w-7 h-7 stroke-[3.2]" />
            </span>
            <span className="font-black text-xs text-slate-950 text-center leading-tight">
              حفظ | طباعة | جديد
            </span>
            <span className="text-[11px] font-black text-slate-800">F12</span>
          </button>

          {/* Payment / Settle Tile (F11) — hidden on Quote just like real Sahl 25_pos_quote.png */}
          {mode !== "quote" && (
            <button
              type="button"
              onClick={() => {
                setCashTendered(computed.total);
                setPartialPaidAmount(paymentMode === "credit" ? 0 : computed.total);
                setPartialPayModalOpen(true);
              }}
              className="sahl-tile lg:h-[136px] px-2 py-2.5 flex flex-col items-center justify-center gap-1.5"
            >
              <Wallet className="w-8 h-8 text-slate-800" />
              <span className="font-extrabold text-xs">سداد F11</span>
            </button>
          )}
        </aside>

        {/* MAIN CENTER & LEFT WORKSPACE */}
        <div className="flex-1 min-w-0 flex flex-col gap-1.5">
          {/* TOP HEADER STRIP (Barcode Entry + Qty + Price + Add + Invoice # / Green Total) */}
          <div className="sahl-panel p-2 bg-[#F5F6F8] space-y-1.5">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-2 items-stretch">
              {/* Steps 1 -> 2 -> 3 -> 4 */}
              <div className="lg:col-span-9 min-w-0">
                <div className="grid grid-cols-12 gap-1.5 items-stretch">
                  {/* Step 1 Search Box (Terracotta Sahl style!) */}
                  <div className="col-span-12 md:col-span-6 flex flex-col gap-1 relative min-w-0">
                    <div className="flex items-center justify-between gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          const target =
                            selectedItem ||
                            cart.find((c) => c.rowKey === selectedRowKey)?.item ||
                            searchResults[0];
                          if (target) setInquiryItem(target);
                          else setInquiryListOpen(true);
                        }}
                        className="sahl-btn-yellow px-2.5 py-0.5 text-[11px] flex items-center gap-1"
                      >
                        <HelpCircle className="w-3.5 h-3.5 text-slate-900" />
                        <span>استعلام</span>
                      </button>
                      <div className="flex items-center gap-1">
                        {mode === "sale_return" && (
                          <button
                            type="button"
                            onClick={() => {
                              setReturnFromInvModal(true);
                              void searchInvoicesForReturn();
                            }}
                            className="px-2 py-0.5 rounded-[2px] bg-rose-600 text-white font-bold text-[10px] flex items-center gap-1"
                          >
                            <RotateCcw className="w-3 h-3" /> من فاتورة
                          </button>
                        )}
                        {mode === "purchase" && (
                          <button
                            type="button"
                            onClick={() => setQuickItemModal(true)}
                            className="px-2 py-0.5 rounded-[2px] bg-[#19B250] text-white font-bold text-[10px] flex items-center gap-1"
                          >
                            <Plus className="w-3 h-3" /> صنف سريع
                          </button>
                        )}
                        {mode === "quote" && (
                          <label className="flex items-center gap-1 px-2 py-0.5 bg-indigo-100 text-indigo-900 rounded-[2px] font-bold text-[10px] cursor-pointer">
                            <input type="checkbox" checked={isReserved} onChange={(e) => setIsReserved(e.target.checked)} />
                            <span>حجز بضاعة</span>
                          </label>
                        )}
                        <span className="bg-[#F3C832] text-slate-950 font-black px-2 py-0.5 rounded-[2px] text-[11px]">
                          1 ابحث عن الصنف
                        </span>
                      </div>
                    </div>

                    <div className="relative">
                      <input
                        ref={searchRef}
                        type="text"
                        autoFocus
                        value={searchQuery}
                        onChange={(e) => {
                          setSearchQuery(e.target.value);
                          setSelectedItem(null);
                        }}
                        onKeyDown={handleSearchKeyDown}
                        placeholder="امسح الباركود أو اكتب اسم الصنف ثم Enter..."
                        className="w-full h-10 px-3 bg-[#C84B2C] text-white placeholder:text-white/80 font-extrabold text-sm rounded-[2px] border-2 border-[#A3381D] focus:ring-2 focus:ring-[#F3C832] outline-none"
                      />
                    </div>

                    {/* Instant 0ms Search Dropdown */}
                    {searchResults.length > 0 && !selectedItem && (
                      <div className="absolute z-40 left-0 right-0 top-full mt-0.5 bg-white rounded-[3px] shadow-2xl border border-[#BFC6D0] max-h-72 overflow-y-auto divide-y divide-slate-100">
                        {searchResults.map((it) => (
                          <button
                            key={it.id}
                            type="button"
                            onClick={() => void pickItemFromSearch(it)}
                            className="w-full px-3 py-2 text-right hover:bg-[#E8FAEE] flex items-center justify-between gap-2 text-xs"
                          >
                            <div className="min-w-0">
                              <div className="font-extrabold text-slate-900 truncate">{it.nameAr}</div>
                              <div className="text-[11px] text-slate-500">
                                #{it.itemNumber} | باركود: {it.barcode || "—"} | المتاح:{" "}
                                <span className={it.quantity <= 0 ? "text-red-600 font-bold" : "text-[#169F47] font-bold"}>
                                  {fmtQty(it.quantity)}
                                </span>
                                {it.reservedQuantity > 0 && (
                                  <span className="text-amber-700 font-bold mr-2">(محجوز: {fmtQty(it.reservedQuantity)})</span>
                                )}
                              </div>
                            </div>
                            <div className="text-left shrink-0">
                              <div className="font-black text-[#169F47]">{fmtCurrency(resolveItemDefaultPrice(it))}</div>
                              {showCosts && (
                                <div className="text-[10px] text-slate-400">ت: {fmtCurrency(it.weightedAvgCost)}</div>
                              )}
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Step 2 Quantity (Green Sahl Box) */}
                  <div className="col-span-4 md:col-span-2 flex flex-col gap-1">
                    <div className="bg-[#F3C832] text-slate-950 font-black px-2 py-0.5 rounded-[2px] text-[11px] text-center">
                      2 الكمية
                    </div>
                    <input
                      ref={qtyRef}
                      type="number"
                      min="0.001"
                      step="any"
                      value={entryQty}
                      onChange={(e) => setEntryQty(Number(e.target.value))}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          priceRef.current?.focus();
                          priceRef.current?.select();
                        }
                      }}
                      className="w-full h-10 bg-[#19B250] text-white border border-[#138C3E] rounded-[2px] text-lg font-black text-center outline-none focus:ring-2 focus:ring-[#F3C832]"
                    />
                  </div>

                  {/* Step 3 Sell/Purchase Price (Green Sahl Box) */}
                  <div className="col-span-5 md:col-span-3 flex flex-col gap-1">
                    <div className="bg-[#F3C832] text-slate-950 font-black px-2 py-0.5 rounded-[2px] text-[11px] text-center">
                      3 {mode === "purchase" || mode === "purchase_return" ? "سعر الشراء" : "سعر البيع"}
                    </div>
                    <input
                      ref={priceRef}
                      type="number"
                      min="0"
                      step="any"
                      readOnly={!canChangePrice}
                      value={entryPrice}
                      onChange={(e) => setEntryPrice(Number(e.target.value))}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && selectedItem) {
                          e.preventDefault();
                          void addItemToCart(selectedItem, entryQty, entryPrice);
                        }
                      }}
                      className={`w-full h-10 border border-[#138C3E] rounded-[2px] text-lg font-black text-center outline-none ${
                        canChangePrice
                          ? "bg-[#19B250] text-white focus:ring-2 focus:ring-[#F3C832]"
                          : "bg-[#19B250]/75 text-white/90"
                      }`}
                    />
                  </div>

                  {/* Step 4 Add (Yellow Button with Green Checkmark) */}
                  <div className="col-span-3 md:col-span-1 flex flex-col gap-1">
                    <div className="bg-[#F3C832] text-slate-950 font-black px-1 py-0.5 rounded-[2px] text-[11px] text-center">
                      4 أضف
                    </div>
                    <button
                      type="button"
                      disabled={!selectedItem}
                      onClick={() => selectedItem && void addItemToCart(selectedItem, entryQty, entryPrice)}
                      className="sahl-btn-yellow h-10 flex items-center justify-center"
                      title="إضافة الصنف للفاتورة"
                    >
                      <Check className="w-6 h-6 text-[#19B250] stroke-[3]" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Left Invoice # + Giant Green Total Box (matching 02_pos_sale.png!) */}
              <div className="lg:col-span-3 min-w-0 flex flex-col gap-1">
                <div className="flex items-stretch gap-1">
                  <div className="flex-1 bg-[#1AB353] text-white px-2.5 py-1 rounded-[2px] flex items-center justify-between font-black">
                    <span>ف رقم</span>
                    <span className="font-mono text-sm">{activeInvoiceNumberDisplay}</span>
                  </div>
                  <div className="bg-white border border-[#CBD2DC] px-2 py-1 rounded-[2px] text-[10px] font-bold text-slate-700 flex items-center">
                    {viewedHistoryInv
                      ? fmtDateTime(String(viewedHistoryInv.invoiceDate))
                      : new Date().toLocaleDateString("en-GB")}
                  </div>
                </div>
                <div className="flex-1 min-h-[54px] bg-[#1AB353] text-slate-950 rounded-[2px] px-3 py-1 flex items-center justify-center font-black text-3xl tracking-tight shadow-inner">
                  {fmtCurrency(computed.total)}
                </div>
              </div>
            </div>

            {/* Row 2 (02_pos_sale.png exact layout: Right stacked الحساب & ملاحظات + Left Tall 58px Payment Method Cards) */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-2 pt-1 border-t border-[#E2E6EC] items-stretch">
              {/* Right half: stacked الحساب + ملاحظات + warehouse */}
              <div className="lg:col-span-6 space-y-1 flex flex-col justify-center">
                <div className="flex items-center gap-1.5">
                  <span className="font-extrabold text-slate-700 w-14 shrink-0 text-[11px]">الحساب</span>
                  <select
                    value={accountId}
                    onChange={(e) => handleSelectAccount(e.target.value)}
                    className="sahl-input flex-1 min-w-0 px-2 py-1 font-bold text-xs"
                  >
                    <option value="">-- بدون حساب (نقدي) --</option>
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} ({a.accountType === "supplier" ? "مورد" : "عميل"})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => setQuickAccModal(true)}
                    title="إضافة حساب عميل/مورد سريع"
                    className="sahl-tile px-2 py-1 text-[#169F47] shrink-0"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                  </button>
                  {isFlag("multi_warehouse") && (
                    <select
                      value={warehouseId}
                      onChange={(e) => setWarehouseId(e.target.value)}
                      className="sahl-input max-w-[125px] shrink-0 px-2 py-1 text-[11px] font-bold"
                      title="المخزن"
                    >
                      {warehouses.map((w) => (
                        <option key={w.id} value={w.id}>{w.name}</option>
                      ))}
                    </select>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  <span className="font-extrabold text-slate-700 w-14 shrink-0 text-[11px]">ملاحظات</span>
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="ملاحظة الفاتورة..."
                    className="sahl-input flex-1 min-w-0 px-2 py-1 text-xs"
                  />
                  {showRefField && (
                    <input
                      type="text"
                      value={referenceNo}
                      onChange={(e) => setReferenceNo(e.target.value)}
                      placeholder="المرجع"
                      className="sahl-input w-24 shrink-0 px-2 py-1 text-xs font-mono"
                    />
                  )}
                </div>
              </div>

              {/* Left half: Tall 56px Sahl Vertical Payment Tabs (درج النقدية | بطاقة إئتمان | الخزينة | آجل) */}
              {mode !== "quote" && (
                <div className="lg:col-span-6 flex items-stretch gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      setPaymentMode("cash");
                      if (treasuries[0]) setTreasuryId(treasuries[0].id);
                    }}
                    className={`flex-1 min-h-[54px] px-2 py-1 rounded-[2px] border font-extrabold text-xs transition flex items-center justify-center text-center ${
                      paymentMode === "cash" && treasuryId === (treasuries[0]?.id || "tr-cash")
                        ? "bg-[#00A8E8] border-[#0284C7] text-white shadow-xs"
                        : "bg-[#EAECEF] border-[#CFD4DC] text-slate-800 hover:bg-slate-200"
                    }`}
                  >
                    {treasuries[0]?.name || "درج النقدية"}
                  </button>

                  {treasuries.slice(1, 3).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        setPaymentMode("cash");
                        setTreasuryId(t.id);
                      }}
                      className={`flex-1 min-h-[54px] px-2 py-1 rounded-[2px] border font-extrabold text-xs transition flex items-center justify-center text-center ${
                        paymentMode === "cash" && treasuryId === t.id
                          ? "bg-[#00A8E8] border-[#0284C7] text-white shadow-xs"
                          : "bg-[#EAECEF] border-[#CFD4DC] text-slate-800 hover:bg-slate-200"
                      }`}
                      title={t.name}
                    >
                      {t.name}
                    </button>
                  ))}

                  <button
                    type="button"
                    disabled={mode === "sale" && !canAction("pos.allow_credit")}
                    onClick={() => setPaymentMode("credit")}
                    className={`flex-1 min-h-[54px] px-2 py-1 rounded-[2px] border font-extrabold text-xs transition flex items-center justify-center text-center disabled:opacity-40 ${
                      paymentMode === "credit"
                        ? "bg-amber-600 border-amber-700 text-white shadow-xs"
                        : "bg-[#EAECEF] border-[#CFD4DC] text-slate-800 hover:bg-slate-200"
                    }`}
                  >
                    آجل
                  </button>

                  <button
                    type="button"
                    onClick={() => setTreasuryPinned((v) => !v)}
                    title="تثبيت الخزينة المختارة"
                    className={`px-2 rounded-[2px] border flex items-center justify-center ${
                      treasuryPinned ? "bg-[#00A8E8]/15 border-[#00A8E8] text-[#0284C7]" : "bg-white border-[#CBD2DC] text-slate-400"
                    }`}
                  >
                    <Pin className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>

            {selectedAccount && (
              <div className="flex flex-wrap items-center gap-3 bg-white border border-[#D4D8DF] px-2.5 py-1 rounded-[2px] text-[11px] font-bold">
                <span className="text-slate-600">الرصيد قبل: <strong>{fmtCurrency(balanceBefore)}</strong></span>
                <span className="text-[#169F47]">الرصيد بعد: <strong>{fmtCurrency(balanceAfter)}</strong></span>
                {selectedAccount.notes && (
                  <span className="text-amber-800 bg-amber-50 px-2 py-0.5 rounded-[2px]">ملاحظة العميل: {selectedAccount.notes}</span>
                )}
              </div>
            )}

            {selectedItem && selectedItem.reservedQuantity > 0 && (
              <div className="bg-amber-100 border border-amber-400 text-amber-950 px-3 py-1 rounded-[2px] text-xs font-bold flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-amber-700" />
                  انتبه: يوجد كمية محجوزة ({fmtQty(selectedItem.reservedQuantity)}) في عروض الأسعار — المتاح الحر للبيع:{" "}
                  {fmtQty(Math.max(0, selectedItem.quantity - selectedItem.reservedQuantity))}
                </span>
                <Link href="/quotes" className="underline font-black">عرض الحجوزات</Link>
              </div>
            )}

            {statusMsg && (
              <div
                className={`px-3 py-1.5 rounded-[2px] border font-bold text-xs flex items-center justify-between ${
                  statusMsg.type === "ok"
                    ? "bg-[#E8FAEE] border-[#8AD7A4] text-[#0E6D31]"
                    : "bg-red-50 border-red-300 text-red-800"
                }`}
              >
                <span>{statusMsg.text}</span>
                <button type="button" onClick={() => setStatusMsg(null)}><X className="w-3.5 h-3.5" /></button>
              </div>
            )}
          </div>

          {/* CENTER CART GRID + LEFT LINE SHORTCUT RAIL (F5..F8 + Up/Down) */}
          <div className="flex gap-1.5 items-stretch">
            {/* Cart Data Table */}
            <div className="flex-1 sahl-panel overflow-x-auto min-h-[225px] flex flex-col justify-between bg-white">
              {viewConfig.viewMode === "cards" ? (
                <div className="p-2.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {cart.length === 0 ? (
                    <div className="col-span-full py-20 text-center text-slate-400 font-bold text-base">
                      ابدأ بالبحث عن صنف بالإسم أو بالكود
                    </div>
                  ) : (
                    cart.map((line, idx) => {
                      const compLine = computed.lines[idx];
                      const isSelected = selectedRowKey === line.rowKey;
                      return (
                        <div
                          key={line.rowKey}
                          onClick={() => setSelectedRowKey(line.rowKey)}
                          className={`p-2.5 border rounded-[3px] cursor-pointer space-y-1.5 ${
                            isSelected ? "bg-[#E8FAEE] border-[#19B250]" : "bg-[#F9FAFB] border-[#D4D8DF]"
                          }`}
                        >
                          <div className="flex justify-between font-extrabold text-slate-900">
                            <span>{line.item.nameAr}</span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setCart((prev) => prev.filter((r) => r.rowKey !== line.rowKey));
                              }}
                              className="text-red-600"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          <div className="flex gap-2 items-center">
                            <input
                              type="number"
                              min="0.001"
                              step="any"
                              value={line.quantity}
                              onChange={(e) => {
                                const val = Math.max(0.001, Number(e.target.value));
                                setCart((prev) => prev.map((r) => (r.rowKey === line.rowKey ? { ...r, quantity: val } : r)));
                              }}
                              className="sahl-input w-20 px-2 py-1 text-center font-bold"
                            />
                            <span className="text-slate-400">×</span>
                            <span className="font-bold">{fmtCurrency(line.unitPrice)}</span>
                            <span className="mr-auto font-black text-[#169F47]">{fmtCurrency(compLine?.lineFinal ?? 0)}</span>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              ) : (
                <table className="sahl-grid">
                  <thead>
                    <tr>
                      <th className="w-16 text-center">رقم الصنف</th>
                      {visibleCols.includes("barcode") && <th>الباركود</th>}
                      {visibleCols.includes("nameAr") && <th>اسم الصنف</th>}
                      {visibleCols.includes("unitName") && <th>الوحدة</th>}
                      {visibleCols.includes("availableQty") && <th>المتاح</th>}
                      {visibleCols.includes("quantity") && <th className="w-24 text-center">الكمية</th>}
                      {visibleCols.includes("unitPrice") && <th className="w-28 text-center">السعر</th>}
                      {visibleCols.includes("lineSubtotal") && <th>الإجمالي</th>}
                      {visibleCols.includes("itemDiscount") && <th>الخصم</th>}
                      {visibleCols.includes("lineFinal") && <th>النهائي</th>}
                      {showCosts && visibleCols.includes("unitCost") && <th>التكلفة</th>}
                      {showCosts && visibleCols.includes("lineProfit") && <th>الربح</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {cart.length === 0 ? (
                      <tr>
                        <td colSpan={14} className="h-56 text-center text-slate-400 font-bold text-base bg-white hover:bg-white">
                          ابدأ بالبحث عن صنف بالإسم أو بالكود
                        </td>
                      </tr>
                    ) : (
                      cart.map((line, idx) => {
                        const compLine = computed.lines[idx];
                        const isSelected = selectedRowKey === line.rowKey;
                        const priceReadonly = !canChangePrice || isColReadonly("pos", "unitPrice");
                        return (
                          <tr
                            key={line.rowKey}
                            onClick={() => setSelectedRowKey(line.rowKey)}
                            className={`cursor-pointer ${isSelected ? "sahl-row-selected" : ""} ${
                              viewConfig.viewMode === "comfortable_table" ? "h-11" : "h-8"
                            }`}
                          >
                            <td className="text-center font-mono font-bold">#{line.item.itemNumber || idx + 1}</td>
                            {visibleCols.includes("barcode") && (
                              <td className="font-mono text-[11px]">{line.item.barcode || "—"}</td>
                            )}
                            {visibleCols.includes("nameAr") && (
                              <td className="font-extrabold">
                                <span>{line.item.nameAr}</span>
                              </td>
                            )}
                            {visibleCols.includes("unitName") && <td>{line.item.unitName}</td>}
                            {visibleCols.includes("availableQty") && (
                              <td className="font-bold">{fmtQty(line.item.quantity)}</td>
                            )}
                            {visibleCols.includes("quantity") && (
                              <td className="p-1 text-center" onClick={(e) => e.stopPropagation()}>
                                <input
                                  id={`qty-${line.rowKey}`}
                                  type="number"
                                  min="0.001"
                                  step="any"
                                  value={line.quantity}
                                  onFocus={() => setSelectedRowKey(line.rowKey)}
                                  onChange={(e) => {
                                    const val = Math.max(0.001, Number(e.target.value));
                                    setCart((prev) => prev.map((r) => (r.rowKey === line.rowKey ? { ...r, quantity: val } : r)));
                                  }}
                                  className="sahl-input w-20 px-1.5 py-0.5 text-center font-extrabold text-slate-900"
                                />
                              </td>
                            )}
                            {visibleCols.includes("unitPrice") && (
                              <td className="p-1 text-center" onClick={(e) => e.stopPropagation()}>
                                <input
                                  id={`price-${line.rowKey}`}
                                  type="number"
                                  min="0"
                                  step="any"
                                  readOnly={priceReadonly}
                                  value={line.unitPrice}
                                  onFocus={() => setSelectedRowKey(line.rowKey)}
                                  onChange={(e) => {
                                    const val = Math.max(0, Number(e.target.value));
                                    setCart((prev) => prev.map((r) => (r.rowKey === line.rowKey ? { ...r, unitPrice: val } : r)));
                                  }}
                                  className={`sahl-input w-24 px-1.5 py-0.5 text-center font-extrabold ${
                                    priceReadonly ? "bg-slate-100 text-slate-500" : "bg-white text-slate-900"
                                  }`}
                                />
                              </td>
                            )}
                            {visibleCols.includes("lineSubtotal") && (
                              <td className="font-bold">{fmtCurrency(compLine?.lineSubtotal ?? 0)}</td>
                            )}
                            {visibleCols.includes("itemDiscount") && (
                              <td className="font-bold text-rose-700">{fmtCurrency(compLine?.itemDiscountAmount ?? 0)}</td>
                            )}
                            {visibleCols.includes("lineFinal") && (
                              <td className="font-black">{fmtCurrency(compLine?.lineFinal ?? 0)}</td>
                            )}
                            {showCosts && visibleCols.includes("unitCost") && (
                              <td>{fmtCurrency(line.item.weightedAvgCost)}</td>
                            )}
                            {showCosts && visibleCols.includes("lineProfit") && (
                              <td className="font-bold">{fmtCurrency(compLine?.lineProfit ?? 0)}</td>
                            )}
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                  {cart.length > 0 && (
                    <tfoot>
                      <tr>
                        <td colSpan={4} className="font-black">إجمالي السطور: {cart.length}</td>
                        {visibleCols.includes("availableQty") && <td />}
                        {visibleCols.includes("quantity") && (
                          <td className="text-center font-black">
                            {fmtQty(cart.reduce((s, c) => s + c.quantity, 0))}
                          </td>
                        )}
                        <td colSpan={5} className="text-left font-black px-3">
                          صافي قبل الخصم العام: {fmtCurrency(computed.subtotal)}
                        </td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              )}
            </div>

            {/* LEFT VERTICAL SHORTCUT RAIL (F5 Qty, F6 Price, F7 More, F8 Delete, Up, Down) */}
            <div className="w-16 shrink-0 flex flex-col gap-1">
              <button
                type="button"
                disabled={!selectedRowKey}
                onClick={() => {
                  const input = document.getElementById(`qty-${selectedRowKey}`) as HTMLInputElement | null;
                  input?.focus();
                  input?.select();
                }}
                className="sahl-tile py-2 px-1 flex flex-col items-center gap-0.5 text-[10px]"
              >
                <ShoppingCart className="w-4 h-4 text-slate-800" />
                <span>الكمية F5</span>
              </button>

              <button
                type="button"
                disabled={!selectedRowKey || !canChangePrice}
                onClick={() => {
                  const input = document.getElementById(`price-${selectedRowKey}`) as HTMLInputElement | null;
                  input?.focus();
                  input?.select();
                }}
                className="sahl-tile py-2 px-1 flex flex-col items-center gap-0.5 text-[10px]"
              >
                <Tag className="w-4 h-4 text-slate-800" />
                <span>السعر F6</span>
              </button>

              <button
                type="button"
                disabled={!selectedRowKey || !isFlag("pos_item_discount")}
                onClick={() => {
                  const row = cart.find((c) => c.rowKey === selectedRowKey);
                  if (row) setLineMoreModal(row);
                }}
                className="sahl-tile py-2 px-1 flex flex-col items-center gap-0.5 text-[10px]"
              >
                <Percent className="w-4 h-4 text-slate-800" />
                <span>المزيد F7</span>
              </button>

              <button
                type="button"
                disabled={!selectedRowKey}
                onClick={() => {
                  if (!selectedRowKey) return;
                  setCart((prev) => prev.filter((r) => r.rowKey !== selectedRowKey));
                }}
                className="sahl-tile py-2 px-1 flex flex-col items-center gap-0.5 text-[10px]"
              >
                <span className="text-red-600 font-black text-base leading-none">−</span>
                <span>حذف F8</span>
              </button>

              <div className="flex gap-1 mt-auto">
                <button
                  type="button"
                  disabled={!selectedRowKey}
                  onClick={() => moveSelectedRow(-1)}
                  title="تحريك الصنف لأعلى"
                  className="sahl-tile flex-1 py-1.5 flex items-center justify-center"
                >
                  <ChevronUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={!selectedRowKey}
                  onClick={() => moveSelectedRow(1)}
                  title="تحريك الصنف لأسفل"
                  className="sahl-tile flex-1 py-1.5 flex items-center justify-center"
                >
                  <ChevronDown className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* QUICK CATEGORY BAR + QUICK ITEM PICKER */}
          <div className="sahl-panel bg-white p-1.5 space-y-1.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1 overflow-x-auto">
                <button
                  type="button"
                  onClick={() => setActiveCatFilter((cur) => (cur === "__all__" ? null : "__all__"))}
                  className={`px-4 py-1 rounded-[2px] text-xs font-extrabold transition ${
                    activeCatFilter === "__all__"
                      ? "bg-[#26A9E0] text-white"
                      : "bg-[#26A9E0]/90 hover:bg-[#26A9E0] text-white"
                  }`}
                >
                  الكل
                </button>
                {categories.slice(0, 8).map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setActiveCatFilter((cur) => (cur === c.id ? null : c.id))}
                    className={`px-2.5 py-1 rounded-[2px] text-[11px] font-bold border transition whitespace-nowrap ${
                      activeCatFilter === c.id
                        ? "bg-[#19B250] border-[#138C3E] text-white"
                        : "bg-[#F4F5F7] border-[#D4D8DF] text-slate-700 hover:bg-slate-200"
                    }`}
                  >
                    {formatCategoryLabel(c.nameAr)}
                  </button>
                ))}
              </div>

              <label className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoPrint}
                  onChange={(e) => setAutoPrint(e.target.checked)}
                />
                <span>طباعة تلقائية عند الحفظ</span>
                <Printer className="w-3.5 h-3.5 text-slate-700" />
              </label>
            </div>

            {activeCatFilter && categoryQuickItems.length > 0 && (
              <div className="flex flex-wrap gap-1 pt-1 border-t border-slate-200 max-h-24 overflow-y-auto">
                {categoryQuickItems.map((it) => (
                  <button
                    key={it.id}
                    type="button"
                    onClick={() => void addItemToCart(it, 1)}
                    className="px-2 py-1 rounded-[2px] bg-[#F5F6F8] hover:bg-[#E8FAEE] border border-[#D4D8DF] hover:border-[#19B250] text-[11px] font-bold flex items-center gap-1.5"
                  >
                    <span className="truncate max-w-[140px]">{it.nameAr}</span>
                    <span className="text-[#169F47] font-black">{fmtCurrency(resolveItemDefaultPrice(it))}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* SIGNATURE FULL-WIDTH EMERALD GREEN SUMMARY & TREASURY BAR (Screenshot 6) */}
          <div className="bg-[#19B250] text-white rounded-[2px] border border-[#138E3F] p-2 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              {/* Treasury */}
              {mode !== "quote" && (
                <div className="flex items-center gap-1 bg-white/10 p-1 rounded-[2px]">
                  <span className="font-extrabold px-1">الخزينة</span>
                  <select
                    value={treasuryId}
                    onChange={(e) => setTreasuryId(e.target.value)}
                    disabled={paymentMode === "credit"}
                    className="bg-white text-slate-900 px-2 py-1 rounded-[2px] font-bold text-xs disabled:opacity-60"
                  >
                    {treasuries.map((t) => (
                      <option key={t.id} value={t.id}>{t.name}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => setTreasuryPinned((v) => !v)}
                    className={`p-1 rounded-[2px] ${treasuryPinned ? "bg-white text-[#169F47]" : "bg-black/20 text-white"}`}
                    title="تثبيت الخزينة"
                  >
                    <Pin className="w-3 h-3" />
                  </button>
                </div>
              )}

              {/* Price Tier */}
              {(mode === "sale" || mode === "quote") && isFlag("multi_price_tiers") && (
                <div className="flex items-center gap-1 bg-white/10 p-1 rounded-[2px]">
                  <span className="font-extrabold px-1">سعر البيع</span>
                  <select
                    value={priceTierId}
                    onChange={(e) => handleChangePriceTier(e.target.value)}
                    className="bg-white text-slate-900 px-2 py-1 rounded-[2px] font-bold text-xs"
                  >
                    {priceTiers.map((t) => (
                      <option key={t.id} value={t.id}>{t.nameAr}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => setTierPinned((v) => !v)}
                    className={`p-1 rounded-[2px] ${tierPinned ? "bg-white text-[#169F47]" : "bg-black/20 text-white"}`}
                    title="تثبيت مستوى السعر"
                  >
                    <Pin className="w-3 h-3" />
                  </button>
                </div>
              )}

              {/* Extra Charge */}
              {isFlag("pos_invoice_extra") && (
                <div className="flex items-center gap-1 bg-white/10 p-1 rounded-[2px]">
                  <span className="font-extrabold px-1">إضافة</span>
                  <input
                    type="text"
                    value={extraChargeName}
                    onChange={(e) => setExtraChargeName(e.target.value)}
                    placeholder="نوع الإضافة"
                    className="bg-white text-slate-900 px-1.5 py-1 rounded-[2px] w-20 text-[11px]"
                  />
                  <select
                    value={extraChargeType}
                    onChange={(e) => setExtraChargeType(e.target.value as "fixed" | "percent")}
                    className="bg-white text-slate-900 px-1 py-1 rounded-[2px] font-bold text-[11px]"
                  >
                    <option value="fixed">ج</option>
                    <option value="percent">%</option>
                  </select>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={extraChargeValue}
                    onChange={(e) => setExtraChargeValue(Math.max(0, Number(e.target.value)))}
                    className="bg-white text-slate-900 px-1.5 py-1 rounded-[2px] w-16 text-center font-extrabold"
                  />
                </div>
              )}

              {/* Discount + Rounding Button ("خصم الفكة") */}
              <div className="flex items-center gap-1 bg-white/10 p-1 rounded-[2px]">
                <span className="font-extrabold px-1">خصم</span>
                <select
                  value={discountType}
                  onChange={(e) => setDiscountType(e.target.value as "fixed" | "percent")}
                  className="bg-white text-slate-900 px-1 py-1 rounded-[2px] font-bold text-[11px]"
                >
                  <option value="fixed">ج</option>
                  <option value="percent">%</option>
                </select>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={discountValue}
                  onChange={(e) => setDiscountValue(Math.max(0, Number(e.target.value)))}
                  className="bg-white text-slate-900 px-1.5 py-1 rounded-[2px] w-16 text-center font-extrabold"
                />
                {maxDiscountPct() < 100 && (
                  <span className="text-[10px] bg-black/20 px-1.5 py-0.5 rounded-[2px]">حد {maxDiscountPct()}%</span>
                )}
                {isFlag("pos_rounding_discount") && (
                  <button
                    type="button"
                    onClick={() => {
                      const preRound = computed.subtotal - computed.discountAmount + computed.extraChargeAmount;
                      const frac = round2(preRound - Math.floor(preRound));
                      setRoundingDiscount(frac);
                    }}
                    className="bg-white text-slate-900 hover:bg-[#F3C832] px-2.5 py-1 rounded-[2px] font-extrabold text-[11px]"
                  >
                    خصم الفكة
                  </button>
                )}
              </div>
            </div>

            {/* Totals Breakdown */}
            <div className="flex flex-wrap items-center gap-3 text-[11px] font-extrabold">
              <span>قبل الخصم: {fmtCurrency(computed.subtotal)}</span>
              {(computed.discountAmount > 0 || computed.roundingDiscount > 0) && (
                <span className="bg-rose-900/50 px-1.5 py-0.5 rounded-[2px]">
                  الخصم: -{fmtCurrency(computed.discountAmount + computed.roundingDiscount)}
                </span>
              )}
              {computed.taxAmount > 0 && <span>ضريبة: +{fmtCurrency(computed.taxAmount)}</span>}
              {canSeeProfit && mode === "sale" && (
                <button
                  type="button"
                  onMouseEnter={() => setHoverProfitVisible(true)}
                  onMouseLeave={() => setHoverProfitVisible(false)}
                  onClick={() => setHoverProfitVisible((v) => !v)}
                  className="bg-black/25 hover:bg-black/40 px-2 py-1 rounded-[2px] flex items-center gap-1"
                  title="مرر أو اضغط لإظهار ربحية الفاتورة"
                >
                  <Sparkles className="w-3 h-3 text-[#F3C832]" />
                  <span>الربح: {hoverProfitVisible ? fmtCurrency(computed.grossProfit) : "••••"}</span>
                </button>
              )}
            </div>
          </div>

          {/* BOTTOM ACTION TASKBAR (Dark Sahl Footer matching 02_pos_sale.png) */}
          <div className="bg-[#23262B] border border-[#141619] rounded-[2px] p-1.5 flex flex-wrap items-center justify-between gap-1.5 relative">
            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSaveClick({ printAfter: false, resetAfter: false })}
                className="sahl-tile px-3 py-1.5 text-xs flex items-center gap-1.5"
              >
                <Save className="w-3.5 h-3.5 text-[#26A9E0]" />
                <span>حفظ F9</span>
              </button>

              <button
                type="button"
                onClick={resetForm}
                className="sahl-tile px-3 py-1.5 text-xs flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5 text-[#26A9E0]" />
                <span>جديد F10</span>
              </button>

              <button
                type="button"
                disabled={!savedInvoiceResult && cart.length === 0}
                onClick={() => {
                  setPrintMode("receipt");
                  const targetLines = savedInvoiceResult?.lines || cart;
                  const targetNo = savedInvoiceResult?.invoiceNumber || "مسودة";
                  const targetTot = savedInvoiceResult?.total ?? computed.total;
                  printInvoiceWithSahlEngine(targetNo, targetLines, targetTot);
                }}
                className="sahl-tile px-3 py-1.5 text-xs flex items-center gap-1.5"
              >
                <Printer className="w-3.5 h-3.5 text-slate-800" />
                <span>طباعة F4</span>
              </button>

              <button
                type="button"
                disabled={cart.length === 0}
                onClick={() => void exportCartExcel()}
                title="تصدير أصناف الفاتورة Excel"
                className="sahl-tile px-2.5 py-1.5 text-xs flex items-center gap-1 text-[#15803D]"
              >
                <FileSpreadsheet className="w-4 h-4" />
                <span className="hidden sm:inline">Excel</span>
              </button>

              <button
                type="button"
                onClick={async () => {
                  if (viewedHistoryInv) {
                    if (!confirm(`هل أنت متأكد من حذف الفاتورة #${String(viewedHistoryInv.invoiceNumber)} وعكس تأثيرها؟`)) return;
                    const r = await fetch(`/api/invoices?id=${viewedHistoryInv.id}`, { method: "DELETE" });
                    if (r.ok) {
                      resetForm();
                      await refreshSessionAndData(true);
                      await loadRecentInvoices();
                      setStatusMsg({ type: "ok", text: "تم حذف الفاتورة وعكس حركتها المحاسبية والمخزنية." });
                    }
                  } else {
                    if (cart.length > 0 && confirm("مسح جميع أصناف الفاتورة الحالية؟")) resetForm();
                  }
                }}
                className="sahl-tile px-3 py-1.5 text-xs flex items-center gap-1"
              >
                <Trash2 className="w-3.5 h-3.5 text-red-600" />
                <span>حذف الفاتورة</span>
              </button>

              <Link href="/pricing" className="sahl-btn-yellow px-3 py-1.5 text-xs flex items-center gap-1">
                <Tag className="w-3.5 h-3.5" />
                <span>تعديل الأسعار</span>
              </Link>

              <button
                type="button"
                disabled={cart.length === 0}
                onClick={() => printCartBarcodesWithSahlEngine()}
                className="sahl-btn-yellow px-3 py-1.5 text-xs flex items-center gap-1"
              >
                <span>طباعة الباركود</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1">
              <span className={`px-2 py-1 rounded-[2px] text-[10px] font-extrabold flex items-center gap-1 ${isOffline ? "text-amber-300" : "text-[#34EA77]"}`}>
                {isOffline ? <WifiOff className="w-3 h-3" /> : <Wifi className="w-3 h-3" />}
                <span>{isOffline ? "أوفلاين" : "متزامن"}</span>
              </span>

              <button
                type="button"
                onClick={() => setCustomizerModalOpen((v) => !v)}
                title="تخصيص الأعمدة والعروض المحفوظة"
                className="sahl-tile px-2.5 py-1.5 text-xs flex items-center gap-1"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>...</span>
              </button>

              {canTab("pos", "settings_bar") && (
                <button
                  type="button"
                  onClick={() => setSettingsOpen((v) => !v)}
                  className="sahl-btn-yellow px-3 py-1.5 text-xs flex items-center gap-1"
                >
                  <Settings2 className="w-3.5 h-3.5" />
                  <span>إعدادات</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => window.dispatchEvent(new CustomEvent("sahl-close-current-tab"))}
                className="sahl-tile px-3 py-1.5 text-xs flex items-center gap-1"
              >
                <Power className="w-3.5 h-3.5 text-slate-900" />
                <span>إغلاق</span>
              </button>
            </div>

            {/* Settings Popover */}
            {settingsOpen && (
              <div className="absolute left-4 bottom-12 z-40 w-80 bg-white rounded-[3px] shadow-2xl border border-[#BFC6D0] p-3.5 space-y-2 text-xs">
                <div className="flex justify-between items-center border-b pb-2 font-extrabold text-slate-900">
                  <span>إعدادات سلوك شاشة الفاتورة</span>
                  <button type="button" onClick={() => setSettingsOpen(false)} className="text-[#19B250]">إغلاق</button>
                </div>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={instantAdd} onChange={(e) => setInstantAdd(e.target.checked)} />
                  <span>إضافة الصنف للفاتورة بمجرد اختياره (كمية 1)</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={duplicateLines} onChange={(e) => setDuplicateLines(e.target.checked)} />
                  <span>تكرار نفس الصنف في سطر مستقل بالفاتورة</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={showRefField} onChange={(e) => setShowRefField(e.target.checked)} />
                  <span>إظهار حقل الرقم المرجعي (الورقي)</span>
                </label>
                {mode === "sale_return" && (
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={autoInvoiceReturnModal} onChange={(e) => setAutoInvoiceReturnModal(e.target.checked)} />
                    <span>إظهار نافذة رقم الفاتورة تلقائياً في المرتجع</span>
                  </label>
                )}
              </div>
            )}

            {/* ViewCustomizer Modal Strip */}
            {customizerModalOpen && (
              <div className="absolute left-20 bottom-12 z-40 bg-white p-2 rounded-[3px] shadow-2xl border border-[#BFC6D0]">
                <ViewCustomizerBar screenKey="pos" value={viewConfig} onChange={setViewConfig} />
              </div>
            )}
          </div>

          {/* Quotes Specific Quick Action Table */}
          {mode === "quote" && recentInvoices.length > 0 && (
            <div className="sahl-panel p-3 space-y-2 bg-white">
              <h3 className="font-extrabold text-xs text-slate-800">عروض الأسعار المحفوظة والحجوزات (تحويل فوري لبيع)</h3>
              <table className="sahl-grid">
                <thead>
                  <tr>
                    <th>رقم</th>
                    <th>التاريخ</th>
                    <th>الحساب</th>
                    <th>الحالة</th>
                    <th>النهائي</th>
                    <th className="text-center">إجراءات</th>
                  </tr>
                </thead>
                <tbody>
                  {recentInvoices.slice(0, 12).map((inv) => (
                    <tr key={String(inv.id)}>
                      <td className="font-bold">#{String(inv.invoiceNumber)}</td>
                      <td>{fmtDateTime(String(inv.invoiceDate))}</td>
                      <td>{String(inv.accountName)}</td>
                      <td>{inv.isReserved ? "محجوز" : "عرض فقط"}</td>
                      <td className="font-black text-[#169F47]">{fmtCurrency(Number(inv.total))}</td>
                      <td className="text-center flex items-center justify-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => convertQuoteToSale(inv)}
                          className="sahl-btn-green px-2.5 py-0.5 text-[11px]"
                        >
                          تحويل لفاتورة بيع
                        </button>
                        {Boolean(inv.isReserved) && (
                          <button
                            type="button"
                            onClick={async () => {
                              await fetch("/api/invoices", {
                                method: "PATCH",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({ action: "cancel_reserve", invoiceId: inv.id }),
                              });
                              await refreshSessionAndData(true);
                              await loadRecentInvoices();
                            }}
                            className="sahl-btn-yellow px-2 py-0.5 text-[11px]"
                          >
                            إلغاء الحجز
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* History Lookup Modal */}
      {historyModalOpen && (
        <div className="no-print fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-[4px] border border-[#D4D8DF] shadow-xl max-w-2xl w-full p-4 space-y-3 text-xs max-h-[80vh] flex flex-col">
            <div className="flex justify-between items-center border-b pb-2">
              <h3 className="font-extrabold text-sm">فتح فاتورة سابقة ({modeLabels[mode].title})</h3>
              <button type="button" onClick={() => setHistoryModalOpen(false)}><X className="w-4 h-4" /></button>
            </div>
            <div className="overflow-y-auto flex-1">
              <table className="sahl-grid">
                <thead>
                  <tr>
                    <th>رقم</th>
                    <th>التاريخ</th>
                    <th>الحساب</th>
                    <th>السداد</th>
                    <th>الإجمالي</th>
                  </tr>
                </thead>
                <tbody>
                  {recentInvoices.map((inv, idx) => (
                    <tr
                      key={String(inv.id)}
                      onClick={() => {
                        viewHistoryAt(idx);
                        setHistoryModalOpen(false);
                      }}
                      className="cursor-pointer"
                    >
                      <td className="font-bold">#{String(inv.invoiceNumber)}</td>
                      <td>{fmtDateTime(String(inv.invoiceDate))}</td>
                      <td>{String(inv.accountName)}</td>
                      <td>{inv.paymentMode === "cash" ? "نقدي" : inv.paymentMode === "credit" ? "آجل" : "جزئي"}</td>
                      <td className="font-black text-[#169F47]">{fmtCurrency(Number(inv.total))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Item Inquiry Modal */}
      {inquiryItem && (
        <div className="no-print fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-[4px] border border-[#D4D8DF] shadow-xl max-w-md w-full p-4 space-y-3 text-xs">
            <div className="flex justify-between items-center border-b pb-2">
              <h3 className="font-extrabold text-sm">استعلام سريع عن الصنف</h3>
              <button type="button" onClick={() => setInquiryItem(null)}><X className="w-4 h-4" /></button>
            </div>
            <p className="font-extrabold text-base text-slate-900">{inquiryItem.nameAr}</p>
            <div className="grid grid-cols-2 gap-2 bg-[#F5F6F8] border border-[#D4D8DF] p-3 rounded-[3px]">
              <div>الكمية المتاحة: <strong className="text-[#169F47]">{fmtQty(inquiryItem.quantity)}</strong></div>
              <div>المحجوز: <strong className="text-amber-700">{fmtQty(inquiryItem.reservedQuantity)}</strong></div>
              <div>سعر البيع: <strong>{fmtCurrency(inquiryItem.defaultSellPrice)}</strong></div>
              {showCosts && <div>متوسط التكلفة: <strong>{fmtCurrency(inquiryItem.weightedAvgCost)}</strong></div>}
            </div>
            <div className="flex justify-end gap-2">
              <Link href={`/items/${inquiryItem.id}`} className="sahl-btn-green px-3 py-1.5 font-bold">
                فتح صفحة ذكاء المنتج وحركة الصنف
              </Link>
              <button type="button" onClick={() => setInquiryItem(null)} className="sahl-tile px-3 py-1.5">إغلاق</button>
            </div>
          </div>
        </div>
      )}

      {/* Full Inline Item Inquiry Catalog Modal (23a_pos_inquiry.png) */}
      {inquiryListOpen && (
        <div className="no-print fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4">
          <div className="bg-white rounded-[3px] border-2 border-[#F5D23B] shadow-2xl max-w-4xl w-full p-4 space-y-3 text-xs max-h-[82vh] flex flex-col">
            <div className="flex items-center justify-between border-b pb-2">
              <h3 className="font-black text-sm text-[#1AB353] flex items-center gap-1.5">
                <HelpCircle className="w-4 h-4 text-[#F5D23B]" />
                <span>استعلام الأصناف (اضغط على الصنف لإضافته للفاتورة)</span>
              </h3>
              <button type="button" onClick={() => setInquiryListOpen(false)} className="sahl-tile px-3 py-1">
                إغلاق
              </button>
            </div>
            <input
              type="text"
              autoFocus
              value={inquiryFilter}
              onChange={(e) => setInquiryFilter(e.target.value)}
              placeholder="تصفية سريعة بالاسم أو الكود أو الباركود..."
              className="sahl-input w-full px-3 py-1.5 text-sm font-bold"
            />
            <div className="overflow-y-auto flex-1 border border-[#D4D8DF]">
              <table className="sahl-grid">
                <thead>
                  <tr>
                    <th>رقم الصنف</th>
                    <th>اسم الصنف</th>
                    <th>الكمية المتاحة</th>
                    <th>سعر البيع</th>
                    {showCosts && <th>متوسط الشراء</th>}
                    {showCosts && <th>آخر شراء</th>}
                    <th className="text-center">إجراء</th>
                  </tr>
                </thead>
                <tbody>
                  {items
                    .filter((i) => {
                      const q = inquiryFilter.trim().toLowerCase();
                      if (!q) return true;
                      return `${i.itemNumber} ${i.nameAr} ${i.barcode || ""}`.toLowerCase().includes(q);
                    })
                    .slice(0, 60)
                    .map((it) => (
                      <tr
                        key={it.id}
                        onClick={() => {
                          void pickItemFromSearch(it);
                          setInquiryListOpen(false);
                        }}
                        className="cursor-pointer"
                      >
                        <td className="font-mono font-bold">{it.itemNumber}</td>
                        <td className="font-extrabold">{it.nameAr}</td>
                        <td className={`font-extrabold ${it.quantity <= 0 ? "text-rose-600" : "text-[#169F47]"}`}>
                          {fmtQty(it.quantity)}
                        </td>
                        <td className="font-black text-[#169F47]">{fmtCurrency(resolveItemDefaultPrice(it))}</td>
                        {showCosts && <td>{fmtCurrency(it.weightedAvgCost)}</td>}
                        {showCosts && <td>{fmtCurrency(it.lastPurchasePrice || 0)}</td>}
                        <td className="text-center">
                          <span className="sahl-btn-yellow px-2 py-0.5 text-[10px]">اختيار</span>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Line More Discount & Serial Modal (F7 matching 24b_pos_line_more_f7.png) */}
      {lineMoreModal && (
        <div className="no-print fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4">
          <div className="bg-white rounded-[3px] border border-[#CFD5DE] shadow-2xl max-w-md w-full overflow-hidden text-xs">
            <div className="flex justify-between items-center bg-[#F4F5F7] px-4 py-2 border-b border-[#D5D9E0]">
              <h3 className="font-bold text-slate-700">المزيد عن الصنف</h3>
              <button type="button" onClick={() => setLineMoreModal(null)}><X className="w-4 h-4 text-slate-500" /></button>
            </div>
            <div className="p-4 space-y-3">
              <div className="flex items-center justify-between border-b pb-2">
                <span className="text-base font-black text-[#1AB353]">{lineMoreModal.item.nameAr}</span>
                <span className="text-slate-500 font-bold">السعر: {fmtCurrency(lineMoreModal.unitPrice)}</span>
              </div>

              <div className="grid grid-cols-2 gap-2.5 bg-[#ECEEF1] p-3 rounded-[2px]">
                <div>
                  <label className="block font-extrabold text-slate-700 mb-1">أدخل نسبة الخصم %</label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="any"
                    value={lineMoreModal.itemDiscountType === "percent" ? lineMoreModal.itemDiscountValue : 0}
                    onChange={(e) =>
                      setLineMoreModal({
                        ...lineMoreModal,
                        itemDiscountType: "percent",
                        itemDiscountValue: Math.max(0, Number(e.target.value)),
                      })
                    }
                    className="sahl-input w-full px-2.5 py-1.5 text-center font-extrabold"
                  />
                </div>
                <div>
                  <label className="block font-extrabold text-slate-700 mb-1">أو قيمة الخصم</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={lineMoreModal.itemDiscountType === "fixed" ? lineMoreModal.itemDiscountValue : 0}
                    onChange={(e) =>
                      setLineMoreModal({
                        ...lineMoreModal,
                        itemDiscountType: "fixed",
                        itemDiscountValue: Math.max(0, Number(e.target.value)),
                      })
                    }
                    className="sahl-input w-full px-2.5 py-1.5 text-center font-extrabold"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setLineMoreModal(null)}
                  className="sahl-tile px-5 py-2 text-xs"
                >
                  تراجع
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCart((prev) => prev.map((r) => (r.rowKey === lineMoreModal.rowKey ? lineMoreModal : r)));
                    setLineMoreModal(null);
                  }}
                  className="sahl-btn-green px-8 py-2 text-xs flex items-center gap-1.5"
                >
                  <Check className="w-4 h-4" />
                  <span>موافق</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Sahl Payment / Settlement Modal (F11) */}
      {partialPayModalOpen && (
        <div className="no-print fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-[4px] border border-[#D4D8DF] shadow-xl max-w-md w-full p-4 space-y-3 text-xs">
            <div className="flex justify-between items-center border-b pb-2">
              <h3 className="font-extrabold text-sm text-slate-900">شاشة السداد والخزينة (F11)</h3>
              <button type="button" onClick={() => setPartialPayModalOpen(false)}><X className="w-4 h-4" /></button>
            </div>
            <div className="bg-[#19B250] text-white p-3 rounded-[3px] flex justify-between items-center font-black">
              <span>المطلوب سداده:</span>
              <span className="text-xl">{fmtCurrency(computed.total)}</span>
            </div>

            {paymentMode === "cash" && (
              <div className="bg-[#F5F6F8] border border-[#D4D8DF] p-3 rounded-[3px] space-y-2">
                <div>
                  <label className="block font-bold mb-1">المبلغ المدفوع من العميل (لحساب الباقي للعميل):</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={cashTendered}
                    onChange={(e) => setCashTendered(Math.max(0, Number(e.target.value)))}
                    className="sahl-input w-full px-3 py-2 text-base font-black text-center"
                  />
                </div>
                <div className="flex justify-between font-extrabold text-sm">
                  <span>الباقي للعميل:</span>
                  <span className="text-[#169F47]">{fmtCurrency(Math.max(0, round2(cashTendered - computed.total)))}</span>
                </div>
              </div>
            )}

            {paymentMode !== "cash" && (
              <div>
                <label className="block font-bold mb-1">الدفعة المقدمة (اتركه 0 للآجل بالكامل):</label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={partialPaidAmount}
                  onChange={(e) => setPartialPaidAmount(Math.max(0, Number(e.target.value)))}
                  className="sahl-input w-full px-3 py-2 font-black"
                />
              </div>
            )}

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setPartialPayModalOpen(false);
                  if (paymentMode === "cash") {
                    void submitInvoice("cash", computed.total, { printAfter: true, resetAfter: true });
                  } else {
                    void submitInvoice(partialPaidAmount > 0 ? "partial" : "credit", partialPaidAmount, {
                      printAfter: true,
                      resetAfter: true,
                    });
                  }
                }}
                className="sahl-btn-yellow flex-1 py-2.5"
              >
                اعتماد السداد + طباعة (F12)
              </button>
              <button
                type="button"
                onClick={() => {
                  setPartialPayModalOpen(false);
                  if (paymentMode === "cash") {
                    void submitInvoice("cash", computed.total);
                  } else {
                    void submitInvoice(partialPaidAmount > 0 ? "partial" : "credit", partialPaidAmount);
                  }
                }}
                className="sahl-btn-green flex-1 py-2.5"
              >
                اعتماد وحفظ فقط
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quick Account Modal */}
      {quickAccModal && (
        <div className="no-print fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form onSubmit={handleQuickCreateAccount} className="bg-white rounded-[4px] border border-[#D4D8DF] shadow-xl max-w-sm w-full p-4 space-y-3 text-xs">
            <div className="flex justify-between items-center border-b pb-2">
              <h3 className="font-extrabold text-sm">إضافة حساب سريع</h3>
              <button type="button" onClick={() => setQuickAccModal(false)}><X className="w-4 h-4" /></button>
            </div>
            <input
              type="text"
              required
              value={quickAccName}
              onChange={(e) => setQuickAccName(e.target.value)}
              placeholder="اسم العميل / المورد"
              className="sahl-input w-full px-3 py-2"
            />
            <input
              type="text"
              value={quickAccPhone}
              onChange={(e) => setQuickAccPhone(e.target.value)}
              placeholder="رقم الهاتف"
              className="sahl-input w-full px-3 py-2"
            />
            <button type="submit" className="w-full py-2 sahl-btn-green">حفظ واختيار</button>
          </form>
        </div>
      )}

      {/* Quick Item Modal on Purchases */}
      {quickItemModal && (
        <div className="no-print fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form onSubmit={handleQuickCreateItem} className="bg-white rounded-[4px] border border-[#D4D8DF] shadow-xl max-w-sm w-full p-4 space-y-3 text-xs">
            <div className="flex justify-between items-center border-b pb-2">
              <h3 className="font-extrabold text-sm">إنشاء صنف غير مسجل (بدون كمية افتتاحية)</h3>
              <button type="button" onClick={() => setQuickItemModal(false)}><X className="w-4 h-4" /></button>
            </div>
            <input
              type="text"
              required
              value={quickItemName}
              onChange={(e) => setQuickItemName(e.target.value)}
              placeholder="اسم الصنف الجديد"
              className="sahl-input w-full px-3 py-2"
            />
            <div>
              <label className="block font-bold mb-1">سعر البيع الافتراضي</label>
              <input
                type="number"
                min="0"
                step="any"
                value={quickItemSell}
                onChange={(e) => setQuickItemSell(Number(e.target.value))}
                className="sahl-input w-full px-3 py-2"
              />
            </div>
            <button type="submit" className="w-full py-2 sahl-btn-green">حفظ الصنف</button>
          </form>
        </div>
      )}

      {/* Return from Invoice Modal */}
      {returnFromInvModal && (
        <div className="no-print fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-[4px] border border-[#D4D8DF] shadow-xl max-w-2xl w-full p-4 space-y-3 text-xs max-h-[85vh] overflow-y-auto">
            <div className="flex justify-between items-center border-b pb-2">
              <h3 className="font-extrabold text-sm">مرتجع من فاتورة بيع</h3>
              <button type="button" onClick={() => setReturnFromInvModal(false)}><X className="w-4 h-4" /></button>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={invLookupQuery}
                onChange={(e) => setInvLookupQuery(e.target.value)}
                placeholder="ابحث برقم الفاتورة أو الملاحظات..."
                className="sahl-input flex-1 px-3 py-2"
              />
              <button type="button" onClick={() => void searchInvoicesForReturn()} className="sahl-btn-yellow px-4 py-2">
                بحث
              </button>
            </div>
            <div className="max-h-40 overflow-y-auto border border-[#D4D8DF] divide-y">
              {foundInvoices.map((inv) => (
                <button
                  key={String(inv.id)}
                  type="button"
                  onClick={() => {
                    setPickedReturnInv(inv);
                    const initMap: Record<string, number> = {};
                    for (const l of (inv.lines as Array<Record<string, unknown>>) || []) {
                      initMap[String(l.id)] = Number(l.availableToReturn ?? l.quantity ?? 0);
                    }
                    setReturnLineQtys(initMap);
                  }}
                  className={`w-full px-3 py-2 text-right flex justify-between hover:bg-[#E8FAEE] ${
                    pickedReturnInv?.id === inv.id ? "bg-[#23C25B] text-white font-bold" : ""
                  }`}
                >
                  <span>فاتورة #{String(inv.invoiceNumber)} — {String(inv.accountName)}</span>
                  <span>{fmtCurrency(Number(inv.total))}</span>
                </button>
              ))}
            </div>
            {pickedReturnInv && (
              <div className="space-y-2 border-t pt-2">
                <p className="font-bold text-slate-800">اختر الكميات المرتجعة (المتاح للارتجاع فقط):</p>
                {((pickedReturnInv.lines as Array<Record<string, unknown>>) || []).map((l) => (
                  <div key={String(l.id)} className="flex items-center justify-between gap-2 bg-[#F5F6F8] px-3 py-2 rounded-[2px]">
                    <span>{String(l.itemName)} (المباع: {String(l.quantity)} | المتاح: {String(l.availableToReturn)})</span>
                    <input
                      type="number"
                      min="0"
                      max={Number(l.availableToReturn)}
                      value={returnLineQtys[String(l.id)] ?? 0}
                      onChange={(e) =>
                        setReturnLineQtys((p) => ({
                          ...p,
                          [String(l.id)]: Math.min(Number(l.availableToReturn), Math.max(0, Number(e.target.value))),
                        }))
                      }
                      className="sahl-input w-20 px-2 py-1 text-center font-bold"
                    />
                  </div>
                ))}
                <button type="button" onClick={applyReturnFromPickedInvoice} className="w-full py-2 bg-rose-600 text-white font-bold rounded-[3px]">
                  تأكيد الأصناف المختارة للمرتجع
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Print Receipt View (80mm Thermal / A4) OR Cart Barcodes View */}
      {printMode === "receipt" && savedInvoiceResult && (
        <div className="hidden print-only p-4 text-black text-xs max-w-sm mx-auto">
          <div className="text-center border-b pb-2 mb-2">
            <h2 className="font-bold text-base">{appSettings?.businessName}</h2>
            {appSettings?.businessPhone && <p>{appSettings.businessPhone}</p>}
            {appSettings?.businessAddress && <p>{appSettings.businessAddress}</p>}
            <p className="font-bold mt-1">
              {modeLabels[mode].title} #{savedInvoiceResult.invoiceNumber}
            </p>
            <p>{new Date().toLocaleString("ar-EG")}</p>
          </div>
          <table className="w-full text-right mb-2">
            <thead>
              <tr className="border-b">
                <th>الصنف</th>
                <th>ك</th>
                <th>سعر</th>
                <th>إجمالي</th>
              </tr>
            </thead>
            <tbody>
              {savedInvoiceResult.lines.map((l) => (
                <tr key={l.rowKey} className="border-b border-dashed">
                  <td>{l.item.nameAr}</td>
                  <td>{l.quantity}</td>
                  <td>{l.unitPrice}</td>
                  <td>{round2(l.quantity * l.unitPrice)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="border-t pt-2 space-y-1 font-bold">
            <div className="flex justify-between">
              <span>الإجمالي النهائي:</span>
              <span>{fmtCurrency(savedInvoiceResult.total)}</span>
            </div>
          </div>
          {appSettings?.receiptFooter && (
            <p className="text-center mt-3 border-t pt-2 text-[10px]">{appSettings.receiptFooter}</p>
          )}
        </div>
      )}

      {printMode === "barcodes" && cart.length > 0 && (
        <div className="hidden print-only p-4 grid grid-cols-3 gap-3">
          {cart.map((l) => (
            <div key={l.rowKey} className="border border-slate-400 p-2 text-center rounded">
              <div className="text-[10px] font-bold truncate">{l.item.nameAr}</div>
              <div
                className="my-1"
                dangerouslySetInnerHTML={{ __html: buildBarcodeSvgString(l.item.barcode || String(l.item.itemNumber), 34) }}
              />
              <div className="text-[11px] font-extrabold">{fmtCurrency(l.unitPrice)}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
