import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import {
  appSettings,
  featureFlags,
  warehouses,
  treasuries,
  priceTiers,
  categories,
  units,
  expenseCategories,
  auditLogs,
} from "@/db/schema";
import { bumpCatalogEpoch, getAuthContext } from "@/lib/auth";
import { canPerformAction, forbiddenResponse, unauthorizedResponse } from "@/lib/rbac";
import { mergeSahlConfig, type SahlDesktopConfig } from "@/lib/sahl-config";

export async function GET() {
  const ctx = await getAuthContext();
  if (!ctx) return unauthorizedResponse();

  const [settingsRows, flags, whs, trs, tiers, cats, unitRows, expCats] = await Promise.all([
    db.select().from(appSettings).where(eq(appSettings.id, "main")).limit(1),
    db.select().from(featureFlags),
    db.select().from(warehouses),
    db.select().from(treasuries),
    db.select().from(priceTiers),
    db.select().from(categories),
    db.select().from(units),
    db.select().from(expenseCategories),
  ]);

  const rawSettings = settingsRows[0] || null;
  const mergedSettings = rawSettings
    ? {
        ...rawSettings,
        sahlConfig: mergeSahlConfig(rawSettings.sahlConfig as Partial<SahlDesktopConfig>),
      }
    : null;

  return NextResponse.json({
    settings: mergedSettings,
    featureFlags: flags,
    warehouses: whs,
    treasuries: trs,
    priceTiers: tiers.sort((a, b) => a.sortOrder - b.sortOrder),
    categories: cats,
    units: unitRows,
    expenseCategories: expCats,
  });
}

