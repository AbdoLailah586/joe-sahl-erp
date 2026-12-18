CREATE TABLE "account_ledger" (
	"id" varchar(80) PRIMARY KEY NOT NULL,
	"account_id" varchar(64) NOT NULL,
	"ref_type" varchar(32) NOT NULL,
	"ref_id" varchar(80) NOT NULL,
	"ref_number" varchar(40) DEFAULT '' NOT NULL,
	"debit_amount" numeric(14, 2) DEFAULT '0' NOT NULL,
	"credit_amount" numeric(14, 2) DEFAULT '0' NOT NULL,
	"balance_after" numeric(14, 2) DEFAULT '0' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"entry_date" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "accounts" (
	"id" varchar(64) PRIMARY KEY NOT NULL,
	"account_number" serial NOT NULL,
	"code" varchar(64),
	"name" varchar(180) NOT NULL,
	"account_type" varchar(24) DEFAULT 'customer' NOT NULL,
	"classification" varchar(80) DEFAULT '' NOT NULL,
	"phone" varchar(64) DEFAULT '' NOT NULL,
	"email" varchar(160) DEFAULT '' NOT NULL,
	"address1" text DEFAULT '' NOT NULL,
	"address2" text DEFAULT '' NOT NULL,
	"tax_number" varchar(64) DEFAULT '' NOT NULL,
	"default_price_tier_id" varchar(64),
	"opening_balance" numeric(14, 2) DEFAULT '0' NOT NULL,
	"opening_date" timestamp with time zone,
	"current_balance" numeric(14, 2) DEFAULT '0' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "app_settings" (
	"id" varchar(32) PRIMARY KEY DEFAULT 'main' NOT NULL,
	"business_name" varchar(160) DEFAULT 'جو ستور - نظام إدارة المخازن والمبيعات' NOT NULL,
	"business_phone" varchar(80) DEFAULT '' NOT NULL,
	"business_address" text DEFAULT '' NOT NULL,
	"tax_number" varchar(64) DEFAULT '' NOT NULL,
	"receipt_footer" text DEFAULT 'شكراً لتعاملكم معنا - البضاعة المباعة ترد وتستبدل خلال 14 يوماً بالفاتورة' NOT NULL,
	"currency_symbol" varchar(16) DEFAULT 'ج.م' NOT NULL,
	"tax_enabled" boolean DEFAULT false NOT NULL,
	"default_tax_rate" numeric(6, 2) DEFAULT '14' NOT NULL,
	"printer_width" varchar(16) DEFAULT '80mm' NOT NULL,
	"joe_store_sync_enabled" boolean DEFAULT true NOT NULL,
	"joe_store_hide_when_zero" boolean DEFAULT true NOT NULL,
	"joe_store_safety_buffer" integer DEFAULT 0 NOT NULL,
	"joe_store_sync_prices" boolean DEFAULT false NOT NULL,
	"auto_backup_enabled" boolean DEFAULT true NOT NULL,
	"catalog_epoch" integer DEFAULT 1 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "audit_logs" (
	"id" varchar(64) PRIMARY KEY NOT NULL,
	"actor_user_id" varchar(64),
	"actor_name" varchar(140) DEFAULT '' NOT NULL,
	"action" varchar(64) NOT NULL,
	"entity_type" varchar(48) NOT NULL,
	"entity_id" varchar(80) DEFAULT '' NOT NULL,
	"before_json" jsonb,
	"after_json" jsonb,
	"ip_address" varchar(80),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "backup_snapshots" (
	"id" varchar(64) PRIMARY KEY NOT NULL,
	"trigger_reason" varchar(80) DEFAULT 'manual' NOT NULL,
	"tables_count" integer DEFAULT 0 NOT NULL,
	"total_rows" integer DEFAULT 0 NOT NULL,
	"file_name" varchar(160) NOT NULL,
	"created_by" varchar(64),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "categories" (
	"id" varchar(64) PRIMARY KEY NOT NULL,
	"name_ar" varchar(120) NOT NULL,
	"parent_id" varchar(64),
	"code_prefix" varchar(16) DEFAULT 'CAT' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE "expense_categories" (
	"id" varchar(64) PRIMARY KEY NOT NULL,
	"name" varchar(120) NOT NULL,
	"kind" varchar(16) DEFAULT 'expense' NOT NULL,
	"cost_group" varchar(24) DEFAULT 'operating' NOT NULL,
	"is_fixed_monthly" boolean DEFAULT false NOT NULL,
	"default_amount" numeric(14, 2) DEFAULT '0' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE "feature_flags" (
	"key" varchar(80) PRIMARY KEY NOT NULL,
	"label_ar" varchar(160) NOT NULL,
	"category" varchar(48) NOT NULL,
	"description_ar" text DEFAULT '' NOT NULL,
	"is_enabled" boolean DEFAULT true NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "invoice_items" (
	"id" varchar(80) PRIMARY KEY NOT NULL,
	"invoice_id" varchar(64) NOT NULL,
	"item_id" varchar(80) NOT NULL,
	"line_order" integer DEFAULT 0 NOT NULL,
	"quantity" numeric(14, 3) NOT NULL,
	"unit_price" numeric(14, 2) NOT NULL,
	"item_discount_type" varchar(16) DEFAULT 'fixed' NOT NULL,
	"item_discount_value" numeric(14, 2) DEFAULT '0' NOT NULL,
	"item_discount_amount" numeric(14, 2) DEFAULT '0' NOT NULL,
	"allocated_invoice_discount" numeric(14, 2) DEFAULT '0' NOT NULL,
	"allocated_invoice_extra" numeric(14, 2) DEFAULT '0' NOT NULL,
	"line_subtotal" numeric(14, 2) NOT NULL,
	"line_final" numeric(14, 2) NOT NULL,
	"unit_cost_snapshot" numeric(14, 4) DEFAULT '0' NOT NULL,
	"line_total_cost" numeric(14, 2) DEFAULT '0' NOT NULL,
	"line_profit" numeric(14, 2) DEFAULT '0' NOT NULL,
	"returned_qty" numeric(14, 3) DEFAULT '0' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "invoices" (
	"id" varchar(64) PRIMARY KEY NOT NULL,
	"invoice_type" varchar(24) NOT NULL,
	"invoice_number" integer NOT NULL,
	"reference_no" varchar(80) DEFAULT '' NOT NULL,
	"original_invoice_id" varchar(64),
	"warehouse_id" varchar(64) NOT NULL,
	"treasury_id" varchar(64),
	"account_id" varchar(64),
	"sales_rep_id" varchar(64),
	"cashier_user_id" varchar(64),
	"shift_id" varchar(64),
	"price_tier_id" varchar(64),
	"payment_mode" varchar(16) DEFAULT 'cash' NOT NULL,
	"paid_amount" numeric(14, 2) DEFAULT '0' NOT NULL,
	"subtotal" numeric(14, 2) DEFAULT '0' NOT NULL,
	"discount_type" varchar(16) DEFAULT 'fixed' NOT NULL,
	"discount_value" numeric(14, 2) DEFAULT '0' NOT NULL,
	"discount_amount" numeric(14, 2) DEFAULT '0' NOT NULL,
	"rounding_discount" numeric(14, 2) DEFAULT '0' NOT NULL,
	"extra_charge_name" varchar(80) DEFAULT '' NOT NULL,
	"extra_charge_type" varchar(16) DEFAULT 'fixed' NOT NULL,
	"extra_charge_value" numeric(14, 2) DEFAULT '0' NOT NULL,
	"extra_charge_amount" numeric(14, 2) DEFAULT '0' NOT NULL,
	"tax_amount" numeric(14, 2) DEFAULT '0' NOT NULL,
	"total" numeric(14, 2) DEFAULT '0' NOT NULL,
	"total_cost" numeric(14, 2) DEFAULT '0' NOT NULL,
	"gross_profit" numeric(14, 2) DEFAULT '0' NOT NULL,
	"is_reserved" boolean DEFAULT false NOT NULL,
	"linked_voucher_id" varchar(64),
	"notes" text DEFAULT '' NOT NULL,
	"invoice_date" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "item_damage_complaints" (
	"id" varchar(64) PRIMARY KEY NOT NULL,
	"item_id" varchar(80) NOT NULL,
	"barcode" varchar(80) DEFAULT '' NOT NULL,
	"entry_type" varchar(24) DEFAULT 'damage' NOT NULL,
	"quantity" numeric(14, 3) DEFAULT '1' NOT NULL,
	"reason" text DEFAULT '' NOT NULL,
	"cost_loss" numeric(14, 2) DEFAULT '0' NOT NULL,
	"account_id" varchar(64),
	"adjustment_id" varchar(64),
	"created_by" varchar(64),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "item_price_history" (
	"id" varchar(80) PRIMARY KEY NOT NULL,
	"item_id" varchar(80) NOT NULL,
	"field_changed" varchar(32) NOT NULL,
	"old_value" numeric(14, 4) DEFAULT '0' NOT NULL,
	"new_value" numeric(14, 4) DEFAULT '0' NOT NULL,
	"reason" varchar(160) DEFAULT '' NOT NULL,
	"changed_by" varchar(64),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "item_prices" (
	"id" varchar(100) PRIMARY KEY NOT NULL,
	"item_id" varchar(80) NOT NULL,
	"tier_id" varchar(64) NOT NULL,
	"price" numeric(14, 2) DEFAULT '0' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "items" (
	"id" varchar(80) PRIMARY KEY NOT NULL,
	"item_number" serial NOT NULL,
	"code" varchar(80),
	"barcode" varchar(80),
	"name_ar" varchar(240) NOT NULL,
	"name_en" varchar(240) DEFAULT '' NOT NULL,
	"category_id" varchar(64),
	"unit_id" varchar(64),
	"brand" varchar(80) DEFAULT '' NOT NULL,
	"specs_text" text DEFAULT '' NOT NULL,
	"image_url" text DEFAULT '' NOT NULL,
	"joe_store_product_id" varchar(120),
	"opening_qty" numeric(14, 3) DEFAULT '0' NOT NULL,
	"opening_cost" numeric(14, 4) DEFAULT '0' NOT NULL,
	"opening_date" timestamp with time zone,
	"weighted_avg_cost" numeric(14, 4) DEFAULT '0' NOT NULL,
	"last_purchase_price" numeric(14, 4) DEFAULT '0' NOT NULL,
	"last_purchase_net_price" numeric(14, 4) DEFAULT '0' NOT NULL,
	"last_purchase_at" timestamp with time zone,
	"default_sell_price" numeric(14, 2) DEFAULT '0' NOT NULL,
	"min_sell_price" numeric(14, 2) DEFAULT '0' NOT NULL,
	"default_discount_pct" numeric(6, 2) DEFAULT '0' NOT NULL,
	"reorder_point" numeric(14, 3) DEFAULT '3' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "joe_store_synced_orders" (
	"joe_order_id" varchar(120) PRIMARY KEY NOT NULL,
	"order_number" varchar(120) NOT NULL,
	"order_status" varchar(32) NOT NULL,
	"synced_invoice_id" varchar(64),
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "missing_items_log" (
	"id" varchar(64) PRIMARY KEY NOT NULL,
	"item_name" varchar(200) NOT NULL,
	"category_name" varchar(120) DEFAULT '' NOT NULL,
	"model_info" varchar(160) DEFAULT '' NOT NULL,
	"customer_phone" varchar(64) DEFAULT '' NOT NULL,
	"expected_price" numeric(14, 2),
	"request_count" integer DEFAULT 1 NOT NULL,
	"status" varchar(24) DEFAULT 'open' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"logged_by" varchar(64),
	"logged_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "price_tiers" (
	"id" varchar(64) PRIMARY KEY NOT NULL,
	"code" varchar(40) NOT NULL,
	"name_ar" varchar(80) NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE "recurring_expense_logs" (
	"id" varchar(80) PRIMARY KEY NOT NULL,
	"category_id" varchar(64) NOT NULL,
	"month_key" varchar(10) NOT NULL,
	"expected_amount" numeric(14, 2) NOT NULL,
	"status" varchar(16) DEFAULT 'pending' NOT NULL,
	"voucher_id" varchar(64),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "salesman_scans" (
	"id" varchar(64) PRIMARY KEY NOT NULL,
	"salesman_user_id" varchar(64) NOT NULL,
	"item_id" varchar(80) NOT NULL,
	"barcode" varchar(80) DEFAULT '' NOT NULL,
	"quantity" numeric(14, 3) DEFAULT '1' NOT NULL,
	"unit_price" numeric(14, 2) NOT NULL,
	"unit_cost" numeric(14, 4) DEFAULT '0' NOT NULL,
	"commission_amount" numeric(14, 2) DEFAULT '0' NOT NULL,
	"status" varchar(24) DEFAULT 'completed' NOT NULL,
	"invoice_id" varchar(64),
	"notes" text DEFAULT '' NOT NULL,
	"scanned_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "saved_views" (
	"id" varchar(64) PRIMARY KEY NOT NULL,
	"user_id" varchar(64),
	"screen_key" varchar(48) NOT NULL,
	"name" varchar(120) NOT NULL,
	"view_mode" varchar(32) DEFAULT 'compact_table' NOT NULL,
	"visible_columns" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"column_order" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"column_widths" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"hidden_widgets" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"filters" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "shifts" (
	"id" varchar(64) PRIMARY KEY NOT NULL,
	"shift_number" serial NOT NULL,
	"user_id" varchar(64) NOT NULL,
	"treasury_id" varchar(64) NOT NULL,
	"opened_at" timestamp with time zone DEFAULT now() NOT NULL,
	"closed_at" timestamp with time zone,
	"opening_cash" numeric(14, 2) DEFAULT '0' NOT NULL,
	"expected_cash" numeric(14, 2) DEFAULT '0' NOT NULL,
	"actual_cash" numeric(14, 2),
	"cash_diff" numeric(14, 2),
	"status" varchar(16) DEFAULT 'open' NOT NULL,
	"notes" text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "stock_adjustments" (
	"id" varchar(64) PRIMARY KEY NOT NULL,
	"adjustment_number" serial NOT NULL,
	"warehouse_id" varchar(64) NOT NULL,
	"item_id" varchar(80) NOT NULL,
	"qty_delta" numeric(14, 3) NOT NULL,
	"reason_type" varchar(32) DEFAULT 'damage' NOT NULL,
	"unit_cost_snapshot" numeric(14, 4) DEFAULT '0' NOT NULL,
	"total_cost" numeric(14, 2) DEFAULT '0' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"created_by" varchar(64),
	"adjustment_date" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "stock_batches" (
	"id" varchar(80) PRIMARY KEY NOT NULL,
	"item_id" varchar(80) NOT NULL,
	"warehouse_id" varchar(64) NOT NULL,
	"source_type" varchar(24) NOT NULL,
	"source_id" varchar(80),
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"initial_qty" numeric(14, 3) NOT NULL,
	"remaining_qty" numeric(14, 3) NOT NULL,
	"sold_qty" numeric(14, 3) DEFAULT '0' NOT NULL,
	"unit_cost" numeric(14, 4) NOT NULL,
	"total_cost" numeric(14, 2) NOT NULL,
	"revenue_collected" numeric(14, 2) DEFAULT '0' NOT NULL,
	"break_even_reached_at" timestamp with time zone,
	"notes" text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "stock_ledger" (
	"id" varchar(80) PRIMARY KEY NOT NULL,
	"item_id" varchar(80) NOT NULL,
	"warehouse_id" varchar(64) NOT NULL,
	"movement_type" varchar(24) NOT NULL,
	"ref_type" varchar(24) NOT NULL,
	"ref_id" varchar(80) NOT NULL,
	"ref_number" varchar(40) DEFAULT '' NOT NULL,
	"account_id" varchar(64),
	"qty_in" numeric(14, 3) DEFAULT '0' NOT NULL,
	"qty_out" numeric(14, 3) DEFAULT '0' NOT NULL,
	"balance_after" numeric(14, 3) DEFAULT '0' NOT NULL,
	"unit_sell_price" numeric(14, 2) DEFAULT '0' NOT NULL,
	"total_sell" numeric(14, 2) DEFAULT '0' NOT NULL,
	"unit_cost" numeric(14, 4) DEFAULT '0' NOT NULL,
	"total_cost" numeric(14, 2) DEFAULT '0' NOT NULL,
	"profit" numeric(14, 2) DEFAULT '0' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"movement_date" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" varchar(64),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "stocktake_items" (
	"id" varchar(80) PRIMARY KEY NOT NULL,
	"stocktake_id" varchar(64) NOT NULL,
	"item_id" varchar(80) NOT NULL,
	"system_qty" numeric(14, 3) NOT NULL,
	"counted_qty" numeric(14, 3) NOT NULL,
	"qty_diff" numeric(14, 3) NOT NULL,
	"old_avg_cost" numeric(14, 4) NOT NULL,
	"new_avg_cost" numeric(14, 4) NOT NULL,
	"diff_value" numeric(14, 2) NOT NULL
);
--> statement-breakpoint
CREATE TABLE "stocktakes" (
	"id" varchar(64) PRIMARY KEY NOT NULL,
	"stocktake_number" serial NOT NULL,
	"warehouse_id" varchar(64) NOT NULL,
	"status" varchar(24) DEFAULT 'approved' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"created_by" varchar(64),
	"stocktake_date" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "store_sync_outbox" (
	"id" varchar(64) PRIMARY KEY NOT NULL,
	"item_id" varchar(80) NOT NULL,
	"joe_store_product_id" varchar(120) NOT NULL,
	"barcode" varchar(80) DEFAULT '' NOT NULL,
	"new_stock" integer NOT NULL,
	"new_is_active" boolean NOT NULL,
	"new_price" numeric(14, 2),
	"trigger_source" varchar(32) DEFAULT 'pos' NOT NULL,
	"status" varchar(20) DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"last_error" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"synced_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "treasuries" (
	"id" varchar(64) PRIMARY KEY NOT NULL,
	"name" varchar(120) NOT NULL,
	"treasury_type" varchar(32) DEFAULT 'cash' NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"opening_balance" numeric(14, 2) DEFAULT '0' NOT NULL,
	"current_balance" numeric(14, 2) DEFAULT '0' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "treasury_transactions" (
	"id" varchar(80) PRIMARY KEY NOT NULL,
	"treasury_id" varchar(64) NOT NULL,
	"ref_type" varchar(32) NOT NULL,
	"ref_id" varchar(80) NOT NULL,
	"ref_number" varchar(40) DEFAULT '' NOT NULL,
	"account_id" varchar(64),
	"amount_in" numeric(14, 2) DEFAULT '0' NOT NULL,
	"amount_out" numeric(14, 2) DEFAULT '0' NOT NULL,
	"balance_after" numeric(14, 2) DEFAULT '0' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"tx_date" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" varchar(64),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "units" (
	"id" varchar(64) PRIMARY KEY NOT NULL,
	"name_ar" varchar(64) NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_permissions" (
	"user_id" varchar(64) PRIMARY KEY NOT NULL,
	"allowed_pages" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"allowed_tabs" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"column_rules" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"action_permissions" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"data_scope" jsonb DEFAULT '{"warehouse_ids":"all","treasury_ids":"all","category_ids":"all","today_invoices_only":false,"own_shift_only":false,"scan_only_mode":false,"enforce_ip_allowlist":false}'::jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_sessions" (
	"token_hash" varchar(128) PRIMARY KEY NOT NULL,
	"user_id" varchar(64) NOT NULL,
	"impersonating_user_id" varchar(64),
	"ip_address" varchar(80),
	"expires_at" timestamp with time zone NOT NULL,
	"last_active_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" varchar(64) PRIMARY KEY NOT NULL,
	"username" varchar(80) NOT NULL,
	"display_name" varchar(140) NOT NULL,
	"password_hash" text NOT NULL,
	"pin_code" varchar(16),
	"role_template" varchar(40) DEFAULT 'cashier' NOT NULL,
	"is_full_admin" boolean DEFAULT false NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"allowed_ips" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"user_settings" jsonb DEFAULT '{"number_format":"en","show_currency_decimals":true,"show_qty_decimals":false,"sound_enabled":true,"auto_lock_minutes":0,"default_view_mode":"compact_table"}'::jsonb NOT NULL,
	"commission_enabled" boolean DEFAULT false NOT NULL,
	"commission_type" varchar(32) DEFAULT 'percentage_sales' NOT NULL,
	"commission_rate" numeric(10, 4) DEFAULT '0' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "vouchers" (
	"id" varchar(64) PRIMARY KEY NOT NULL,
	"voucher_number" serial NOT NULL,
	"voucher_type" varchar(16) NOT NULL,
	"target_kind" varchar(16) NOT NULL,
	"account_id" varchar(64),
	"category_id" varchar(64),
	"treasury_id" varchar(64) NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"linked_invoice_id" varchar(64),
	"linked_item_id" varchar(80),
	"notes" text DEFAULT '' NOT NULL,
	"voucher_date" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" varchar(64),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "warehouse_stock" (
	"id" varchar(120) PRIMARY KEY NOT NULL,
	"warehouse_id" varchar(64) NOT NULL,
	"item_id" varchar(80) NOT NULL,
	"quantity" numeric(14, 3) DEFAULT '0' NOT NULL,
	"reserved_quantity" numeric(14, 3) DEFAULT '0' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "warehouses" (
	"id" varchar(64) PRIMARY KEY NOT NULL,
	"name" varchar(120) NOT NULL,
	"location" varchar(160) DEFAULT '' NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "account_ledger" ADD CONSTRAINT "account_ledger_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_items" ADD CONSTRAINT "invoice_items_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_items" ADD CONSTRAINT "invoice_items_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_warehouse_id_warehouses_id_fk" FOREIGN KEY ("warehouse_id") REFERENCES "public"."warehouses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_damage_complaints" ADD CONSTRAINT "item_damage_complaints_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_price_history" ADD CONSTRAINT "item_price_history_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_prices" ADD CONSTRAINT "item_prices_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_prices" ADD CONSTRAINT "item_prices_tier_id_price_tiers_id_fk" FOREIGN KEY ("tier_id") REFERENCES "public"."price_tiers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_unit_id_units_id_fk" FOREIGN KEY ("unit_id") REFERENCES "public"."units"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recurring_expense_logs" ADD CONSTRAINT "recurring_expense_logs_category_id_expense_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."expense_categories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "salesman_scans" ADD CONSTRAINT "salesman_scans_salesman_user_id_users_id_fk" FOREIGN KEY ("salesman_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "salesman_scans" ADD CONSTRAINT "salesman_scans_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shifts" ADD CONSTRAINT "shifts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shifts" ADD CONSTRAINT "shifts_treasury_id_treasuries_id_fk" FOREIGN KEY ("treasury_id") REFERENCES "public"."treasuries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_adjustments" ADD CONSTRAINT "stock_adjustments_warehouse_id_warehouses_id_fk" FOREIGN KEY ("warehouse_id") REFERENCES "public"."warehouses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_adjustments" ADD CONSTRAINT "stock_adjustments_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_batches" ADD CONSTRAINT "stock_batches_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_batches" ADD CONSTRAINT "stock_batches_warehouse_id_warehouses_id_fk" FOREIGN KEY ("warehouse_id") REFERENCES "public"."warehouses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_ledger" ADD CONSTRAINT "stock_ledger_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_ledger" ADD CONSTRAINT "stock_ledger_warehouse_id_warehouses_id_fk" FOREIGN KEY ("warehouse_id") REFERENCES "public"."warehouses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stocktake_items" ADD CONSTRAINT "stocktake_items_stocktake_id_stocktakes_id_fk" FOREIGN KEY ("stocktake_id") REFERENCES "public"."stocktakes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stocktake_items" ADD CONSTRAINT "stocktake_items_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stocktakes" ADD CONSTRAINT "stocktakes_warehouse_id_warehouses_id_fk" FOREIGN KEY ("warehouse_id") REFERENCES "public"."warehouses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_sync_outbox" ADD CONSTRAINT "store_sync_outbox_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treasury_transactions" ADD CONSTRAINT "treasury_transactions_treasury_id_treasuries_id_fk" FOREIGN KEY ("treasury_id") REFERENCES "public"."treasuries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_permissions" ADD CONSTRAINT "user_permissions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_sessions" ADD CONSTRAINT "user_sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vouchers" ADD CONSTRAINT "vouchers_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vouchers" ADD CONSTRAINT "vouchers_category_id_expense_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."expense_categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vouchers" ADD CONSTRAINT "vouchers_treasury_id_treasuries_id_fk" FOREIGN KEY ("treasury_id") REFERENCES "public"."treasuries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "warehouse_stock" ADD CONSTRAINT "warehouse_stock_warehouse_id_warehouses_id_fk" FOREIGN KEY ("warehouse_id") REFERENCES "public"."warehouses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "warehouse_stock" ADD CONSTRAINT "warehouse_stock_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_acc_ledger_date" ON "account_ledger" USING btree ("account_id","entry_date");--> statement-breakpoint
CREATE INDEX "idx_acc_ledger_ref" ON "account_ledger" USING btree ("ref_type","ref_id");--> statement-breakpoint
CREATE INDEX "idx_accounts_type" ON "accounts" USING btree ("account_type","is_active");--> statement-breakpoint
CREATE INDEX "idx_audit_created" ON "audit_logs" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "idx_inv_items_invoice" ON "invoice_items" USING btree ("invoice_id");--> statement-breakpoint
CREATE INDEX "idx_inv_items_item" ON "invoice_items" USING btree ("item_id");--> statement-breakpoint
CREATE INDEX "idx_invoices_type_date" ON "invoices" USING btree ("invoice_type","invoice_date");--> statement-breakpoint
CREATE INDEX "idx_invoices_account" ON "invoices" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "idx_invoices_shift" ON "invoices" USING btree ("shift_id");--> statement-breakpoint
CREATE INDEX "idx_invoices_sales_rep" ON "invoices" USING btree ("sales_rep_id");--> statement-breakpoint
CREATE INDEX "idx_damage_complaints_item" ON "item_damage_complaints" USING btree ("item_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_price_hist_item" ON "item_price_history" USING btree ("item_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_item_tier_unique" ON "item_prices" USING btree ("item_id","tier_id");--> statement-breakpoint
CREATE INDEX "idx_items_barcode" ON "items" USING btree ("barcode");--> statement-breakpoint
CREATE INDEX "idx_items_code" ON "items" USING btree ("code");--> statement-breakpoint
CREATE INDEX "idx_items_joe_store_id" ON "items" USING btree ("joe_store_product_id");--> statement-breakpoint
CREATE INDEX "idx_items_category" ON "items" USING btree ("category_id");--> statement-breakpoint
CREATE INDEX "idx_missing_status_date" ON "missing_items_log" USING btree ("status","logged_at");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_rec_exp_cat_month" ON "recurring_expense_logs" USING btree ("category_id","month_key");--> statement-breakpoint
CREATE INDEX "idx_scans_user_date" ON "salesman_scans" USING btree ("salesman_user_id","scanned_at");--> statement-breakpoint
CREATE INDEX "idx_saved_views_screen" ON "saved_views" USING btree ("screen_key","user_id");--> statement-breakpoint
CREATE INDEX "idx_shifts_user_status" ON "shifts" USING btree ("user_id","status");--> statement-breakpoint
CREATE INDEX "idx_batches_item_received" ON "stock_batches" USING btree ("item_id","received_at");--> statement-breakpoint
CREATE INDEX "idx_ledger_item_date" ON "stock_ledger" USING btree ("item_id","movement_date");--> statement-breakpoint
CREATE INDEX "idx_ledger_ref" ON "stock_ledger" USING btree ("ref_type","ref_id");--> statement-breakpoint
CREATE INDEX "idx_stocktake_items_st" ON "stocktake_items" USING btree ("stocktake_id");--> statement-breakpoint
CREATE INDEX "idx_sync_outbox_status" ON "store_sync_outbox" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "idx_treasury_tx_date" ON "treasury_transactions" USING btree ("treasury_id","tx_date");--> statement-breakpoint
CREATE INDEX "idx_treasury_tx_ref" ON "treasury_transactions" USING btree ("ref_type","ref_id");--> statement-breakpoint
CREATE INDEX "idx_sessions_expires" ON "user_sessions" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_users_username" ON "users" USING btree ("username");--> statement-breakpoint
CREATE INDEX "idx_vouchers_type_date" ON "vouchers" USING btree ("voucher_type","voucher_date");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_wh_item_unique" ON "warehouse_stock" USING btree ("warehouse_id","item_id");