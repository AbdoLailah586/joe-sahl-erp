import {
  pgTable,
  serial,
  text,
  varchar,
  integer,
  numeric,
  boolean,
  timestamp,
  jsonb,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export interface UserSettingsJson {
  number_format: "en" | "ar" | "system";
  show_currency_decimals: boolean;
  show_qty_decimals: boolean;
  sound_enabled: boolean;
  auto_lock_minutes: number;
  default_view_mode: "compact_table" | "comfortable_table" | "cards" | "split" | "kanban";
}

export interface UserColumnRule {
  hidden: string[];
  readonly: string[];
}

export interface UserDataScope {
  warehouse_ids: string[] | "all";
  treasury_ids: string[] | "all";
  category_ids: string[] | "all";
  today_invoices_only: boolean;
  own_shift_only: boolean;
  scan_only_mode: boolean;
  enforce_ip_allowlist: boolean;
}

export const users = pgTable(
  "users",
  {
    id: varchar("id", { length: 64 }).primaryKey(),
    username: varchar("username", { length: 80 }).notNull(),
    displayName: varchar("display_name", { length: 140 }).notNull(),
    passwordHash: text("password_hash").notNull(),
    pinCode: varchar("pin_code", { length: 16 }),
    roleTemplate: varchar("role_template", { length: 40 }).notNull().default("cashier"),
    isFullAdmin: boolean("is_full_admin").notNull().default(false),
    isActive: boolean("is_active").notNull().default(true),
    allowedIps: jsonb("allowed_ips").$type<string[]>().notNull().default([]),
    userSettings: jsonb("user_settings")
      .$type<UserSettingsJson>()
      .notNull()
      .default({
        number_format: "en",
        show_currency_decimals: true,
        show_qty_decimals: false,
        sound_enabled: true,
        auto_lock_minutes: 0,
        default_view_mode: "compact_table",
      }),
    commissionEnabled: boolean("commission_enabled").notNull().default(false),
    commissionType: varchar("commission_type", { length: 32 }).notNull().default("percentage_sales"),
    commissionRate: numeric("commission_rate", { precision: 10, scale: 4 }).notNull().default("0"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("idx_users_username").on(t.username)]
);

export const userPermissions = pgTable("user_permissions", {
  userId: varchar("user_id", { length: 64 })
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  allowedPages: jsonb("allowed_pages").$type<string[]>().notNull().default([]),
  allowedTabs: jsonb("allowed_tabs").$type<Record<string, string[]>>().notNull().default({}),
  columnRules: jsonb("column_rules").$type<Record<string, UserColumnRule>>().notNull().default({}),
  actionPermissions: jsonb("action_permissions")
    .$type<Record<string, boolean | number>>()
    .notNull()
    .default({}),
  dataScope: jsonb("data_scope")
    .$type<UserDataScope>()
    .notNull()
    .default({
      warehouse_ids: "all",
      treasury_ids: "all",
      category_ids: "all",
      today_invoices_only: false,
      own_shift_only: false,
      scan_only_mode: false,
      enforce_ip_allowlist: false,
    }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const userSessions = pgTable(
  "user_sessions",
  {
    tokenHash: varchar("token_hash", { length: 128 }).primaryKey(),
    userId: varchar("user_id", { length: 64 })
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    impersonatingUserId: varchar("impersonating_user_id", { length: 64 }),
    ipAddress: varchar("ip_address", { length: 80 }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    lastActiveAt: timestamp("last_active_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_sessions_expires").on(t.expiresAt)]
);

export const appSettings = pgTable("app_settings", {
  id: varchar("id", { length: 32 }).primaryKey().default("main"),
  businessName: varchar("business_name", { length: 160 }).notNull().default("جو ستور - نظام إدارة المخازن والمبيعات"),
  businessPhone: varchar("business_phone", { length: 80 }).notNull().default(""),
  businessAddress: text("business_address").notNull().default(""),
  taxNumber: varchar("tax_number", { length: 64 }).notNull().default(""),
  receiptFooter: text("receipt_footer").notNull().default("شكراً لتعاملكم معنا - البضاعة المباعة ترد وتستبدل خلال 14 يوماً بالفاتورة"),
  currencySymbol: varchar("currency_symbol", { length: 16 }).notNull().default("ج.م"),
  taxEnabled: boolean("tax_enabled").notNull().default(false),
  defaultTaxRate: numeric("default_tax_rate", { precision: 6, scale: 2 }).notNull().default("14"),
  printerWidth: varchar("printer_width", { length: 16 }).notNull().default("80mm"),
  joeStoreSyncEnabled: boolean("joe_store_sync_enabled").notNull().default(true),
  joeStoreHideWhenZero: boolean("joe_store_hide_when_zero").notNull().default(true),
  joeStoreSafetyBuffer: integer("joe_store_safety_buffer").notNull().default(0),
  joeStoreSyncPrices: boolean("joe_store_sync_prices").notNull().default(false),
  autoBackupEnabled: boolean("auto_backup_enabled").notNull().default(true),
  sahlConfig: jsonb("sahl_config").$type<Record<string, unknown>>().notNull().default({}),
  catalogEpoch: integer("catalog_epoch").notNull().default(1),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const featureFlags = pgTable("feature_flags", {
  key: varchar("key", { length: 80 }).primaryKey(),
  labelAr: varchar("label_ar", { length: 160 }).notNull(),
  category: varchar("category", { length: 48 }).notNull(),
  descriptionAr: text("description_ar").notNull().default(""),
  isEnabled: boolean("is_enabled").notNull().default(true),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const savedViews = pgTable(
  "saved_views",
  {
    id: varchar("id", { length: 64 }).primaryKey(),
    userId: varchar("user_id", { length: 64 }),
    screenKey: varchar("screen_key", { length: 48 }).notNull(),
    name: varchar("name", { length: 120 }).notNull(),
    viewMode: varchar("view_mode", { length: 32 }).notNull().default("compact_table"),
    visibleColumns: jsonb("visible_columns").$type<string[]>().notNull().default([]),
    columnOrder: jsonb("column_order").$type<string[]>().notNull().default([]),
    columnWidths: jsonb("column_widths").$type<Record<string, number>>().notNull().default({}),
    hiddenWidgets: jsonb("hidden_widgets").$type<string[]>().notNull().default([]),
    filters: jsonb("filters").$type<Record<string, unknown>>().notNull().default({}),
    isDefault: boolean("is_default").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_saved_views_screen").on(t.screenKey, t.userId)]
);

export const warehouses = pgTable("warehouses", {
  id: varchar("id", { length: 64 }).primaryKey(),
  name: varchar("name", { length: 120 }).notNull(),
  location: varchar("location", { length: 160 }).notNull().default(""),
  isDefault: boolean("is_default").notNull().default(false),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const treasuries = pgTable("treasuries", {
  id: varchar("id", { length: 64 }).primaryKey(),
  name: varchar("name", { length: 120 }).notNull(),
  treasuryType: varchar("treasury_type", { length: 32 }).notNull().default("cash"),
  isDefault: boolean("is_default").notNull().default(false),
  isActive: boolean("is_active").notNull().default(true),
  openingBalance: numeric("opening_balance", { precision: 14, scale: 2 }).notNull().default("0"),
  currentBalance: numeric("current_balance", { precision: 14, scale: 2 }).notNull().default("0"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const priceTiers = pgTable("price_tiers", {
  id: varchar("id", { length: 64 }).primaryKey(),
  code: varchar("code", { length: 40 }).notNull(),
  nameAr: varchar("name_ar", { length: 80 }).notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  isActive: boolean("is_active").notNull().default(true),
});

export const categories = pgTable("categories", {
  id: varchar("id", { length: 64 }).primaryKey(),
  nameAr: varchar("name_ar", { length: 120 }).notNull(),
  parentId: varchar("parent_id", { length: 64 }),
  codePrefix: varchar("code_prefix", { length: 16 }).notNull().default("CAT"),
  sortOrder: integer("sort_order").notNull().default(0),
  isActive: boolean("is_active").notNull().default(true),
});

export const units = pgTable("units", {
  id: varchar("id", { length: 64 }).primaryKey(),
  nameAr: varchar("name_ar", { length: 64 }).notNull(),
  isActive: boolean("is_active").notNull().default(true),
});

export const items = pgTable(
  "items",
  {
    id: varchar("id", { length: 80 }).primaryKey(),
    itemNumber: serial("item_number").notNull(),
    code: varchar("code", { length: 80 }),
    barcode: varchar("barcode", { length: 80 }),
    nameAr: varchar("name_ar", { length: 240 }).notNull(),
    nameEn: varchar("name_en", { length: 240 }).notNull().default(""),
    categoryId: varchar("category_id", { length: 64 }).references(() => categories.id, { onDelete: "set null" }),
    unitId: varchar("unit_id", { length: 64 }).references(() => units.id, { onDelete: "set null" }),
    brand: varchar("brand", { length: 80 }).notNull().default(""),
    specsText: text("specs_text").notNull().default(""),
    imageUrl: text("image_url").notNull().default(""),
    joeStoreProductId: varchar("joe_store_product_id", { length: 120 }),
    openingQty: numeric("opening_qty", { precision: 14, scale: 3 }).notNull().default("0"),
    openingCost: numeric("opening_cost", { precision: 14, scale: 4 }).notNull().default("0"),
    openingDate: timestamp("opening_date", { withTimezone: true }),
    weightedAvgCost: numeric("weighted_avg_cost", { precision: 14, scale: 4 }).notNull().default("0"),
    lastPurchasePrice: numeric("last_purchase_price", { precision: 14, scale: 4 }).notNull().default("0"),
    lastPurchaseNetPrice: numeric("last_purchase_net_price", { precision: 14, scale: 4 }).notNull().default("0"),
    lastPurchaseAt: timestamp("last_purchase_at", { withTimezone: true }),
    defaultSellPrice: numeric("default_sell_price", { precision: 14, scale: 2 }).notNull().default("0"),
    minSellPrice: numeric("min_sell_price", { precision: 14, scale: 2 }).notNull().default("0"),
    defaultDiscountPct: numeric("default_discount_pct", { precision: 6, scale: 2 }).notNull().default("0"),
    reorderPoint: numeric("reorder_point", { precision: 14, scale: 3 }).notNull().default("3"),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("idx_items_barcode").on(t.barcode),
    index("idx_items_code").on(t.code),
    index("idx_items_joe_store_id").on(t.joeStoreProductId),
    index("idx_items_category").on(t.categoryId),
  ]
);

export const itemPrices = pgTable(
  "item_prices",
  {
    id: varchar("id", { length: 100 }).primaryKey(),
    itemId: varchar("item_id", { length: 80 })
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
    tierId: varchar("tier_id", { length: 64 })
      .notNull()
      .references(() => priceTiers.id, { onDelete: "cascade" }),
    price: numeric("price", { precision: 14, scale: 2 }).notNull().default("0"),
  },
  (t) => [uniqueIndex("idx_item_tier_unique").on(t.itemId, t.tierId)]
);

export const warehouseStock = pgTable(
  "warehouse_stock",
  {
    id: varchar("id", { length: 120 }).primaryKey(),
    warehouseId: varchar("warehouse_id", { length: 64 })
      .notNull()
      .references(() => warehouses.id, { onDelete: "cascade" }),
    itemId: varchar("item_id", { length: 80 })
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
    quantity: numeric("quantity", { precision: 14, scale: 3 }).notNull().default("0"),
    reservedQuantity: numeric("reserved_quantity", { precision: 14, scale: 3 }).notNull().default("0"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("idx_wh_item_unique").on(t.warehouseId, t.itemId)]
);

export const stockBatches = pgTable(
  "stock_batches",
  {
    id: varchar("id", { length: 80 }).primaryKey(),
    itemId: varchar("item_id", { length: 80 })
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
    warehouseId: varchar("warehouse_id", { length: 64 })
      .notNull()
      .references(() => warehouses.id, { onDelete: "cascade" }),
    sourceType: varchar("source_type", { length: 24 }).notNull(),
    sourceId: varchar("source_id", { length: 80 }),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
    initialQty: numeric("initial_qty", { precision: 14, scale: 3 }).notNull(),
    remainingQty: numeric("remaining_qty", { precision: 14, scale: 3 }).notNull(),
    soldQty: numeric("sold_qty", { precision: 14, scale: 3 }).notNull().default("0"),
    unitCost: numeric("unit_cost", { precision: 14, scale: 4 }).notNull(),
    totalCost: numeric("total_cost", { precision: 14, scale: 2 }).notNull(),
    revenueCollected: numeric("revenue_collected", { precision: 14, scale: 2 }).notNull().default("0"),
    breakEvenReachedAt: timestamp("break_even_reached_at", { withTimezone: true }),
    notes: text("notes").notNull().default(""),
  },
  (t) => [index("idx_batches_item_received").on(t.itemId, t.receivedAt)]
);

export const itemPriceHistory = pgTable(
  "item_price_history",
  {
    id: varchar("id", { length: 80 }).primaryKey(),
    itemId: varchar("item_id", { length: 80 })
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
    fieldChanged: varchar("field_changed", { length: 32 }).notNull(),
    oldValue: numeric("old_value", { precision: 14, scale: 4 }).notNull().default("0"),
    newValue: numeric("new_value", { precision: 14, scale: 4 }).notNull().default("0"),
    reason: varchar("reason", { length: 160 }).notNull().default(""),
    changedBy: varchar("changed_by", { length: 64 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_price_hist_item").on(t.itemId, t.createdAt)]
);

export const accounts = pgTable(
  "accounts",
  {
    id: varchar("id", { length: 64 }).primaryKey(),
    accountNumber: serial("account_number").notNull(),
    code: varchar("code", { length: 64 }),
    name: varchar("name", { length: 180 }).notNull(),
    accountType: varchar("account_type", { length: 24 }).notNull().default("customer"),
    classification: varchar("classification", { length: 80 }).notNull().default(""),
    phone: varchar("phone", { length: 64 }).notNull().default(""),
    email: varchar("email", { length: 160 }).notNull().default(""),
    address1: text("address1").notNull().default(""),
    address2: text("address2").notNull().default(""),
    taxNumber: varchar("tax_number", { length: 64 }).notNull().default(""),
    defaultPriceTierId: varchar("default_price_tier_id", { length: 64 }),
    openingBalance: numeric("opening_balance", { precision: 14, scale: 2 }).notNull().default("0"),
    openingDate: timestamp("opening_date", { withTimezone: true }),
    currentBalance: numeric("current_balance", { precision: 14, scale: 2 }).notNull().default("0"),
    notes: text("notes").notNull().default(""),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_accounts_type").on(t.accountType, t.isActive)]
);

export const shifts = pgTable(
  "shifts",
  {
    id: varchar("id", { length: 64 }).primaryKey(),
    shiftNumber: serial("shift_number").notNull(),
    userId: varchar("user_id", { length: 64 })
      .notNull()
      .references(() => users.id),
    treasuryId: varchar("treasury_id", { length: 64 })
      .notNull()
      .references(() => treasuries.id),
    openedAt: timestamp("opened_at", { withTimezone: true }).notNull().defaultNow(),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    openingCash: numeric("opening_cash", { precision: 14, scale: 2 }).notNull().default("0"),
    expectedCash: numeric("expected_cash", { precision: 14, scale: 2 }).notNull().default("0"),
    actualCash: numeric("actual_cash", { precision: 14, scale: 2 }),
    cashDiff: numeric("cash_diff", { precision: 14, scale: 2 }),
    status: varchar("status", { length: 16 }).notNull().default("open"),
    notes: text("notes").notNull().default(""),
  },
  (t) => [index("idx_shifts_user_status").on(t.userId, t.status)]
);

export const invoices = pgTable(
  "invoices",
  {
    id: varchar("id", { length: 64 }).primaryKey(),
    invoiceType: varchar("invoice_type", { length: 24 }).notNull(), // sale | sale_return | purchase | purchase_return | quote
    invoiceNumber: integer("invoice_number").notNull(),
    referenceNo: varchar("reference_no", { length: 80 }).notNull().default(""),
    originalInvoiceId: varchar("original_invoice_id", { length: 64 }),
    warehouseId: varchar("warehouse_id", { length: 64 })
      .notNull()
      .references(() => warehouses.id),
    treasuryId: varchar("treasury_id", { length: 64 }),
    accountId: varchar("account_id", { length: 64 }).references(() => accounts.id),
    salesRepId: varchar("sales_rep_id", { length: 64 }),
    cashierUserId: varchar("cashier_user_id", { length: 64 }),
    shiftId: varchar("shift_id", { length: 64 }),
    priceTierId: varchar("price_tier_id", { length: 64 }),
    paymentMode: varchar("payment_mode", { length: 16 }).notNull().default("cash"), // cash | credit | partial
    paidAmount: numeric("paid_amount", { precision: 14, scale: 2 }).notNull().default("0"),
    subtotal: numeric("subtotal", { precision: 14, scale: 2 }).notNull().default("0"),
    discountType: varchar("discount_type", { length: 16 }).notNull().default("fixed"),
    discountValue: numeric("discount_value", { precision: 14, scale: 2 }).notNull().default("0"),
    discountAmount: numeric("discount_amount", { precision: 14, scale: 2 }).notNull().default("0"),
    roundingDiscount: numeric("rounding_discount", { precision: 14, scale: 2 }).notNull().default("0"),
    extraChargeName: varchar("extra_charge_name", { length: 80 }).notNull().default(""),
    extraChargeType: varchar("extra_charge_type", { length: 16 }).notNull().default("fixed"),
    extraChargeValue: numeric("extra_charge_value", { precision: 14, scale: 2 }).notNull().default("0"),
    extraChargeAmount: numeric("extra_charge_amount", { precision: 14, scale: 2 }).notNull().default("0"),
    taxAmount: numeric("tax_amount", { precision: 14, scale: 2 }).notNull().default("0"),
    total: numeric("total", { precision: 14, scale: 2 }).notNull().default("0"),
    totalCost: numeric("total_cost", { precision: 14, scale: 2 }).notNull().default("0"),
    grossProfit: numeric("gross_profit", { precision: 14, scale: 2 }).notNull().default("0"),
    isReserved: boolean("is_reserved").notNull().default(false),
    linkedVoucherId: varchar("linked_voucher_id", { length: 64 }),
    clientOpId: varchar("client_op_id", { length: 80 }),
    notes: text("notes").notNull().default(""),
    invoiceDate: timestamp("invoice_date", { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("idx_invoices_type_date").on(t.invoiceType, t.invoiceDate),
    index("idx_invoices_account").on(t.accountId),
    index("idx_invoices_shift").on(t.shiftId),
    index("idx_invoices_sales_rep").on(t.salesRepId),
    uniqueIndex("idx_invoices_client_op").on(t.clientOpId),
  ]
);

export const invoiceItems = pgTable(
  "invoice_items",
  {
    id: varchar("id", { length: 80 }).primaryKey(),
    invoiceId: varchar("invoice_id", { length: 64 })
      .notNull()
      .references(() => invoices.id, { onDelete: "cascade" }),
    itemId: varchar("item_id", { length: 80 })
      .notNull()
      .references(() => items.id),
    lineOrder: integer("line_order").notNull().default(0),
    quantity: numeric("quantity", { precision: 14, scale: 3 }).notNull(),
    unitPrice: numeric("unit_price", { precision: 14, scale: 2 }).notNull(),
    itemDiscountType: varchar("item_discount_type", { length: 16 }).notNull().default("fixed"),
    itemDiscountValue: numeric("item_discount_value", { precision: 14, scale: 2 }).notNull().default("0"),
    itemDiscountAmount: numeric("item_discount_amount", { precision: 14, scale: 2 }).notNull().default("0"),
    allocatedInvoiceDiscount: numeric("allocated_invoice_discount", { precision: 14, scale: 2 }).notNull().default("0"),
    allocatedInvoiceExtra: numeric("allocated_invoice_extra", { precision: 14, scale: 2 }).notNull().default("0"),
    lineSubtotal: numeric("line_subtotal", { precision: 14, scale: 2 }).notNull(),
    lineFinal: numeric("line_final", { precision: 14, scale: 2 }).notNull(),
    unitCostSnapshot: numeric("unit_cost_snapshot", { precision: 14, scale: 4 }).notNull().default("0"),
    lineTotalCost: numeric("line_total_cost", { precision: 14, scale: 2 }).notNull().default("0"),
    lineProfit: numeric("line_profit", { precision: 14, scale: 2 }).notNull().default("0"),
    returnedQty: numeric("returned_qty", { precision: 14, scale: 3 }).notNull().default("0"),
  },
  (t) => [
    index("idx_inv_items_invoice").on(t.invoiceId),
    index("idx_inv_items_item").on(t.itemId),
  ]
);

export const stockAdjustments = pgTable("stock_adjustments", {
  id: varchar("id", { length: 64 }).primaryKey(),
  adjustmentNumber: serial("adjustment_number").notNull(),
  warehouseId: varchar("warehouse_id", { length: 64 })
    .notNull()
    .references(() => warehouses.id),
  itemId: varchar("item_id", { length: 80 })
    .notNull()
    .references(() => items.id),
  qtyDelta: numeric("qty_delta", { precision: 14, scale: 3 }).notNull(),
  reasonType: varchar("reason_type", { length: 32 }).notNull().default("damage"),
  unitCostSnapshot: numeric("unit_cost_snapshot", { precision: 14, scale: 4 }).notNull().default("0"),
  totalCost: numeric("total_cost", { precision: 14, scale: 2 }).notNull().default("0"),
  notes: text("notes").notNull().default(""),
  createdBy: varchar("created_by", { length: 64 }),
  adjustmentDate: timestamp("adjustment_date", { withTimezone: true }).notNull().defaultNow(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const stocktakes = pgTable("stocktakes", {
  id: varchar("id", { length: 64 }).primaryKey(),
  stocktakeNumber: serial("stocktake_number").notNull(),
  warehouseId: varchar("warehouse_id", { length: 64 })
    .notNull()
    .references(() => warehouses.id),
  status: varchar("status", { length: 24 }).notNull().default("approved"),
  notes: text("notes").notNull().default(""),
  createdBy: varchar("created_by", { length: 64 }),
  stocktakeDate: timestamp("stocktake_date", { withTimezone: true }).notNull().defaultNow(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const stocktakeItems = pgTable(
  "stocktake_items",
  {
    id: varchar("id", { length: 80 }).primaryKey(),
    stocktakeId: varchar("stocktake_id", { length: 64 })
      .notNull()
      .references(() => stocktakes.id, { onDelete: "cascade" }),
    itemId: varchar("item_id", { length: 80 })
      .notNull()
      .references(() => items.id),
    systemQty: numeric("system_qty", { precision: 14, scale: 3 }).notNull(),
    countedQty: numeric("counted_qty", { precision: 14, scale: 3 }).notNull(),
    qtyDiff: numeric("qty_diff", { precision: 14, scale: 3 }).notNull(),
    oldAvgCost: numeric("old_avg_cost", { precision: 14, scale: 4 }).notNull(),
    newAvgCost: numeric("new_avg_cost", { precision: 14, scale: 4 }).notNull(),
    diffValue: numeric("diff_value", { precision: 14, scale: 2 }).notNull(),
  },
  (t) => [index("idx_stocktake_items_st").on(t.stocktakeId)]
);

export const stockLedger = pgTable(
  "stock_ledger",
  {
    id: varchar("id", { length: 80 }).primaryKey(),
    itemId: varchar("item_id", { length: 80 })
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
    warehouseId: varchar("warehouse_id", { length: 64 })
      .notNull()
      .references(() => warehouses.id),
    movementType: varchar("movement_type", { length: 24 }).notNull(),
    refType: varchar("ref_type", { length: 24 }).notNull(),
    refId: varchar("ref_id", { length: 80 }).notNull(),
    refNumber: varchar("ref_number", { length: 40 }).notNull().default(""),
    accountId: varchar("account_id", { length: 64 }),
    qtyIn: numeric("qty_in", { precision: 14, scale: 3 }).notNull().default("0"),
    qtyOut: numeric("qty_out", { precision: 14, scale: 3 }).notNull().default("0"),
    balanceAfter: numeric("balance_after", { precision: 14, scale: 3 }).notNull().default("0"),
    unitSellPrice: numeric("unit_sell_price", { precision: 14, scale: 2 }).notNull().default("0"),
    totalSell: numeric("total_sell", { precision: 14, scale: 2 }).notNull().default("0"),
    unitCost: numeric("unit_cost", { precision: 14, scale: 4 }).notNull().default("0"),
    totalCost: numeric("total_cost", { precision: 14, scale: 2 }).notNull().default("0"),
    profit: numeric("profit", { precision: 14, scale: 2 }).notNull().default("0"),
    notes: text("notes").notNull().default(""),
    movementDate: timestamp("movement_date", { withTimezone: true }).notNull().defaultNow(),
    createdBy: varchar("created_by", { length: 64 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("idx_ledger_item_date").on(t.itemId, t.movementDate),
    index("idx_ledger_ref").on(t.refType, t.refId),
  ]
);

export const expenseCategories = pgTable("expense_categories", {
  id: varchar("id", { length: 64 }).primaryKey(),
  name: varchar("name", { length: 120 }).notNull(),
  kind: varchar("kind", { length: 16 }).notNull().default("expense"), // expense | revenue
  costGroup: varchar("cost_group", { length: 24 }).notNull().default("operating"), // operating | shipping | sponsor | admin | other_income
  isFixedMonthly: boolean("is_fixed_monthly").notNull().default(false),
  defaultAmount: numeric("default_amount", { precision: 14, scale: 2 }).notNull().default("0"),
  isActive: boolean("is_active").notNull().default(true),
});

export const vouchers = pgTable(
  "vouchers",
  {
    id: varchar("id", { length: 64 }).primaryKey(),
    voucherNumber: serial("voucher_number").notNull(),
    voucherType: varchar("voucher_type", { length: 16 }).notNull(), // receipt | payment
    targetKind: varchar("target_kind", { length: 16 }).notNull(), // account | category
    accountId: varchar("account_id", { length: 64 }).references(() => accounts.id),
    categoryId: varchar("category_id", { length: 64 }).references(() => expenseCategories.id),
    treasuryId: varchar("treasury_id", { length: 64 })
      .notNull()
      .references(() => treasuries.id),
    amount: numeric("amount", { precision: 14, scale: 2 }).notNull(),
    linkedInvoiceId: varchar("linked_invoice_id", { length: 64 }),
    linkedItemId: varchar("linked_item_id", { length: 80 }),
    notes: text("notes").notNull().default(""),
    voucherDate: timestamp("voucher_date", { withTimezone: true }).notNull().defaultNow(),
    createdBy: varchar("created_by", { length: 64 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_vouchers_type_date").on(t.voucherType, t.voucherDate)]
);

export const treasuryTransactions = pgTable(
  "treasury_transactions",
  {
    id: varchar("id", { length: 80 }).primaryKey(),
    treasuryId: varchar("treasury_id", { length: 64 })
      .notNull()
      .references(() => treasuries.id),
    refType: varchar("ref_type", { length: 32 }).notNull(),
    refId: varchar("ref_id", { length: 80 }).notNull(),
    refNumber: varchar("ref_number", { length: 40 }).notNull().default(""),
    accountId: varchar("account_id", { length: 64 }),
    amountIn: numeric("amount_in", { precision: 14, scale: 2 }).notNull().default("0"),
    amountOut: numeric("amount_out", { precision: 14, scale: 2 }).notNull().default("0"),
    balanceAfter: numeric("balance_after", { precision: 14, scale: 2 }).notNull().default("0"),
    notes: text("notes").notNull().default(""),
    txDate: timestamp("tx_date", { withTimezone: true }).notNull().defaultNow(),
    createdBy: varchar("created_by", { length: 64 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("idx_treasury_tx_date").on(t.treasuryId, t.txDate),
    index("idx_treasury_tx_ref").on(t.refType, t.refId),
  ]
);

export const accountLedger = pgTable(
  "account_ledger",
  {
    id: varchar("id", { length: 80 }).primaryKey(),
    accountId: varchar("account_id", { length: 64 })
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    refType: varchar("ref_type", { length: 32 }).notNull(),
    refId: varchar("ref_id", { length: 80 }).notNull(),
    refNumber: varchar("ref_number", { length: 40 }).notNull().default(""),
    debitAmount: numeric("debit_amount", { precision: 14, scale: 2 }).notNull().default("0"),
    creditAmount: numeric("credit_amount", { precision: 14, scale: 2 }).notNull().default("0"),
    balanceAfter: numeric("balance_after", { precision: 14, scale: 2 }).notNull().default("0"),
    notes: text("notes").notNull().default(""),
    entryDate: timestamp("entry_date", { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("idx_acc_ledger_date").on(t.accountId, t.entryDate),
    index("idx_acc_ledger_ref").on(t.refType, t.refId),
  ]
);

export const recurringExpenseLogs = pgTable(
  "recurring_expense_logs",
  {
    id: varchar("id", { length: 80 }).primaryKey(),
    categoryId: varchar("category_id", { length: 64 })
      .notNull()
      .references(() => expenseCategories.id, { onDelete: "cascade" }),
    monthKey: varchar("month_key", { length: 10 }).notNull(), // YYYY-MM
    expectedAmount: numeric("expected_amount", { precision: 14, scale: 2 }).notNull(),
    status: varchar("status", { length: 16 }).notNull().default("pending"), // pending | paid | skipped
    voucherId: varchar("voucher_id", { length: 64 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("idx_rec_exp_cat_month").on(t.categoryId, t.monthKey)]
);

export const salesmanScans = pgTable(
  "salesman_scans",
  {
    id: varchar("id", { length: 64 }).primaryKey(),
    salesmanUserId: varchar("salesman_user_id", { length: 64 })
      .notNull()
      .references(() => users.id),
    itemId: varchar("item_id", { length: 80 })
      .notNull()
      .references(() => items.id),
    barcode: varchar("barcode", { length: 80 }).notNull().default(""),
    quantity: numeric("quantity", { precision: 14, scale: 3 }).notNull().default("1"),
    unitPrice: numeric("unit_price", { precision: 14, scale: 2 }).notNull(),
    unitCost: numeric("unit_cost", { precision: 14, scale: 4 }).notNull().default("0"),
    commissionAmount: numeric("commission_amount", { precision: 14, scale: 2 }).notNull().default("0"),
    status: varchar("status", { length: 24 }).notNull().default("completed"), // completed | pending_checkout | cancelled
    invoiceId: varchar("invoice_id", { length: 64 }),
    clientOpId: varchar("client_op_id", { length: 80 }),
    notes: text("notes").notNull().default(""),
    scannedAt: timestamp("scanned_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("idx_scans_user_date").on(t.salesmanUserId, t.scannedAt),
    uniqueIndex("idx_scans_client_op").on(t.clientOpId),
  ]
);

export const missingItemsLog = pgTable(
  "missing_items_log",
  {
    id: varchar("id", { length: 64 }).primaryKey(),
    itemName: varchar("item_name", { length: 200 }).notNull(),
    categoryName: varchar("category_name", { length: 120 }).notNull().default(""),
    modelInfo: varchar("model_info", { length: 160 }).notNull().default(""),
    customerPhone: varchar("customer_phone", { length: 64 }).notNull().default(""),
    expectedPrice: numeric("expected_price", { precision: 14, scale: 2 }),
    requestCount: integer("request_count").notNull().default(1),
    status: varchar("status", { length: 24 }).notNull().default("open"), // open | ordered | fulfilled
    notes: text("notes").notNull().default(""),
    loggedBy: varchar("logged_by", { length: 64 }),
    loggedAt: timestamp("logged_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_missing_status_date").on(t.status, t.loggedAt)]
);

export const itemDamageComplaints = pgTable(
  "item_damage_complaints",
  {
    id: varchar("id", { length: 64 }).primaryKey(),
    itemId: varchar("item_id", { length: 80 })
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
    barcode: varchar("barcode", { length: 80 }).notNull().default(""),
    entryType: varchar("entry_type", { length: 24 }).notNull().default("damage"), // damage | complaint
    quantity: numeric("quantity", { precision: 14, scale: 3 }).notNull().default("1"),
    reason: text("reason").notNull().default(""),
    costLoss: numeric("cost_loss", { precision: 14, scale: 2 }).notNull().default("0"),
    accountId: varchar("account_id", { length: 64 }),
    adjustmentId: varchar("adjustment_id", { length: 64 }),
    createdBy: varchar("created_by", { length: 64 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_damage_complaints_item").on(t.itemId, t.createdAt)]
);

export const storeSyncOutbox = pgTable(
  "store_sync_outbox",
  {
    id: varchar("id", { length: 64 }).primaryKey(),
    itemId: varchar("item_id", { length: 80 })
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
    joeStoreProductId: varchar("joe_store_product_id", { length: 120 }).notNull(),
    barcode: varchar("barcode", { length: 80 }).notNull().default(""),
    newStock: integer("new_stock").notNull(),
    newIsActive: boolean("new_is_active").notNull(),
    newPrice: numeric("new_price", { precision: 14, scale: 2 }),
    newNameAr: varchar("new_name_ar", { length: 240 }),
    newNameEn: varchar("new_name_en", { length: 240 }),
    newBarcode: varchar("new_barcode", { length: 80 }),
    newCode: varchar("new_code", { length: 80 }),
    triggerSource: varchar("trigger_source", { length: 32 }).notNull().default("pos"),
    status: varchar("status", { length: 20 }).notNull().default("pending"), // pending | synced | failed
    attempts: integer("attempts").notNull().default(0),
    lastError: text("last_error").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    syncedAt: timestamp("synced_at", { withTimezone: true }),
  },
  (t) => [index("idx_sync_outbox_status").on(t.status, t.createdAt)]
);

export const joeStoreSyncedOrders = pgTable("joe_store_synced_orders", {
  joeOrderId: varchar("joe_order_id", { length: 120 }).primaryKey(),
  orderNumber: varchar("order_number", { length: 120 }).notNull(),
  orderStatus: varchar("order_status", { length: 32 }).notNull(),
  syncedInvoiceId: varchar("synced_invoice_id", { length: 64 }),
  syncedAt: timestamp("synced_at", { withTimezone: true }).notNull().defaultNow(),
});

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: varchar("id", { length: 64 }).primaryKey(),
    actorUserId: varchar("actor_user_id", { length: 64 }),
    actorName: varchar("actor_name", { length: 140 }).notNull().default(""),
    action: varchar("action", { length: 64 }).notNull(),
    entityType: varchar("entity_type", { length: 48 }).notNull(),
    entityId: varchar("entity_id", { length: 80 }).notNull().default(""),
    beforeJson: jsonb("before_json"),
    afterJson: jsonb("after_json"),
    ipAddress: varchar("ip_address", { length: 80 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_audit_created").on(t.createdAt)]
);

export const backupSnapshots = pgTable("backup_snapshots", {
  id: varchar("id", { length: 64 }).primaryKey(),
  triggerReason: varchar("trigger_reason", { length: 80 }).notNull().default("manual"),
  tablesCount: integer("tables_count").notNull().default(0),
  totalRows: integer("total_rows").notNull().default(0),
  fileName: varchar("file_name", { length: 160 }).notNull(),
  createdBy: varchar("created_by", { length: 64 }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