export async function PATCH(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return unauthorizedResponse();
  if (!canPerformAction(ctx, "settings.manage")) {
    return forbiddenResponse("ليس لديك صلاحية تعديل إعدادات النظام والميزات");
  }

  const body = await req.json();

  if (body.sahlConfig) {
    const existingRows = await db.select({ sahlConfig: appSettings.sahlConfig }).from(appSettings).where(eq(appSettings.id, "main")).limit(1);
    const currentCfg = mergeSahlConfig(existingRows[0]?.sahlConfig as Partial<SahlDesktopConfig>);
    const patch = body.sahlConfig as Partial<SahlDesktopConfig>;
    const nextCfg = mergeSahlConfig({
      ...currentCfg,
      ...patch,
      printOptions: { ...currentCfg.printOptions, ...(patch.printOptions || {}) },
      barcodeConfig: { ...currentCfg.barcodeConfig, ...(patch.barcodeConfig || {}) },
      templateDefaults: { ...currentCfg.templateDefaults, ...(patch.templateDefaults || {}) },
      touchPanel: { ...currentCfg.touchPanel, ...(patch.touchPanel || {}) },
      inquiryFields: { ...currentCfg.inquiryFields, ...(patch.inquiryFields || {}) },
    });
    await db
      .update(appSettings)
      .set({ sahlConfig: nextCfg as unknown as Record<string, unknown>, updatedAt: new Date() })
      .where(eq(appSettings.id, "main"));
  }

  if (body.appSettings) {
    const s = body.appSettings;
    await db
      .update(appSettings)
      .set({
        businessName: s.businessName,
        businessPhone: s.businessPhone,
        businessAddress: s.businessAddress,
        taxNumber: s.taxNumber,
        receiptFooter: s.receiptFooter,
        currencySymbol: s.currencySymbol,
        taxEnabled: Boolean(s.taxEnabled),
        defaultTaxRate: String(Number(s.defaultTaxRate ?? 14)),
        printerWidth: s.printerWidth || "80mm",
        joeStoreSyncEnabled: Boolean(s.joeStoreSyncEnabled),
        joeStoreHideWhenZero: Boolean(s.joeStoreHideWhenZero),
        joeStoreSafetyBuffer: Math.max(0, Number(s.joeStoreSafetyBuffer ?? 0)),
        joeStoreSyncPrices: Boolean(s.joeStoreSyncPrices),
        autoBackupEnabled: Boolean(s.autoBackupEnabled),
        updatedAt: new Date(),
      })
      .where(eq(appSettings.id, "main"));
  }

  if (body.toggleFlag) {
    const { key, isEnabled } = body.toggleFlag;
    await db
      .update(featureFlags)
      .set({ isEnabled: Boolean(isEnabled), updatedAt: new Date() })
      .where(eq(featureFlags.key, String(key)));
  }

  if (Array.isArray(body.bulkFlags)) {
    for (const f of body.bulkFlags) {
      await db
        .update(featureFlags)
        .set({ isEnabled: Boolean(f.isEnabled), updatedAt: new Date() })
        .where(eq(featureFlags.key, String(f.key)));
    }
  }

  if (body.upsertPriceTier) {
    const t = body.upsertPriceTier;
    const id = t.id || `tier-${crypto.randomUUID().slice(0, 8)}`;
    await db
      .insert(priceTiers)
      .values({
        id,
        code: t.code || id,
        nameAr: String(t.nameAr),
        sortOrder: Number(t.sortOrder ?? 10),
        isActive: t.isActive !== false,
      })
      .onConflictDoUpdate({
        target: priceTiers.id,
        set: { nameAr: String(t.nameAr), isActive: t.isActive !== false, sortOrder: Number(t.sortOrder ?? 10) },
      });
  }

  if (body.upsertWarehouse) {
    const w = body.upsertWarehouse;
    const id = w.id || `wh-${crypto.randomUUID().slice(0, 8)}`;
    await db
      .insert(warehouses)
      .values({ id, name: String(w.name), location: String(w.location || ""), isActive: w.isActive !== false })
      .onConflictDoUpdate({
        target: warehouses.id,
        set: { name: String(w.name), location: String(w.location || ""), isActive: w.isActive !== false },
      });
  }

  if (body.upsertTreasury) {
    const tr = body.upsertTreasury;
    const id = tr.id || `tr-${crypto.randomUUID().slice(0, 8)}`;
    await db
      .insert(treasuries)
      .values({
        id,
        name: String(tr.name),
        treasuryType: tr.treasuryType || "cash",
        isActive: tr.isActive !== false,
        openingBalance: String(Number(tr.openingBalance ?? 0)),
        currentBalance: String(Number(tr.openingBalance ?? 0)),
      })
      .onConflictDoUpdate({
        target: treasuries.id,
        set: { name: String(tr.name), treasuryType: tr.treasuryType || "cash", isActive: tr.isActive !== false },
      });
  }

  if (body.upsertExpenseCategory) {
    const ec = body.upsertExpenseCategory;
    const id = ec.id || `exp-${crypto.randomUUID().slice(0, 8)}`;
    await db
      .insert(expenseCategories)
      .values({
        id,
        name: String(ec.name),
        kind: ec.kind || "expense",
        costGroup: ec.costGroup || "operating",
        isFixedMonthly: Boolean(ec.isFixedMonthly),
        defaultAmount: String(Number(ec.defaultAmount ?? 0)),
        isActive: ec.isActive !== false,
      })
      .onConflictDoUpdate({
        target: expenseCategories.id,
        set: {
          name: String(ec.name),
          kind: ec.kind || "expense",
          costGroup: ec.costGroup || "operating",
          isFixedMonthly: Boolean(ec.isFixedMonthly),
          defaultAmount: String(Number(ec.defaultAmount ?? 0)),
          isActive: ec.isActive !== false,
        },
      });
  }

  await bumpCatalogEpoch();
  await db.insert(auditLogs).values({
    id: `aud-${crypto.randomUUID().slice(0, 16)}`,
    actorUserId: ctx.realUser.id,
    actorName: ctx.realUser.displayName,
    action: "update_settings",
    entityType: "settings",
    afterJson: body,
    ipAddress: ctx.clientIp,
  });

  return NextResponse.json({ ok: true });
}
