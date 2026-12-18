"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useErp } from "@/context/ErpContext";
import type { CachedAccount, CachedItem } from "@/lib/client-cache";
import { computeInvoiceTotals, round2 } from "@/lib/accounting";
import { isOfflineNetworkError } from "@/lib/offline-queue";
import { ViewCustomizerBar, type ActiveViewConfig } from "@/components/ViewCustomizerBar";
import {
  Search,
  Plus,
  Trash2,
  Save,
  Printer,
  Settings2,
  Pin,
  Info,
  AlertTriangle,
  Percent,
  UserPlus,
  RotateCcw,
  FileCheck2,
  Sparkles,
  X,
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

  // Settings toggles (Video 2 & 14)
  const [instantAdd, setInstantAdd] = useState(() => isFlag("pos_instant_add"));
  const [duplicateLines, setDuplicateLines] = useState(() => isFlag("pos_duplicate_lines"));
  const [showRefField, setShowRefField] = useState(() => isFlag("pos_reference_no"));
  const [autoInvoiceReturnModal, setAutoInvoiceReturnModal] = useState(
    () => (mode === "sale_return" ? isFlag("returns_auto_invoice_prompt") : false)
  );
  const [settingsOpen, setSettingsOpen] = useState(false);

  // Header fields
  const [warehouseId, setWarehouseId] = useState(warehouses[0]?.id || "wh-main");
  const [treasuryId, setTreasuryId] = useState(() => {
    if (typeof window !== "undefined") {
      return localStorage.getItem("sahl_pinned_treasury") || treasuries[0]?.id || "tr-cash";
    }
    return treasuries[0]?.id || "tr-cash";
  });
  const [treasuryPinned, setTreasuryPinned] = useState(true);
  const [paymentMode, setPaymentMode] = useState<"cash" | "credit" | "partial">("cash");
  const [accountId, setAccountId] = useState<string>("");
  const [priceTierId, setPriceTierId] = useState<string>("tier-retail");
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

  // Entry Bar (Video 2: 1 Search -> 2 Qty -> 3 Price -> Enter Add)
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedItem, setSelectedItem] = useState<CachedItem | null>(null);
  const [entryQty, setEntryQty] = useState<number>(1);
  const [entryPrice, setEntryPrice] = useState<number>(0);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [selectedRowKey, setSelectedRowKey] = useState<string | null>(null);

  const searchRef = useRef<HTMLInputElement>(null);
  const qtyRef = useRef<HTMLInputElement>(null);
  const priceRef = useRef<HTMLInputElement>(null);

  // Modals & Status
  const [inquiryItem, setInquiryItem] = useState<CachedItem | null>(null);
  const [lineMoreModal, setLineMoreModal] = useState<CartLine | null>(null);
  const [partialPayModalOpen, setPartialPayModalOpen] = useState(false);
  const [partialPaidAmount, setPartialPaidAmount] = useState<number>(0);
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

  // Selected customer/supplier info & automatic price tier switch (Video 10)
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

  // Video 10: switching price tier updates existing/next item price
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

  // Instant 0ms search across cached active items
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

  const addItemToCart = useCallback(
    async (it: CachedItem, qty: number, priceOverride?: number) => {
      let unitPrice = priceOverride !== undefined ? priceOverride : resolveItemDefaultPrice(it);

      // Video 19: For free sale_return with customer chosen first, fetch last sold price to this customer!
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

  // Handle Enter in search (barcode scanner wedge or quick pick)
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

  // Totals computation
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

  // Account balance preview (Video 18 & 21)
  const balanceBefore = selectedAccount ? Number(selectedAccount.currentBalance) : 0;
  const balanceAfter = useMemo(() => {
    if (!selectedAccount || mode === "quote" || paymentMode === "cash") return balanceBefore;
    if (mode === "sale") return round2(balanceBefore + computed.total - (paymentMode === "partial" ? partialPaidAmount : 0));
    if (mode === "sale_return") return round2(balanceBefore - computed.total);
    if (mode === "purchase") return round2(balanceBefore - computed.total + (paymentMode === "partial" ? partialPaidAmount : 0));
    if (mode === "purchase_return") return round2(balanceBefore + computed.total);
    return balanceBefore;
  }, [selectedAccount, mode, paymentMode, balanceBefore, computed.total, partialPaidAmount]);

  async function submitInvoice(finalPayMode: "cash" | "credit" | "partial", paidAmt: number) {
    if (cart.length === 0) {
      setStatusMsg({ type: "err", text: "أضف صنفاً واحداً على الأقل قبل الحفظ" });
      beep("error");
      return;
    }
    if (mode !== "quote" && (finalPayMode === "credit" || finalPayMode === "partial") && !accountId) {
      setStatusMsg({ type: "err", text: "الفاتورة الآجلة تتطلب اختيار حساب عميل أو مورد" });
      beep("error");
      return;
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
        return;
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
      setSavedInvoiceResult({
        id: clientOpId,
        invoiceNumber: localNo,
        total: computed.total,
        lines: [...cart],
      });
      setStatusMsg({
        type: "ok",
        text: `تم حفظ الفاتورة محلياً برقم ${localNo} (وضع الأوفلاين) — سيتم رفعها للسيرفر تلقائياً فور عودة الإنترنت.`,
      });
    };

    try {
      if (isOffline || (typeof navigator !== "undefined" && navigator.onLine === false)) {
        await queueAsOffline();
        return;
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
        return;
      }

      beep("save");
      setSavedInvoiceResult({
        id: d.id,
        invoiceNumber: d.invoiceNumber,
        total: computed.total,
        lines: [...cart],
      });
      setStatusMsg({ type: "ok", text: `تم حفظ الفاتورة رقم #${d.invoiceNumber} بنجاح (${fmtCurrency(computed.total)})` });
      await refreshSessionAndData(true);
      await loadRecentInvoices();
    } catch (err) {
      if (isOfflineNetworkError(err)) {
        await queueAsOffline();
        return;
      }
      setStatusMsg({ type: "err", text: "حدث خطأ غير متوقع أثناء الحفظ" });
      beep("error");
    } finally {
      setSaving(false);
    }
  }

  function handleSaveClick(andNew = false) {
    if (mode !== "quote" && paymentMode === "credit" && isFlag("pos_credit_sales")) {
      setPartialPaidAmount(0);
      setPartialPayModalOpen(true);
      return;
    }
    void submitInvoice(paymentMode, paymentMode === "cash" ? computed.total : partialPaidAmount).then(() => {
      if (andNew) resetForm();
    });
  }

  function resetForm() {
    setCart([]);
    setDiscountValue(0);
    setRoundingDiscount(0);
    setExtraChargeName("");
    setExtraChargeValue(0);
    setReferenceNo("");
    setNotes("");
    setOriginalInvoiceId(null);
    setSavedInvoiceResult(null);
    searchRef.current?.focus();
  }

  // Global keyboard shortcuts (Video 2: F5 qty, F6 price, F8 delete selected row, Ctrl+S save)
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "F5") {
        e.preventDefault();
        const input = document.getElementById(`qty-${selectedRowKey}`) as HTMLInputElement | null;
        input?.focus();
        input?.select();
      } else if (e.key === "F6") {
        e.preventDefault();
        const input = document.getElementById(`price-${selectedRowKey}`) as HTMLInputElement | null;
        input?.focus();
        input?.select();
      } else if (e.key === "F8" && selectedRowKey) {
        e.preventDefault();
        setCart((prev) => prev.filter((l) => l.rowKey !== selectedRowKey));
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        handleSaveClick(false);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedRowKey, cart, paymentMode, computed.total]);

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
    // Video 12: Quick item created from purchase screen MUST have 0 openingQty!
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
    const d = await res.json();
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
      setOriginalInvoiceId(String(pickedReturnInv.id));
      if (pickedReturnInv.accountId) setAccountId(String(pickedReturnInv.accountId));
      setReturnFromInvModal(false);
    }
  }

  // Convert Quote to Sale (Video 11)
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
          if (restored.length) setCart(restored);
        } catch {
          // ignore
        }
      }
    }
  }, [mode, items]);

  const showCosts = canAction("items.view_cost");
  const canSeeProfit = showCosts && canAction("pos.view_profit") && isFlag("pos_live_profit");
  const canChangePrice = mode === "purchase" || canAction("pos.change_price");
  const restrictedCols = hiddenCols("pos");
  const visibleCols = viewConfig.visibleColumns.filter((c) => !restrictedCols.has(c));

  const modeLabels: Record<InvoiceScreenMode, { title: string; color: string }> = {
    sale: { title: "فاتورة بيع (كاشير سهل)", color: "blue" },
    quote: { title: "عرض أسعار وحجز بضاعة", color: "indigo" },
    purchase: { title: "فاتورة مشتريات", color: "emerald" },
    sale_return: { title: "فاتورة مرتجع بيع", color: "rose" },
    purchase_return: { title: "فاتورة مرتجع شراء", color: "amber" },
  };

  return (
    <div className="space-y-3">
      {/* Top Toolbar */}
      <div className="no-print flex flex-wrap items-center justify-between gap-2 bg-white p-3 rounded-2xl border border-slate-200 shadow-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="px-3 py-1 rounded-xl bg-blue-50 text-blue-800 font-extrabold text-sm">
            {modeLabels[mode].title}
          </span>
          {mode === "sale_return" && (
            <button
              onClick={() => {
                setReturnFromInvModal(true);
                void searchInvoicesForReturn();
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-50 text-rose-700 border border-rose-200 text-xs font-bold hover:bg-rose-100"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>مرتجع من فاتورة</span>
            </button>
          )}
          {mode === "purchase" && (
            <button
              onClick={() => setQuickItemModal(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-bold hover:bg-emerald-100"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>صنف جديد سريع</span>
            </button>
          )}
          {mode === "quote" && (
            <label className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-50 border border-indigo-200 text-xs font-bold text-indigo-800 cursor-pointer">
              <input type="checkbox" checked={isReserved} onChange={(e) => setIsReserved(e.target.checked)} />
              <span>حجز البضاعة من المتاح</span>
            </label>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 relative">
          <ViewCustomizerBar screenKey="pos" value={viewConfig} onChange={setViewConfig} />
          {canTab("pos", "settings_bar") && (
            <button
              onClick={() => setSettingsOpen((v) => !v)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs font-bold hover:bg-amber-100"
            >
              <Settings2 className="w-4 h-4" />
              <span>إعدادات الشاشة</span>
            </button>
          )}
        </div>

        {/* Sahl POS Settings Popover (Video 2 & 14) */}
        {settingsOpen && (
          <div className="absolute left-6 top-28 z-40 w-80 bg-white rounded-2xl shadow-2xl border border-slate-200 p-4 space-y-2.5 text-xs">
            <div className="flex justify-between items-center border-b pb-2 font-bold text-slate-900">
              <span>إعدادات سلوك شاشة الفاتورة</span>
              <button onClick={() => setSettingsOpen(false)} className="text-blue-700">إغلاق</button>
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
      </div>

      {/* Header Fields Row (Customer/Supplier, Warehouse, Treasury, Price Tier, Ref) */}
      <div className="no-print grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-2.5 bg-white p-3 rounded-2xl border border-slate-200 shadow-xs text-xs">
        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="font-bold text-slate-600">
              {mode === "purchase" || mode === "purchase_return" ? "حساب المورد" : "حساب العميل"}
            </label>
            <button onClick={() => setQuickAccModal(true)} className="text-blue-700 hover:underline flex items-center gap-0.5 font-bold">
              <UserPlus className="w-3 h-3" /> سريع
            </button>
          </div>
          <select
            value={accountId}
            onChange={(e) => handleSelectAccount(e.target.value)}
            className="w-full rounded-xl border border-slate-300 px-2.5 py-2 font-semibold"
          >
            <option value="">-- بدون حساب (نقدي مباشر) --</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} ({a.accountType === "supplier" ? "مورد" : "عميل"})
              </option>
            ))}
          </select>
          {selectedAccount && (
            <div className="mt-1 flex justify-between text-[11px] font-bold">
              <span className="text-slate-500">قبل: {fmtCurrency(balanceBefore)}</span>
              <span className="text-blue-700">بعد: {fmtCurrency(balanceAfter)}</span>
            </div>
          )}
        </div>

        <div>
          <label className="block font-bold text-slate-600 mb-1">طريقة السداد والخزينة</label>
          <div className="flex gap-1.5">
            <select
              value={paymentMode}
              onChange={(e) => setPaymentMode(e.target.value as "cash" | "credit" | "partial")}
              disabled={mode === "quote" || (mode === "sale" && !canAction("pos.allow_credit"))}
              className="rounded-xl border border-slate-300 px-2 py-2 font-bold w-24"
            >
              <option value="cash">نقدي</option>
              <option value="credit">آجل</option>
            </select>
            {paymentMode !== "credit" && (
              <div className="flex-1 flex gap-1">
                <select
                  value={treasuryId}
                  onChange={(e) => setTreasuryId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-2 py-2 font-semibold"
                >
                  {treasuries.map((t) => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => setTreasuryPinned((v) => !v)}
                  title="تثبيت الخزينة الافتراضية"
                  className={`px-2 rounded-xl border ${treasuryPinned ? "bg-blue-50 border-blue-400 text-blue-700" : "border-slate-300 text-slate-400"}`}
                >
                  <Pin className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        </div>

        <div>
          <label className="block font-bold text-slate-600 mb-1">المخزن</label>
          <select
            value={warehouseId}
            onChange={(e) => setWarehouseId(e.target.value)}
            disabled={!isFlag("multi_warehouse")}
            className="w-full rounded-xl border border-slate-300 px-2.5 py-2 font-semibold"
          >
            {warehouses.map((w) => (
              <option key={w.id} value={w.id}>{w.name}</option>
            ))}
          </select>
        </div>

        {(mode === "sale" || mode === "quote") && isFlag("multi_price_tiers") && (
          <div>
            <label className="block font-bold text-slate-600 mb-1">مستوى سعر البيع</label>
            <select
              value={priceTierId}
              onChange={(e) => handleChangePriceTier(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-2.5 py-2 font-semibold"
            >
              {priceTiers.map((t) => (
                <option key={t.id} value={t.id}>{t.nameAr}</option>
              ))}
            </select>
          </div>
        )}

        {showRefField && (
          <div>
            <label className="block font-bold text-slate-600 mb-1">الرقم المرجعي / ملاحظات</label>
            <div className="flex gap-1.5">
              <input
                type="text"
                value={referenceNo}
                onChange={(e) => setReferenceNo(e.target.value)}
                placeholder="مرجع ورقي"
                className="w-28 rounded-xl border border-slate-300 px-2.5 py-2"
              />
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="ملاحظة..."
                className="flex-1 rounded-xl border border-slate-300 px-2.5 py-2"
              />
            </div>
          </div>
        )}
      </div>

      {/* Sahl 1-2-3 Entry Bar */}
      <div className="no-print bg-blue-50/70 border border-blue-200 rounded-2xl p-3 space-y-2">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-2 items-end">
          <div className="md:col-span-6 relative">
            <label className="block text-xs font-extrabold text-blue-900 mb-1">
              1. ابحث عن الصنف (الاسم / الكود / الباركود)
            </label>
            <div className="relative">
              <Search className="w-4 h-4 text-blue-600 absolute right-3 top-2.5" />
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
                className="w-full pr-9 pl-3 py-2 rounded-xl border border-blue-300 bg-white text-sm font-semibold focus:ring-2 focus:ring-blue-600 outline-none"
              />
            </div>

            {searchResults.length > 0 && !selectedItem && (
              <div className="absolute z-40 left-0 right-0 mt-1 bg-white rounded-2xl shadow-2xl border border-slate-200 max-h-72 overflow-y-auto divide-y divide-slate-100">
                {searchResults.map((it) => (
                  <button
                    key={it.id}
                    type="button"
                    onClick={() => void pickItemFromSearch(it)}
                    className="w-full px-3 py-2.5 text-right hover:bg-blue-50 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900 truncate">{it.nameAr}</div>
                      <div className="text-[11px] text-slate-500">
                        #{it.itemNumber} | باركود: {it.barcode || "—"} | المتاح:{" "}
                        <span className={it.quantity <= 0 ? "text-red-600 font-bold" : "text-emerald-700 font-bold"}>
                          {fmtQty(it.quantity)}
                        </span>
                        {it.reservedQuantity > 0 && (
                          <span className="text-amber-700 font-bold mr-2">(محجوز: {fmtQty(it.reservedQuantity)})</span>
                        )}
                      </div>
                    </div>
                    <div className="text-left shrink-0">
                      <div className="font-extrabold text-blue-800">{fmtCurrency(resolveItemDefaultPrice(it))}</div>
                      {showCosts && (
                        <div className="text-[10px] text-slate-400">متوسط التكلفة: {fmtCurrency(it.weightedAvgCost)}</div>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="md:col-span-2">
            <label className="block text-xs font-extrabold text-blue-900 mb-1">2. الكمية</label>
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
              className="w-full px-3 py-2 rounded-xl border border-blue-300 bg-white text-sm font-bold text-center"
            />
          </div>

          <div className="md:col-span-2">
            <label className="block text-xs font-extrabold text-blue-900 mb-1">3. السعر</label>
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
              className={`w-full px-3 py-2 rounded-xl border border-blue-300 text-sm font-bold text-center ${
                canChangePrice ? "bg-white" : "bg-slate-100 text-slate-500"
              }`}
            />
          </div>

          <div className="md:col-span-2">
            <button
              type="button"
              disabled={!selectedItem}
              onClick={() => selectedItem && void addItemToCart(selectedItem, entryQty, entryPrice)}
              className="w-full py-2 px-3 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold text-sm disabled:opacity-40 transition flex items-center justify-center gap-1"
            >
              <Plus className="w-4 h-4" />
              <span>أضف للفاتورة</span>
            </button>
          </div>
        </div>

        {/* Reservation Alert (Video 11) */}
        {selectedItem && selectedItem.reservedQuantity > 0 && (
          <div className="bg-amber-100 border border-amber-300 text-amber-900 px-3 py-1.5 rounded-xl text-xs font-bold flex items-center justify-between">
            <span className="flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 text-amber-700" />
              انتبه: يوجد كمية محجوزة ({fmtQty(selectedItem.reservedQuantity)}) من هذا الصنف في عروض الأسعار — المتاح الحر للبيع:{" "}
              {fmtQty(Math.max(0, selectedItem.quantity - selectedItem.reservedQuantity))}
            </span>
            <Link href="/quotes" className="underline text-amber-950">عرض الحجوزات</Link>
          </div>
        )}
      </div>

      {/* Cart Lines Table */}
      <div className="no-print bg-white rounded-2xl border border-slate-200 shadow-xs overflow-x-auto">
        <table className="w-full text-xs text-right">
          <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold">
            <tr>
              <th className="p-2.5 w-8">#</th>
              {visibleCols.includes("barcode") && <th className="p-2.5">الباركود</th>}
              {visibleCols.includes("nameAr") && <th className="p-2.5">الصنف</th>}
              {visibleCols.includes("unitName") && <th className="p-2.5">الوحدة</th>}
              {visibleCols.includes("availableQty") && <th className="p-2.5">المتاح</th>}
              {visibleCols.includes("quantity") && <th className="p-2.5 w-24">الكمية (F5)</th>}
              {visibleCols.includes("unitPrice") && <th className="p-2.5 w-28">السعر (F6)</th>}
              {visibleCols.includes("itemDiscount") && <th className="p-2.5">خصم الصنف</th>}
              {visibleCols.includes("lineSubtotal") && <th className="p-2.5">الإجمالي</th>}
              {visibleCols.includes("lineFinal") && <th className="p-2.5">النهائي</th>}
              {showCosts && visibleCols.includes("unitCost") && <th className="p-2.5">التكلفة</th>}
              {showCosts && visibleCols.includes("lineProfit") && <th className="p-2.5">الربح</th>}
              <th className="p-2.5 text-center">إجراءات</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {cart.length === 0 ? (
              <tr>
                <td colSpan={14} className="p-8 text-center text-slate-400 font-semibold">
                  لا توجد أصناف في الفاتورة حالياً — ابحث أو امسح باركود الصنف أعلاه.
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
                    className={`${isSelected ? "bg-blue-50/70" : "hover:bg-slate-50"} ${
                      viewConfig.viewMode === "comfortable_table" ? "h-12" : "h-9"
                    }`}
                  >
                    <td className="p-2 font-bold text-slate-400">{idx + 1}</td>
                    {visibleCols.includes("barcode") && <td className="p-2 font-mono text-[11px]">{line.item.barcode || "—"}</td>}
                    {visibleCols.includes("nameAr") && (
                      <td className="p-2 font-bold text-slate-900">
                        <div className="flex items-center gap-1.5">
                          <span>{line.item.nameAr}</span>
                          {showCosts && (
                            <span
                              title={`متوسط التكلفة: ${fmtCurrency(line.item.weightedAvgCost)}`}
                              className="text-slate-400 hover:text-blue-700 cursor-help"
                            >
                              <Info className="w-3.5 h-3.5" />
                            </span>
                          )}
                        </div>
                      </td>
                    )}
                    {visibleCols.includes("unitName") && <td className="p-2 text-slate-600">{line.item.unitName}</td>}
                    {visibleCols.includes("availableQty") && (
                      <td className="p-2 font-bold text-emerald-700">{fmtQty(line.item.quantity)}</td>
                    )}
                    {visibleCols.includes("quantity") && (
                      <td className="p-1.5">
                        <input
                          id={`qty-${line.rowKey}`}
                          type="number"
                          min="0.001"
                          step="any"
                          value={line.quantity}
                          onChange={(e) => {
                            const val = Math.max(0.001, Number(e.target.value));
                            setCart((prev) => prev.map((r) => (r.rowKey === line.rowKey ? { ...r, quantity: val } : r)));
                          }}
                          className="w-20 rounded-lg border border-slate-300 px-2 py-1 text-center font-bold bg-white"
                        />
                      </td>
                    )}
                    {visibleCols.includes("unitPrice") && (
                      <td className="p-1.5">
                        <input
                          id={`price-${line.rowKey}`}
                          type="number"
                          min="0"
                          step="any"
                          readOnly={priceReadonly}
                          value={line.unitPrice}
                          onChange={(e) => {
                            const val = Math.max(0, Number(e.target.value));
                            setCart((prev) => prev.map((r) => (r.rowKey === line.rowKey ? { ...r, unitPrice: val } : r)));
                          }}
                          className={`w-24 rounded-lg border border-slate-300 px-2 py-1 text-center font-bold ${
                            priceReadonly ? "bg-slate-100 text-slate-500" : "bg-white"
                          }`}
                        />
                      </td>
                    )}
                    {visibleCols.includes("itemDiscount") && (
                      <td className="p-2 text-rose-600 font-semibold">{fmtCurrency(compLine?.itemDiscountAmount ?? 0)}</td>
                    )}
                    {visibleCols.includes("lineSubtotal") && (
                      <td className="p-2 font-bold">{fmtCurrency(compLine?.lineSubtotal ?? 0)}</td>
                    )}
                    {visibleCols.includes("lineFinal") && (
                      <td className="p-2 font-extrabold text-blue-800">{fmtCurrency(compLine?.lineFinal ?? 0)}</td>
                    )}
                    {showCosts && visibleCols.includes("unitCost") && (
                      <td className="p-2 text-slate-500">{fmtCurrency(line.item.weightedAvgCost)}</td>
                    )}
                    {showCosts && visibleCols.includes("lineProfit") && (
                      <td className="p-2 font-bold text-emerald-700">{fmtCurrency(compLine?.lineProfit ?? 0)}</td>
                    )}
                    <td className="p-1.5 text-center">
                      <div className="flex items-center justify-center gap-1">
                        <button
                          type="button"
                          onClick={() => setInquiryItem(line.item)}
                          title="استعلام عن الصنف"
                          className="p-1.5 rounded-lg text-sky-700 hover:bg-sky-50"
                        >
                          <Info className="w-3.5 h-3.5" />
                        </button>
                        {isFlag("pos_item_discount") && (
                          <button
                            type="button"
                            onClick={() => setLineMoreModal(line)}
                            title="المزيد (خصم على مستوى الصنف)"
                            className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-[11px] font-bold"
                          >
                            المزيد
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setCart((prev) => prev.filter((r) => r.rowKey !== line.rowKey))}
                          title="حذف (F8)"
                          className="p-1.5 rounded-lg text-red-600 hover:bg-red-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Invoice Summary, Discounts, Extra Charges, Profit Indicator, and Save Buttons */}
      <div className="no-print grid grid-cols-1 lg:grid-cols-12 gap-3">
        <div className="lg:col-span-7 bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-3 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* Invoice Discount */}
            <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 space-y-2">
              <div className="flex items-center justify-between font-bold text-slate-700">
                <span>الخصم على الفاتورة</span>
                {maxDiscountPct() < 100 && <span className="text-[10px] text-amber-700">الحد الأقصى: {maxDiscountPct()}%</span>}
              </div>
              <div className="flex gap-1.5">
                <select
                  value={discountType}
                  onChange={(e) => setDiscountType(e.target.value as "fixed" | "percent")}
                  className="rounded-lg border border-slate-300 px-2 py-1.5 font-bold bg-white"
                >
                  <option value="fixed">قيمة</option>
                  <option value="percent">نسبة %</option>
                </select>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={discountValue}
                  onChange={(e) => setDiscountValue(Math.max(0, Number(e.target.value)))}
                  className="flex-1 rounded-lg border border-slate-300 px-2.5 py-1.5 font-bold bg-white"
                />
                {isFlag("pos_rounding_discount") && (
                  <button
                    type="button"
                    onClick={() => {
                      const preRound = computed.subtotal - computed.discountAmount + computed.extraChargeAmount;
                      const frac = round2(preRound - Math.floor(preRound));
                      setRoundingDiscount(frac);
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-amber-100 text-amber-900 font-bold hover:bg-amber-200 whitespace-nowrap"
                    title="خصم الفكة (تقريب لأقرب رقم صحيح)"
                  >
                    خصم الفكة
                  </button>
                )}
              </div>
            </div>

            {/* Extra Charge (Delivery / Shipping) */}
            {isFlag("pos_invoice_extra") && (
              <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 space-y-2">
                <div className="font-bold text-slate-700">الإضافة على الفاتورة (مثل خدمة توصيل / شحن)</div>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={extraChargeName}
                    onChange={(e) => setExtraChargeName(e.target.value)}
                    placeholder="نوع الإضافة"
                    className="w-28 rounded-lg border border-slate-300 px-2 py-1.5 bg-white"
                  />
                  <select
                    value={extraChargeType}
                    onChange={(e) => setExtraChargeType(e.target.value as "fixed" | "percent")}
                    className="rounded-lg border border-slate-300 px-2 py-1.5 font-bold bg-white"
                  >
                    <option value="fixed">قيمة</option>
                    <option value="percent">%</option>
                  </select>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={extraChargeValue}
                    onChange={(e) => setExtraChargeValue(Math.max(0, Number(e.target.value)))}
                    className="flex-1 rounded-lg border border-slate-300 px-2.5 py-1.5 font-bold bg-white"
                  />
                </div>
              </div>
            )}
          </div>

          {statusMsg && (
            <div
              className={`px-3 py-2.5 rounded-xl font-bold text-xs ${
                statusMsg.type === "ok"
                  ? "bg-emerald-50 border border-emerald-200 text-emerald-800"
                  : "bg-red-50 border border-red-200 text-red-800"
              }`}
            >
              {statusMsg.text}
            </div>
          )}
        </div>

        {/* Totals & Save Box */}
        <div className="lg:col-span-5 bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-3">
          <div className="space-y-1.5 text-xs">
            <div className="flex justify-between text-slate-600">
              <span>إجمالي الأصناف (قبل الخصم والإضافة):</span>
              <span className="font-bold">{fmtCurrency(computed.subtotal)}</span>
            </div>
            {(computed.discountAmount > 0 || computed.roundingDiscount > 0) && (
              <div className="flex justify-between text-rose-600">
                <span>إجمالي الخصم {computed.roundingDiscount > 0 ? "(شامل الفكة)" : ""}:</span>
                <span className="font-bold">- {fmtCurrency(computed.discountAmount + computed.roundingDiscount)}</span>
              </div>
            )}
            {computed.extraChargeAmount > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>الإضافة ({extraChargeName || "إضافة"}):</span>
                <span className="font-bold">+ {fmtCurrency(computed.extraChargeAmount)}</span>
              </div>
            )}
            {computed.taxAmount > 0 && (
              <div className="flex justify-between text-slate-600">
                <span>الضريبة ({taxRate}%):</span>
                <span className="font-bold">{fmtCurrency(computed.taxAmount)}</span>
              </div>
            )}
            <div className="flex justify-between items-center border-t pt-2 text-base font-extrabold text-blue-900">
              <span>النهائي المطلوب:</span>
              <span className="text-xl">{fmtCurrency(computed.total)}</span>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => handleSaveClick(false)}
              className="flex-1 py-2.5 px-4 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold text-sm flex items-center justify-center gap-1.5 shadow disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              <span>حفظ (Ctrl+S)</span>
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => handleSaveClick(true)}
              className="py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center gap-1 disabled:opacity-50"
            >
              <FileCheck2 className="w-4 h-4" />
              <span>حفظ وجديد</span>
            </button>
            {savedInvoiceResult && (
              <button
                type="button"
                onClick={() => window.print()}
                className="py-2.5 px-3 rounded-xl bg-slate-800 hover:bg-slate-900 text-white font-bold text-xs flex items-center gap-1"
              >
                <Printer className="w-4 h-4" />
                <span>طباعة</span>
              </button>
            )}
          </div>

          {/* Video 2: Hidden/Hover Live Profit Box */}
          {canSeeProfit && mode === "sale" && (
            <div
              onMouseEnter={() => setHoverProfitVisible(true)}
              onMouseLeave={() => setHoverProfitVisible(false)}
              onClick={() => setHoverProfitVisible((v) => !v)}
              className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 text-[11px] flex items-center justify-between cursor-pointer select-none"
            >
              <span className="font-bold text-slate-500 flex items-center gap-1">
                <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
                ربحية الفاتورة (مرر أو اضغط):
              </span>
              <span className="font-extrabold text-emerald-700">
                {hoverProfitVisible ? fmtCurrency(computed.grossProfit) : "••••••"}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Recent Invoices Table (especially useful for Quotes -> Convert to Sale & Delete) */}
      <div className="no-print bg-white rounded-2xl border border-slate-200 shadow-xs p-4 space-y-2">
        <h3 className="text-sm font-extrabold text-slate-800">أحدث الحركات ({modeLabels[mode].title})</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-right">
            <thead className="bg-slate-50 border-b text-slate-600 font-bold">
              <tr>
                <th className="p-2">رقم</th>
                <th className="p-2">التاريخ</th>
                <th className="p-2">الحساب</th>
                <th className="p-2">السداد</th>
                <th className="p-2">النهائي</th>
                <th className="p-2 text-center">إجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {recentInvoices.slice(0, 15).map((inv) => (
                <tr key={String(inv.id)} className="hover:bg-slate-50">
                  <td className="p-2 font-bold">#{String(inv.invoiceNumber)}</td>
                  <td className="p-2">{fmtDateTime(String(inv.invoiceDate))}</td>
                  <td className="p-2">{String(inv.accountName)}</td>
                  <td className="p-2">{inv.paymentMode === "cash" ? "نقدي" : inv.paymentMode === "credit" ? "آجل" : "جزئي"}</td>
                  <td className="p-2 font-extrabold text-blue-800">{fmtCurrency(Number(inv.total))}</td>
                  <td className="p-2 text-center flex items-center justify-center gap-1.5">
                    {mode === "quote" && (
                      <>
                        <button
                          onClick={() => convertQuoteToSale(inv)}
                          className="px-2 py-1 rounded-lg bg-emerald-50 text-emerald-700 font-bold hover:bg-emerald-100"
                        >
                          سجل فاتورة بيع
                        </button>
                        {Boolean(inv.isReserved) && (
                          <button
                            onClick={async () => {
                              await fetch("/api/invoices", {
                                method: "PATCH",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({ action: "cancel_reserve", invoiceId: inv.id }),
                              });
                              await refreshSessionAndData(true);
                              await loadRecentInvoices();
                            }}
                            className="px-2 py-1 rounded-lg bg-amber-50 text-amber-800 font-bold"
                          >
                            إلغاء الحجز
                          </button>
                        )}
                      </>
                    )}
                    <button
                      onClick={async () => {
                        if (!confirm("هل أنت متأكد من حذف هذه الفاتورة وعكس تأثيرها؟")) return;
                        const r = await fetch(`/api/invoices?id=${inv.id}`, { method: "DELETE" });
                        if (r.ok) {
                          await refreshSessionAndData(true);
                          await loadRecentInvoices();
                        }
                      }}
                      className="p-1 text-red-600 hover:bg-red-50 rounded"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Item Inquiry Modal (Video 2) */}
      {inquiryItem && (
        <div className="no-print fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl max-w-md w-full p-5 space-y-3 text-xs">
            <div className="flex justify-between items-center border-b pb-2">
              <h3 className="font-bold text-sm">استعلام سريع عن الصنف</h3>
              <button onClick={() => setInquiryItem(null)}><X className="w-4 h-4" /></button>
            </div>
            <p className="font-extrabold text-base text-slate-900">{inquiryItem.nameAr}</p>
            <div className="grid grid-cols-2 gap-2 bg-slate-50 p-3 rounded-xl">
              <div>الكمية المتاحة: <strong className="text-emerald-700">{fmtQty(inquiryItem.quantity)}</strong></div>
              <div>المحجوز: <strong className="text-amber-700">{fmtQty(inquiryItem.reservedQuantity)}</strong></div>
              <div>سعر البيع: <strong>{fmtCurrency(inquiryItem.defaultSellPrice)}</strong></div>
              {showCosts && <div>متوسط التكلفة: <strong>{fmtCurrency(inquiryItem.weightedAvgCost)}</strong></div>}
            </div>
            <div className="flex justify-end gap-2">
              <Link href={`/items/${inquiryItem.id}`} className="px-3 py-2 rounded-xl bg-blue-700 text-white font-bold">
                فتح صفحة ذكاء المنتج وحركة الصنف
              </Link>
              <button onClick={() => setInquiryItem(null)} className="px-3 py-2 rounded-xl bg-slate-100 font-bold">إغلاق</button>
            </div>
          </div>
        </div>
      )}

      {/* Line More Discount Modal (Video 2) */}
      {lineMoreModal && (
        <div className="no-print fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl max-w-sm w-full p-5 space-y-3 text-xs">
            <div className="flex justify-between items-center border-b pb-2">
              <h3 className="font-bold text-sm flex items-center gap-1"><Percent className="w-4 h-4" /> خصم على مستوى الصنف</h3>
              <button onClick={() => setLineMoreModal(null)}><X className="w-4 h-4" /></button>
            </div>
            <p className="font-bold text-slate-800">{lineMoreModal.item.nameAr}</p>
            <div className="flex gap-2">
              <select
                value={lineMoreModal.itemDiscountType}
                onChange={(e) => setLineMoreModal({ ...lineMoreModal, itemDiscountType: e.target.value as "fixed" | "percent" })}
                className="rounded-xl border border-slate-300 px-2.5 py-2 font-bold"
              >
                <option value="fixed">قيمة</option>
                <option value="percent">نسبة %</option>
              </select>
              <input
                type="number"
                min="0"
                step="any"
                value={lineMoreModal.itemDiscountValue}
                onChange={(e) => setLineMoreModal({ ...lineMoreModal, itemDiscountValue: Math.max(0, Number(e.target.value)) })}
                className="flex-1 rounded-xl border border-slate-300 px-3 py-2 font-bold"
              />
            </div>
            <button
              onClick={() => {
                setCart((prev) => prev.map((r) => (r.rowKey === lineMoreModal.rowKey ? lineMoreModal : r)));
                setLineMoreModal(null);
              }}
              className="w-full py-2 rounded-xl bg-blue-700 text-white font-bold"
            >
              تطبيق الخصم
            </button>
          </div>
        </div>
      )}

      {/* Credit Partial Payment Prompt (Video 18 & 21) */}
      {partialPayModalOpen && (
        <div className="no-print fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl max-w-sm w-full p-5 space-y-4 text-xs">
            <h3 className="font-extrabold text-sm text-slate-900">
              {mode === "purchase" ? "هل سددت للمورد دفعة من حساب الفاتورة؟" : "هل دفع العميل دفعة من حساب الفاتورة؟"}
            </h3>
            <p className="text-slate-600">
              إجمالي الفاتورة: <strong>{fmtCurrency(computed.total)}</strong>
            </p>
            <div>
              <label className="block font-bold mb-1">المبلغ المدفوع مقدماً (اتركه 0 للآجل بالكامل)</label>
              <input
                type="number"
                min="0"
                step="any"
                value={partialPaidAmount}
                onChange={(e) => setPartialPaidAmount(Math.max(0, Number(e.target.value)))}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 font-bold"
              />
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => {
                  setPartialPayModalOpen(false);
                  void submitInvoice(partialPaidAmount > 0 ? "partial" : "credit", partialPaidAmount);
                }}
                className="flex-1 py-2.5 rounded-xl bg-blue-700 text-white font-bold"
              >
                نعم / حفظ بالدفعة
              </button>
              <button
                onClick={() => {
                  setPartialPayModalOpen(false);
                  void submitInvoice("credit", 0);
                }}
                className="flex-1 py-2.5 rounded-xl bg-slate-100 text-slate-800 font-bold"
              >
                لا (آجل بالكامل)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quick Account Modal */}
      {quickAccModal && (
        <div className="no-print fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form onSubmit={handleQuickCreateAccount} className="bg-white rounded-2xl shadow-xl max-w-sm w-full p-5 space-y-3 text-xs">
            <div className="flex justify-between items-center border-b pb-2">
              <h3 className="font-bold text-sm">إضافة حساب سريع</h3>
              <button type="button" onClick={() => setQuickAccModal(false)}><X className="w-4 h-4" /></button>
            </div>
            <input
              type="text"
              required
              value={quickAccName}
              onChange={(e) => setQuickAccName(e.target.value)}
              placeholder="اسم العميل / المورد"
              className="w-full rounded-xl border border-slate-300 px-3 py-2"
            />
            <input
              type="text"
              value={quickAccPhone}
              onChange={(e) => setQuickAccPhone(e.target.value)}
              placeholder="رقم الهاتف"
              className="w-full rounded-xl border border-slate-300 px-3 py-2"
            />
            <button type="submit" className="w-full py-2.5 rounded-xl bg-blue-700 text-white font-bold">
              حفظ واختيار
            </button>
          </form>
        </div>
      )}

      {/* Quick Item Modal on Purchases (Video 12) */}
      {quickItemModal && (
        <div className="no-print fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form onSubmit={handleQuickCreateItem} className="bg-white rounded-2xl shadow-xl max-w-sm w-full p-5 space-y-3 text-xs">
            <div className="flex justify-between items-center border-b pb-2">
              <h3 className="font-bold text-sm">إنشاء صنف غير مسجل (بدون كمية افتتاحية)</h3>
              <button type="button" onClick={() => setQuickItemModal(false)}><X className="w-4 h-4" /></button>
            </div>
            <input
              type="text"
              required
              value={quickItemName}
              onChange={(e) => setQuickItemName(e.target.value)}
              placeholder="اسم الصنف الجديد"
              className="w-full rounded-xl border border-slate-300 px-3 py-2"
            />
            <div>
              <label className="block font-bold mb-1">سعر البيع الافتراضي</label>
              <input
                type="number"
                min="0"
                step="any"
                value={quickItemSell}
                onChange={(e) => setQuickItemSell(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-300 px-3 py-2"
              />
            </div>
            <button type="submit" className="w-full py-2.5 rounded-xl bg-emerald-600 text-white font-bold">
              حفظ الصنف
            </button>
          </form>
        </div>
      )}

      {/* Return from Invoice Modal (Video 14 & 19) */}
      {returnFromInvModal && (
        <div className="no-print fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl max-w-2xl w-full p-5 space-y-3 text-xs max-h-[85vh] overflow-y-auto">
            <div className="flex justify-between items-center border-b pb-2">
              <h3 className="font-bold text-sm">مرتجع من فاتورة بيع</h3>
              <button onClick={() => setReturnFromInvModal(false)}><X className="w-4 h-4" /></button>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={invLookupQuery}
                onChange={(e) => setInvLookupQuery(e.target.value)}
                placeholder="ابحث برقم الفاتورة أو الملاحظات..."
                className="flex-1 rounded-xl border border-slate-300 px-3 py-2"
              />
              <button onClick={() => void searchInvoicesForReturn()} className="px-4 py-2 rounded-xl bg-blue-700 text-white font-bold">
                بحث
              </button>
            </div>
            <div className="max-h-40 overflow-y-auto border rounded-xl divide-y">
              {foundInvoices.map((inv) => (
                <button
                  key={String(inv.id)}
                  onClick={() => {
                    setPickedReturnInv(inv);
                    const initMap: Record<string, number> = {};
                    for (const l of (inv.lines as Array<Record<string, unknown>>) || []) {
                      initMap[String(l.id)] = Number(l.availableToReturn ?? l.quantity ?? 0);
                    }
                    setReturnLineQtys(initMap);
                  }}
                  className={`w-full px-3 py-2 text-right flex justify-between hover:bg-blue-50 ${
                    pickedReturnInv?.id === inv.id ? "bg-blue-50 font-bold" : ""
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
                  <div key={String(l.id)} className="flex items-center justify-between gap-2 bg-slate-50 px-3 py-2 rounded-xl">
                    <span>{String(l.itemName)} (المباع: {String(l.quantity)} | المتاح للارتجاع: {String(l.availableToReturn)})</span>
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
                      className="w-20 rounded-lg border border-slate-300 px-2 py-1 text-center font-bold bg-white"
                    />
                  </div>
                ))}
                <button
                  onClick={applyReturnFromPickedInvoice}
                  className="w-full py-2.5 rounded-xl bg-rose-600 text-white font-bold"
                >
                  تأكيد الأصناف المختارة للمرتجع
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Print Receipt View (80mm Thermal / A4) */}
      {savedInvoiceResult && (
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
    </div>
  );
}
