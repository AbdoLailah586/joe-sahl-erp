import test from "node:test";
import assert from "node:assert/strict";
import {
  round2,
  round4,
  computeWeightedAvgCost,
  computeInvoiceTotals,
  simulatePromoOffer,
} from "../src/lib/accounting.ts";
import { encodeCode128Bars, buildBarcodeSvgString } from "../src/lib/barcode.ts";
import { formatCurrency, formatQuantity, toDigitLocale } from "../src/lib/format.ts";
import {
  canAccessPage,
  canAccessTab,
  canPerformAction,
  getMaxDiscountPct,
  canViewCosts,
  getHiddenColumns,
  stripRestrictedColumns,
  isWarehouseAllowed,
  isTreasuryAllowed,
  canEditAnyItemField,
} from "../src/lib/rbac.ts";
import { ROLE_PRESETS, FEATURE_FLAGS_CATALOG } from "../src/lib/constants.ts";
import { applyQueuedDeltasToBootstrap, isOfflineNetworkError } from "../src/lib/offline-queue.ts";

test("Weighted Average Cost (Video 13) computes accurately and ignores non-positive additions", () => {
  const initial = computeWeightedAvgCost({
    currentQty: 0,
    currentAvgCost: 0,
    addedQty: 100,
    addedNetUnitCost: 10,
  });
  assert.equal(initial, 10);

  // After selling 80 units -> remaining 20 @ 10; buy 30 @ 20 => (200 + 600) / 50 = 16
  const updated = computeWeightedAvgCost({
    currentQty: 20,
    currentAvgCost: 10,
    addedQty: 30,
    addedNetUnitCost: 20,
  });
  assert.equal(updated, 16);

  // Sales (addedQty <= 0) must not alter WAC
  const unchanged = computeWeightedAvgCost({
    currentQty: 50,
    currentAvgCost: 16.1234,
    addedQty: 0,
    addedNetUnitCost: 99,
  });
  assert.equal(unchanged, round4(16.1234));
});

test("computeInvoiceTotals handles item/invoice discounts, rounding, extra charge, tax & profit allocation", () => {
  const res = computeInvoiceTotals({
    lines: [
      { itemId: "a", quantity: 2, unitPrice: 100, itemDiscountType: "fixed", itemDiscountValue: 20, unitCostSnapshot: 60 },
      { itemId: "b", quantity: 1, unitPrice: 200, itemDiscountType: "percent", itemDiscountValue: 10, unitCostSnapshot: 110 },
    ],
    discountType: "percent",
    discountValue: 10,
    roundingDiscount: 4,
    extraChargeType: "fixed",
    extraChargeValue: 20,
    taxRatePct: 14,
  });

  // Line A: 200 - 20 = 180; Line B: 200 - 20 = 180 => subtotal = 360
  assert.equal(res.subtotal, 360);
  // Invoice discount = 10% of 360 = 36; roundingDiscount = 4 => netInvDisc = 40; extra = 20 => preTaxTotal = 340
  assert.equal(res.discountAmount, 36);
  assert.equal(res.extraChargeAmount, 20);
  assert.equal(res.taxAmount, round2(340 * 0.14)); // 47.6
  assert.equal(res.total, 387.6);
  assert.equal(res.totalCost, 230); // (2*60) + (1*110)
  assert.equal(res.grossProfit, 110); // preTaxTotal 340 - totalCost 230

  const sumLineFinals = round2(res.lines.reduce((s, l) => s + l.lineFinal, 0));
  assert.equal(sumLineFinals, 340);
});

test("simulatePromoOffer matches Voice 1 break-even logic and detects loss risk", () => {
  // Bought 100 units costing 1000. Sold 20 for 1000 -> capital recovered 100%
  const recovered = simulatePromoOffer({
    totalBatchCost: 1000,
    revenueAlreadyCollected: 1000,
    remainingQty: 80,
    regularUnitPrice: 50,
    proposedDiscountPct: 50,
  });
  assert.equal(recovered.recoveryPct, 100);
  assert.equal(recovered.isBreakEvenReached, true);
  assert.equal(recovered.unrecoveredCapital, 0);
  assert.equal(recovered.minSafeUnitPrice, 0);
  assert.equal(recovered.promoUnitPrice, 25);
  assert.equal(recovered.projectedPromoRevenue, 2000);
  assert.equal(recovered.isLossFree, true);

  // Overhead loaded case with too steep a discount -> warns loss
  const risky = simulatePromoOffer({
    totalBatchCost: 1000,
    allocatedOverheadCost: 200,
    revenueAlreadyCollected: 400,
    remainingQty: 80,
    regularUnitPrice: 15,
    proposedDiscountPct: 50, // promo price 7.5 => 80 * 7.5 = 600 < 800 unrecovered
  });
  assert.equal(risky.totalCommitted, 1200);
  assert.equal(risky.unrecoveredCapital, 800);
  assert.equal(risky.minSafeUnitPrice, 10);
  assert.equal(risky.isLossFree, false);
  assert.equal(risky.netOutcomeAfterPromo, -200);
});

