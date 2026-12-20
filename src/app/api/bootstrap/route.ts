import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import {
  appSettings,
  items,
  itemPrices,
  warehouseStock,
  categories,
  units,
  warehouses,
  treasuries,
  priceTiers,
  accounts,
} from "@/db/schema";
import { getAuthContext } from "@/lib/auth";
import {
  canViewCosts,
  isTreasuryAllowed,
  isWarehouseAllowed,
  stripRestrictedColumns,
  unauthorizedResponse,
} from "@/lib/rbac";

export async function GET(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return unauthorizedResponse();

  const clientEpoch = Number(req.nextUrl.searchParams.get("epoch") || "0");
  const force = req.nextUrl.searchParams.get("force") === "1";

  const settingsRows = await db.select().from(appSettings).where(eq(appSettings.id, "main")).limit(1);
  const currentEpoch = settingsRows[0]?.catalogEpoch ?? 1;

  if (!force && clientEpoch > 0 && clientEpoch === currentEpoch) {
    return NextResponse.json({ upToDate: true, catalogEpoch: currentEpoch });
  }

  const [catRows, unitRows, whRows, trRows, tierRows, itemRows, priceRows, stockRows, accountRows] =
    await Promise.all([
      db.select().from(categories).where(eq(categories.isActive, true)),
      db.select().from(units).where(eq(units.isActive, true)),
      db.select().from(warehouses).where(eq(warehouses.isActive, true)),
      db.select().from(treasuries).where(eq(treasuries.isActive, true)),
      db.select().from(priceTiers).where(eq(priceTiers.isActive, true)),
      db.select().from(items),
      db.select().from(itemPrices),
      db.select().from(warehouseStock),
      db.select().from(accounts).where(eq(accounts.isActive, true)),
    ]);

  const catMap = new Map(catRows.map((c) => [c.id, c.nameAr]));
  const unitMap = new Map(unitRows.map((u) => [u.id, u.nameAr]));
  const priceMap = new Map<string, Record<string, number>>();
  for (const p of priceRows) {
    const obj = priceMap.get(p.itemId) ?? {};
    obj[p.tierId] = Number(p.price);
    priceMap.set(p.itemId, obj);
  }

  const allowedWhIds = new Set(whRows.filter((w) => isWarehouseAllowed(ctx, w.id)).map((w) => w.id));
  const stockMap = new Map<string, { qty: number; reserved: number; byWh: Record<string, { qty: number; reserved: number }> }>();
  for (const s of stockRows) {
    if (!allowedWhIds.has(s.warehouseId)) continue;
    const prev = stockMap.get(s.itemId) ?? { qty: 0, reserved: 0, byWh: {} };
    const q = Number(s.quantity || 0);
    const r = Number(s.reservedQuantity || 0);
    prev.qty += q;
    prev.reserved += r;
    prev.byWh[s.warehouseId] = { qty: q, reserved: r };
    stockMap.set(s.itemId, prev);
  }

  const showCosts = canViewCosts(ctx);
  const categoryScope = ctx.permissions.dataScope.category_ids;

  const rawItems = itemRows
    .filter((i) => categoryScope === "all" || (i.categoryId && categoryScope.includes(i.categoryId)))
    .map((i) => {
      const st = stockMap.get(i.id) ?? { qty: 0, reserved: 0, byWh: {} };
      const base: Record<string, unknown> = {
        id: i.id,
        itemNumber: i.itemNumber,
        code: i.code,
        barcode: i.barcode,
        nameAr: i.nameAr,
        nameEn: i.nameEn,
        categoryId: i.categoryId,
        categoryName: i.categoryId ? catMap.get(i.categoryId) || "عام" : "عام",
        unitId: i.unitId,
        unitName: i.unitId ? unitMap.get(i.unitId) || "قطعة" : "قطعة",
        defaultSellPrice: Number(i.defaultSellPrice),
        minSellPrice: Number(i.minSellPrice),
        defaultDiscountPct: Number(i.defaultDiscountPct),
        reorderPoint: Number(i.reorderPoint ?? 3),
        lastPurchaseAt: i.lastPurchaseAt,
        specsText: i.specsText || "",
        quantity: st.qty,
        reservedQuantity: st.reserved,
        stockByWarehouse: st.byWh,
        tierPrices: priceMap.get(i.id) ?? { "tier-retail": Number(i.defaultSellPrice) },
        joeStoreProductId: i.joeStoreProductId,
        isActive: i.isActive,
      };
      if (showCosts) {
        base.weightedAvgCost = Number(i.weightedAvgCost);
        base.lastPurchasePrice = Number(i.lastPurchasePrice);
        base.lastPurchaseNetPrice = Number(i.lastPurchaseNetPrice);
      }
      return base;
    });

  const strippedItems = stripRestrictedColumns(ctx, "items", rawItems);

  const filteredWarehouses = whRows.filter((w) => isWarehouseAllowed(ctx, w.id));
  const filteredTreasuries = trRows.filter((t) => isTreasuryAllowed(ctx, t.id));

  return NextResponse.json({
    upToDate: false,
    catalogEpoch: currentEpoch,
    cachedAt: Date.now(),
    items: strippedItems,
    accounts: accountRows.map((a) => ({
      id: a.id,
      accountNumber: a.accountNumber,
      code: a.code,
      name: a.name,
      accountType: a.accountType,
      phone: a.phone,
      defaultPriceTierId: a.defaultPriceTierId,
      currentBalance: Number(a.currentBalance),
      notes: a.notes,
      isActive: a.isActive,
    })),
    categories: catRows.map((c) => ({ id: c.id, nameAr: c.nameAr })),
    warehouses: filteredWarehouses.map((w) => ({ id: w.id, name: w.name, isDefault: w.isDefault })),
    treasuries: filteredTreasuries.map((t) => ({
      id: t.id,
      name: t.name,
      treasuryType: t.treasuryType,
      isDefault: t.isDefault,
    })),
    priceTiers: tierRows.sort((a, b) => a.sortOrder - b.sortOrder).map((t) => ({
      id: t.id,
      code: t.code,
      nameAr: t.nameAr,
    })),
    units: unitRows.map((u) => ({ id: u.id, nameAr: u.nameAr })),
  });
}
