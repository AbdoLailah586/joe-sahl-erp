import { config } from "dotenv";
config({ path: [".env.local", ".env"], quiet: true });

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { db, pool } from "./index";
import {
  users,
  userPermissions,
  appSettings,
  featureFlags,
  warehouses,
  treasuries,
  priceTiers,
  categories,
  units,
  expenseCategories,
  items,
  itemPrices,
  warehouseStock,
  stockBatches,
  stockLedger,
  savedViews,
} from "./schema";
import { FEATURE_FLAGS_CATALOG, ROLE_PRESETS, SCREEN_COLUMNS_CATALOG } from "../lib/constants";
import { hashPassword } from "../lib/auth";
import { eq, sql } from "drizzle-orm";

async function seed() {
  console.log("🚀 Seeding Neon database (summer-cloud-12824023)...");

  // 1. App Settings
  await db
    .insert(appSettings)
    .values({
      id: "main",
      businessName: "جو ستور - نظام سهل السحابي لإدارة المخازن والمبيعات",
      businessPhone: "01554826209",
      businessAddress: "الدقهلية - المنصورة",
      currencySymbol: "ج.م",
      taxEnabled: false,
      defaultTaxRate: "14",
      printerWidth: "80mm",
      joeStoreSyncEnabled: true,
      joeStoreHideWhenZero: true,
      joeStoreSafetyBuffer: 0,
      joeStoreSyncPrices: false,
      autoBackupEnabled: true,
    })
    .onConflictDoNothing();

  // 2. Feature Flags
  for (const flag of FEATURE_FLAGS_CATALOG) {
    await db
      .insert(featureFlags)
      .values({
        key: flag.key,
        labelAr: flag.labelAr,
        category: flag.category,
        descriptionAr: flag.descriptionAr,
        isEnabled: flag.defaultEnabled,
      })
      .onConflictDoNothing();
  }

  // 3. Default Warehouse, Treasuries, Price Tiers, Units
  await db
    .insert(warehouses)
    .values([
      { id: "wh-main", name: "المخزن الرئيسي", location: "الفرع الرئيسي", isDefault: true, isActive: true },
      { id: "wh-web", name: "مخزن الأونلاين (Joe Store)", location: "قسم التجهيز", isDefault: false, isActive: true },
    ])
    .onConflictDoNothing();

  await db
    .insert(treasuries)
    .values([
      { id: "tr-cash", name: "درج النقدية", treasuryType: "cash", isDefault: true, isActive: true, openingBalance: "0", currentBalance: "0" },
      { id: "tr-card", name: "بطاقة ائتمان / فيزا", treasuryType: "card", isDefault: false, isActive: true, openingBalance: "0", currentBalance: "0" },
      { id: "tr-wallet", name: "محفظة إلكترونية / إنستاباي", treasuryType: "wallet", isDefault: false, isActive: true, openingBalance: "0", currentBalance: "0" },
    ])
    .onConflictDoNothing();

  await db
    .insert(priceTiers)
    .values([
      { id: "tier-retail", code: "retail", nameAr: "قطاعي", sortOrder: 1, isActive: true },
      { id: "tier-wholesale", code: "wholesale", nameAr: "جملة", sortOrder: 2, isActive: true },
      { id: "tier-half", code: "half_wholesale", nameAr: "نص جملة", sortOrder: 3, isActive: true },
      { id: "tier-vip", code: "vip", nameAr: "سعر خاص", sortOrder: 4, isActive: true },
    ])
    .onConflictDoNothing();

  await db
    .insert(units)
    .values([
      { id: "unit-piece", nameAr: "قطعة", isActive: true },
      { id: "unit-box", nameAr: "كرتونة", isActive: true },
      { id: "unit-meter", nameAr: "متر", isActive: true },
      { id: "unit-pack", nameAr: "باكت", isActive: true },
    ])
    .onConflictDoNothing();

  // 4. Default Expense & Revenue Categories (including Fixed Monthly & Indirect Sponsor/Shipping)
  await db
    .insert(expenseCategories)
    .values([
      { id: "exp-rent", name: "إيجار المحل", kind: "expense", costGroup: "operating", isFixedMonthly: true, defaultAmount: "0" },
      { id: "exp-salaries", name: "مرتبات وعمالة", kind: "expense", costGroup: "operating", isFixedMonthly: true, defaultAmount: "0" },
      { id: "exp-electricity", name: "فاتورة كهرباء ومياه", kind: "expense", costGroup: "operating", isFixedMonthly: true, defaultAmount: "0" },
      { id: "exp-internet", name: "إنترنت واتصالات", kind: "expense", costGroup: "operating", isFixedMonthly: true, defaultAmount: "0" },
      { id: "exp-shipping", name: "مصاريف شحن ونقل بضاعة", kind: "expense", costGroup: "shipping", isFixedMonthly: false, defaultAmount: "0" },
      { id: "exp-sponsor", name: "دعاية وإعلانات ممولة (Sponsor)", kind: "expense", costGroup: "sponsor", isFixedMonthly: false, defaultAmount: "0" },
      { id: "exp-admin", name: "مصاريف إدارية ونثرية", kind: "expense", costGroup: "admin", isFixedMonthly: false, defaultAmount: "0" },
      { id: "rev-maintenance", name: "صيانة وخدمات إضافية", kind: "revenue", costGroup: "other_income", isFixedMonthly: false, defaultAmount: "0" },
    ])
    .onConflictDoNothing();

  // 5. Default Users (Admin + Sheikh Cashier + Moanes Salesman Scan + Accountant)
  const adminPass = await hashPassword("admin123");
  const staffPass = await hashPassword("123456");

  const defaultUsers = [
    {
      id: "usr-admin",
      username: "admin",
      displayName: "مدير النظام (عبده)",
      passwordHash: adminPass,
      pinCode: "0000",
      roleTemplate: "full_admin",
      isFullAdmin: true,
      commissionEnabled: false,
      commissionRate: "0",
    },
    {
      id: "usr-sheikh",
      username: "sheikh",
      displayName: "الشيخ (كاشير)",
      passwordHash: staffPass,
      pinCode: "1111",
      roleTemplate: "cashier",
      isFullAdmin: false,
      commissionEnabled: false,
      commissionRate: "0",
    },
    {
      id: "usr-moanes",
      username: "moanes",
      displayName: "مؤنس (بائع Scan)",
      passwordHash: staffPass,
      pinCode: "2222",
      roleTemplate: "salesman_scan",
      isFullAdmin: false,
      commissionEnabled: true,
      commissionType: "percentage_sales",
      commissionRate: "3",
    },
    {
      id: "usr-accountant",
      username: "ali",
      displayName: "أ. علي (محاسب)",
      passwordHash: staffPass,
      pinCode: "3333",
      roleTemplate: "accountant",
      isFullAdmin: false,
      commissionEnabled: false,
      commissionRate: "0",
    },
  ];

  for (const u of defaultUsers) {
    await db
      .insert(users)
      .values({
        id: u.id,
        username: u.username,
        displayName: u.displayName,
        passwordHash: u.passwordHash,
        pinCode: u.pinCode,
        roleTemplate: u.roleTemplate,
        isFullAdmin: u.isFullAdmin,
        isActive: true,
        commissionEnabled: u.commissionEnabled,
        commissionType: u.commissionType || "percentage_sales",
        commissionRate: u.commissionRate,
      })
      .onConflictDoNothing();

    if (!u.isFullAdmin) {
      const preset = ROLE_PRESETS[u.roleTemplate] || ROLE_PRESETS.cashier;
      await db
        .insert(userPermissions)
        .values({
          userId: u.id,
          allowedPages: preset.allowedPages,
          allowedTabs: preset.allowedTabs,
          columnRules: preset.columnRules,
          actionPermissions: preset.actionPermissions,
          dataScope: preset.dataScope,
        })
        .onConflictDoNothing();
    }
  }

  // 6. Default Saved Views
  const defaultViews = [
    {
      id: "view-items-compact",
      userId: null,
      screenKey: "items",
      name: "عرض سهل الافتراضي (جدول)",
      viewMode: "compact_table",
      visibleColumns: SCREEN_COLUMNS_CATALOG.items.filter((c) => c.defaultVisible).map((c) => c.key),
      columnOrder: SCREEN_COLUMNS_CATALOG.items.map((c) => c.key),
      hiddenWidgets: [],
      isDefault: true,
    },
    {
      id: "view-items-sheikh",
      userId: null,
      screenKey: "items",
      name: "عرض الشيخ المبسط (بدون تكلفة)",
      viewMode: "comfortable_table",
      visibleColumns: ["itemNumber", "barcode", "nameAr", "categoryName", "quantity", "defaultSellPrice", "joeStoreStatus"],
      columnOrder: ["itemNumber", "barcode", "nameAr", "categoryName", "quantity", "defaultSellPrice", "joeStoreStatus"],
      hiddenWidgets: ["cost_kpi"],
      isDefault: false,
    },
    {
      id: "view-items-cards",
      userId: null,
      screenKey: "items",
      name: "عرض كروت المنتجات",
      viewMode: "cards",
      visibleColumns: ["barcode", "nameAr", "quantity", "defaultSellPrice", "joeStoreStatus"],
      columnOrder: ["barcode", "nameAr", "quantity", "defaultSellPrice", "joeStoreStatus"],
      hiddenWidgets: [],
      isDefault: false,
    },
  ];

  for (const v of defaultViews) {
    await db
      .insert(savedViews)
      .values(v)
      .onConflictDoNothing();
  }

  // 7. Import real Joe Store products if local backup JSON/ZIP exists and items table is empty
  const existingItemsCount = await db.select({ count: sql<number>`count(*)::int` }).from(items);
  if ((existingItemsCount[0]?.count ?? 0) === 0) {
    const backupZipPath = path.resolve(process.cwd(), "../joe-store/backups/joestore_neon_backup_2026-12-15T04-43-34-845Z.zip");
    if (fs.existsSync(backupZipPath)) {
      try {
        // Use python or fflate? Let's use node's child_process or install/skip cleanly if not needed
        const { execSync } = await import("node:child_process");
        const rawJson = execSync(
          `python -c "import zipfile; z=zipfile.ZipFile(r'${backupZipPath.replace(/\\/g, "\\\\")}'); print(z.read('tables/products.json').decode('utf-8'))"`,
          { maxBuffer: 50 * 1024 * 1024 }
        ).toString("utf8");
        const joeProducts = JSON.parse(rawJson) as Array<Record<string, unknown>>;
        console.log(`📦 Importing ${joeProducts.length} real Joe Store products...`);

        const categoryMap = new Map<string, string>();
        const categoryNames: Record<string, string> = {
          smartphones: "هواتف ذكية",
          iphones: "آيفون",
          feature_phones: "هواتف تقليدية",
          smartwatches: "ساعات ذكية",
          audio: "سماعات وصوتيات",
          headsets: "سماعات رأس",
          headphones: "هيدفون",
          wired_earphones: "سماعات سلك",
          chargers_cables: "شواحن وكابلات",
          chargers: "شواحن",
          cables: "كابلات",
          powerbanks: "باور بانك",
          cases_protection: "جرابات وحماية",
          screen_protectors: "اسكرينات حماية",
          holders_stands: "حوامل واستاندات",
          accessories: "إكسسوارات عامة",
          gaming: "جيمنج",
          speakers: "سبيكرات",
          memory_storage: "ميموري وفلاشات",
        };

        const uniqueCats = Array.from(new Set(joeProducts.map((p) => String(p.category || "accessories"))));
        for (let idx = 0; idx < uniqueCats.length; idx++) {
          const catKey = uniqueCats[idx];
          const catId = `cat-${catKey.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 50)}`;
          categoryMap.set(catKey, catId);
          await db
            .insert(categories)
            .values({
              id: catId,
              nameAr: categoryNames[catKey] || catKey,
              codePrefix: catKey.slice(0, 4).toUpperCase(),
              sortOrder: idx + 1,
              isActive: true,
            })
            .onConflictDoNothing();
        }

        // Batch insert items, item_prices, warehouse_stock, stock_batches, stock_ledger
        const openingDate = new Date("2026-12-01T00:00:00.000Z");
        for (let i = 0; i < joeProducts.length; i += 100) {
          const chunk = joeProducts.slice(i, i + 100);
          const itemRows = [];
          const priceRows = [];
          const stockRows = [];
          const batchRows = [];
          const ledgerRows = [];

          for (const p of chunk) {
            const pId = String(p.id);
            const specs = (typeof p.specs === "object" && p.specs ? p.specs : {}) as Record<string, unknown>;
            const pData = (typeof specs.__product_data === "object" && specs.__product_data ? specs.__product_data : {}) as Record<string, unknown>;
            const catKey = String(p.category || "accessories");
            const catId = categoryMap.get(catKey) || null;
            const sellPrice = Number(p.price || 0);
            const costPrice = p.cost_price != null ? Number(p.cost_price) : pData.cost_price != null ? Number(pData.cost_price) : Math.round(sellPrice * 0.72 * 100) / 100;
            const qty = Math.max(0, Number(p.stock_quantity ?? 0));
            const rawCode = String(pData.source_item_code || pData.sku || specs["كود الصنف"] || "").slice(0, 75);
            const rawBarcode = String(specs["الباركود الدولي"] || pData.sku || rawCode || pId.slice(0, 24)).slice(0, 75);
            const imgs = Array.isArray(p.images) ? p.images : [];
            const itemId = `itm-${pId.slice(0, 70)}`;

            itemRows.push({
              id: itemId,
              code: rawCode || null,
              barcode: rawBarcode || null,
              nameAr: String(p.name_ar || p.name_en || pId).slice(0, 235),
              nameEn: String(p.name_en || "").slice(0, 235),
              categoryId: catId,
              unitId: "unit-piece",
              brand: String(p.brand || "").slice(0, 75),
              specsText: String(pData.description_ar || "").slice(0, 600),
              imageUrl: typeof imgs[0] === "string" ? imgs[0] : "",
              joeStoreProductId: pId,
              openingQty: String(qty),
              openingCost: String(costPrice),
              openingDate,
              weightedAvgCost: String(costPrice),
              lastPurchasePrice: String(costPrice),
              lastPurchaseNetPrice: String(costPrice),
              defaultSellPrice: String(sellPrice),
              minSellPrice: String(Math.round(sellPrice * 0.85 * 100) / 100),
              defaultDiscountPct: "0",
              reorderPoint: "3",
              isActive: Boolean(p.is_active ?? true),
            });

            priceRows.push({
              id: `ip-${itemId}-retail`.slice(0, 95),
              itemId,
              tierId: "tier-retail",
              price: String(sellPrice),
            });
            priceRows.push({
              id: `ip-${itemId}-wholesale`.slice(0, 95),
              itemId,
              tierId: "tier-wholesale",
              price: String(Math.round(sellPrice * 0.88 * 100) / 100),
            });

            stockRows.push({
              id: `ws-wh-main-${itemId}`.slice(0, 115),
              warehouseId: "wh-main",
              itemId,
              quantity: String(qty),
              reservedQuantity: "0",
            });

            if (qty > 0) {
              const totalCost = Math.round(qty * costPrice * 100) / 100;
              batchRows.push({
                id: `bat-open-${itemId}`.slice(0, 75),
                itemId,
                warehouseId: "wh-main",
                sourceType: "opening",
                sourceId: "opening",
                receivedAt: openingDate,
                initialQty: String(qty),
                remainingQty: String(qty),
                soldQty: "0",
                unitCost: String(costPrice),
                totalCost: String(totalCost),
                revenueCollected: "0",
                notes: "رصيد افتتاحي مستورد من Joe Store",
              });

              ledgerRows.push({
                id: `led-open-${itemId}`.slice(0, 75),
                itemId,
                warehouseId: "wh-main",
                movementType: "opening",
                refType: "opening",
                refId: "opening",
                refNumber: "OPEN-1",
                qtyIn: String(qty),
                qtyOut: "0",
                balanceAfter: String(qty),
                unitSellPrice: "0",
                totalSell: "0",
                unitCost: String(costPrice),
                totalCost: String(totalCost),
                profit: "0",
                notes: "رصيد افتتاحي",
                movementDate: openingDate,
                createdBy: "usr-admin",
              });
            }
          }

          await db.insert(items).values(itemRows).onConflictDoNothing();
          await db.insert(itemPrices).values(priceRows).onConflictDoNothing();
          await db.insert(warehouseStock).values(stockRows).onConflictDoNothing();
          if (batchRows.length) await db.insert(stockBatches).values(batchRows).onConflictDoNothing();
          if (ledgerRows.length) await db.insert(stockLedger).values(ledgerRows).onConflictDoNothing();
        }
        console.log(`✅ Imported ${joeProducts.length} real products into sahl_erp!`);
      } catch (err) {
        console.warn("⚠️ Skipping Joe Store backup seed:", err);
      }
    }
  }

  // Ensure fallback categories exist if backup wasn't used
  await db
    .insert(categories)
    .values([
      { id: "cat-general", nameAr: "إكسسوارات عامة", codePrefix: "ACC", sortOrder: 99, isActive: true },
      { id: "cat-cases", nameAr: "جرابات", codePrefix: "CAS", sortOrder: 1, isActive: true },
      { id: "cat-cables", nameAr: "كابلات وشواحن", codePrefix: "CAB", sortOrder: 2, isActive: true },
    ])
    .onConflictDoNothing();

  const ver = await db.execute<{ version: string }>(sql`SELECT version()`);
  console.log("🐘 Connected Postgres:", ver.rows[0]?.version);
  console.log("🎉 Seed complete!");
}

seed()
  .catch((err) => {
    console.error("❌ Seed error:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