test("Code-128B Barcode generator emits deterministic valid SVG and escapes special chars", () => {
  const bars = encodeCode128Bars("JS-001");
  assert.ok(bars.length > 20);
  const svg = buildBarcodeSvgString("A&B<1>", 40);
  assert.ok(svg.startsWith("<svg "));
  assert.ok(svg.includes("A&amp;B&lt;1&gt;"));
  assert.ok(svg.includes("<rect "));
});

test("Arabic & English numeral formatting and currency/quantity decimals work cleanly", () => {
  assert.equal(toDigitLocale("2026-12-18 10:30", "ar"), "٢٠٢٦-١٢-١٨ ١٠:٣٠");
  assert.equal(formatCurrency(1250.5, { number_format: "en", show_currency_decimals: true }), "1,250.50 ج.م");
  assert.equal(formatCurrency(1250, { number_format: "en", show_currency_decimals: false }), "1,250 ج.م");
  assert.equal(formatCurrency(1250, { number_format: "ar", show_currency_decimals: false }), "١,٢٥٠ ج.م");
  assert.equal(formatQuantity(5, { number_format: "en", show_qty_decimals: false }), "5");
  assert.equal(formatQuantity(5, { number_format: "en", show_qty_decimals: true }), "5.000");
});

test("5-Layer Micro-RBAC enforces admin bypass, column stripping, tab filtering, discount caps & scopes", () => {
  const adminCtx = {
    realUser: { id: "u1", username: "admin", isFullAdmin: true },
    effectiveUser: { id: "u1", username: "admin", isFullAdmin: true },
    impersonatedFrom: null,
    permissions: {
      allowedPages: [],
      allowedTabs: {},
      actionPermissions: {},
      columnRules: {},
      dataScope: { warehouse_ids: [], treasury_ids: [] },
    },
  };
  assert.equal(canAccessPage(adminCtx, "settings"), true);
  assert.equal(canViewCosts(adminCtx), true);
  assert.equal(getMaxDiscountPct(adminCtx), 100);
  assert.equal(isWarehouseAllowed(adminCtx, "wh-web"), true);
  assert.equal(getHiddenColumns(adminCtx, "items").size, 0);

  const cashierCtx = {
    realUser: { id: "u2", username: "sheikh", isFullAdmin: false },
    effectiveUser: { id: "u2", username: "sheikh", isFullAdmin: false },
    impersonatedFrom: null,
    permissions: {
      allowedPages: ["dashboard", "pos", "items"],
      allowedTabs: { settings: ["user_prefs"] },
      actionPermissions: { "pos.create": true, "pos.max_discount_pct": 10, "items.view_cost": false },
      columnRules: { items: { hidden: ["wholesalePrice"] } },
      dataScope: { warehouse_ids: ["wh-main"], treasury_ids: ["tr-cash"] },
    },
  };

  assert.equal(canAccessPage(cashierCtx, "pos"), true);
  assert.equal(canAccessPage(cashierCtx, "settings"), false);
  assert.equal(canAccessTab(cashierCtx, "pos", "cart"), true);
  assert.equal(canAccessTab(cashierCtx, "settings", "user_prefs"), false);
  assert.equal(canPerformAction(cashierCtx, "pos.create"), true);
  assert.equal(canPerformAction(cashierCtx, "pos.delete"), false);
  assert.equal(getMaxDiscountPct(cashierCtx), 10);
  assert.equal(canViewCosts(cashierCtx), false);
  assert.equal(isWarehouseAllowed(cashierCtx, "wh-main"), true);
  assert.equal(isWarehouseAllowed(cashierCtx, "wh-web"), false);
  assert.equal(isTreasuryAllowed(cashierCtx, "tr-cash"), true);
  assert.equal(isTreasuryAllowed(cashierCtx, "tr-wallet"), false);

  const stripped = stripRestrictedColumns(cashierCtx, "items", [
    {
      id: "i1",
      nameAr: "شاحن أصلي",
      defaultSellPrice: 150,
      wholesalePrice: 130,
      weightedAvgCost: 85,
      lastPurchasePrice: 90,
      expectedProfit: 65,
    },
  ]);

  assert.equal(stripped[0].nameAr, "شاحن أصلي");
  assert.equal(stripped[0].defaultSellPrice, 150);
  assert.equal("wholesalePrice" in stripped[0], false);
  assert.equal("weightedAvgCost" in stripped[0], false);
  assert.equal("lastPurchasePrice" in stripped[0], false);
  assert.equal("expectedProfit" in stripped[0], false);
});

test("Granular item edit permissions (price, name, quantity, barcode) are Admin-only by default and toggleable", () => {
  const adminPreset = ROLE_PRESETS.full_admin.actionPermissions;
  assert.equal(adminPreset["items.edit_price"], true);
  assert.equal(adminPreset["items.edit_name"], true);
  assert.equal(adminPreset["items.edit_quantity"], true);
  assert.equal(adminPreset["items.edit_barcode"], true);

  for (const roleKey of ["cashier", "salesman_scan", "accountant", "warehouse"]) {
    const p = ROLE_PRESETS[roleKey].actionPermissions;
    assert.equal(Boolean(p["items.edit_price"]), false, roleKey);
    assert.equal(Boolean(p["items.edit_name"]), false, roleKey);
    assert.equal(Boolean(p["items.edit_quantity"]), false, roleKey);
    assert.equal(Boolean(p["items.edit_barcode"]), false, roleKey);
  }

  const priceOnlyUser = {
    realUser: { id: "u3", username: "priceman", isFullAdmin: false },
    effectiveUser: { id: "u3", username: "priceman", isFullAdmin: false },
    impersonatedFrom: null,
    permissions: {
      allowedPages: ["items"],
      allowedTabs: {},
      actionPermissions: { "items.edit": false, "items.edit_price": true },
      columnRules: {},
      dataScope: { warehouse_ids: "all", treasury_ids: "all" },
    },
  };
  assert.equal(canEditAnyItemField(priceOnlyUser), true);
  assert.equal(canPerformAction(priceOnlyUser, "items.edit_price"), true);
  assert.equal(canPerformAction(priceOnlyUser, "items.edit_name"), false);
  assert.equal(canPerformAction(priceOnlyUser, "items.edit_quantity"), false);
  assert.equal(canPerformAction(priceOnlyUser, "items.edit_barcode"), false);
});

test("Offline PWA: applyQueuedDeltasToBootstrap updates stock deltas without negative quantities", () => {
  const bootstrap = {
    catalogEpoch: 1,
    cachedAt: 1000,
    items: [
      {
        id: "item-1",
        itemNumber: 1,
        code: "P1",
        barcode: "111",
        nameAr: "منتج 1",
        nameEn: "Item 1",
        categoryId: null,
        categoryName: "عام",
        unitId: null,
        unitName: "قطعة",
        defaultSellPrice: 100,
        minSellPrice: 80,
        defaultDiscountPct: 0,
        quantity: 5,
        reservedQuantity: 0,
        tierPrices: {},
        joeStoreProductId: null,
        isActive: true,
      },
      {
        id: "item-2",
        itemNumber: 2,
        code: "P2",
        barcode: "222",
        nameAr: "منتج 2",
        nameEn: "Item 2",
        categoryId: null,
        categoryName: "عام",
        unitId: null,
        unitName: "قطعة",
        defaultSellPrice: 50,
        minSellPrice: 40,
        defaultDiscountPct: 0,
        quantity: 2,
        reservedQuantity: 0,
        tierPrices: {},
        joeStoreProductId: null,
        isActive: true,
      },
    ],
    accounts: [],
    categories: [],
    warehouses: [],
    treasuries: [],
    priceTiers: [],
    units: [],
  };

  const adjusted = applyQueuedDeltasToBootstrap(bootstrap, [
    {
      clientOpId: "op-sale-1",
      kind: "invoice",
      endpoint: "/api/invoices",
      payload: {},
      localReceiptNumber: "OFF-1",
      summaryAr: "بيع",
      stockDeltas: [
        { itemId: "item-1", qtyDelta: -3 },
        { itemId: "item-2", qtyDelta: -10 }, // clamps to 0
      ],
      createdAt: "2026-12-18T00:00:00.000Z",
      status: "pending",
      attempts: 0,
      lastError: "",
    },
    {
      clientOpId: "op-return-1",
      kind: "invoice",
      endpoint: "/api/invoices",
      payload: {},
      localReceiptNumber: "OFF-2",
      summaryAr: "مرتجع",
      stockDeltas: [{ itemId: "item-1", qtyDelta: 1 }],
      createdAt: "2026-12-18T00:01:00.000Z",
      status: "pending",
      attempts: 0,
      lastError: "",
    },
  ]);

  assert.equal(adjusted.items[0].quantity, 3); // 5 - 3 + 1
  assert.equal(adjusted.items[1].quantity, 0); // clamped >= 0
  assert.equal(bootstrap.items[0].quantity, 5); // immutable copy
});

test("Offline PWA: isOfflineNetworkError and offline_pos_mode flag behave as expected", () => {
  assert.equal(isOfflineNetworkError(new TypeError("Failed to fetch")), true);
  assert.equal(isOfflineNetworkError(new Error("net::ERR_INTERNET_DISCONNECTED")), true);
  assert.equal(isOfflineNetworkError(new Error("HTTP 400 validation failed")), false);

  const offlineFlag = FEATURE_FLAGS_CATALOG.find((f) => f.key === "offline_pos_mode");
  assert.ok(offlineFlag, "offline_pos_mode must exist in FEATURE_FLAGS_CATALOG");
  assert.equal(offlineFlag.defaultEnabled, true);
});
