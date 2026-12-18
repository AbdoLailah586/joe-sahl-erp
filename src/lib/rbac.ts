import { NextResponse } from "next/server";
import type { AuthContext } from "@/lib/auth";
import { SCREEN_COLUMNS_CATALOG } from "@/lib/constants";

export function canAccessPage(ctx: AuthContext, pageKey: string): boolean {
  if (ctx.effectiveUser.isFullAdmin) return true;
  return ctx.permissions.allowedPages.includes(pageKey);
}

export function canAccessTab(ctx: AuthContext, pageKey: string, tabKey: string): boolean {
  if (ctx.effectiveUser.isFullAdmin) return true;
  if (!canAccessPage(ctx, pageKey)) return false;
  const tabs = ctx.permissions.allowedTabs[pageKey];
  if (!tabs) return true;
  return tabs.includes(tabKey);
}

export function canPerformAction(ctx: AuthContext, actionKey: string): boolean {
  if (ctx.effectiveUser.isFullAdmin) return true;
  return Boolean(ctx.permissions.actionPermissions[actionKey]);
}

export function canEditAnyItemField(ctx: AuthContext): boolean {
  return (
    canPerformAction(ctx, "items.edit") ||
    canPerformAction(ctx, "items.edit_price") ||
    canPerformAction(ctx, "items.edit_name") ||
    canPerformAction(ctx, "items.edit_quantity") ||
    canPerformAction(ctx, "items.edit_barcode")
  );
}

export function getMaxDiscountPct(ctx: AuthContext): number {
  if (ctx.effectiveUser.isFullAdmin) return 100;
  const val = ctx.permissions.actionPermissions["pos.max_discount_pct"];
  return typeof val === "number" ? val : 0;
}

export function canViewCosts(ctx: AuthContext): boolean {
  if (ctx.effectiveUser.isFullAdmin) return true;
  return Boolean(ctx.permissions.actionPermissions["items.view_cost"]);
}

export function getHiddenColumns(ctx: AuthContext, screenKey: string): Set<string> {
  if (ctx.effectiveUser.isFullAdmin) return new Set();
  const hidden = new Set(ctx.permissions.columnRules[screenKey]?.hidden ?? []);
  if (!canViewCosts(ctx)) {
    const catalog = SCREEN_COLUMNS_CATALOG[screenKey] ?? [];
    for (const col of catalog) {
      if (col.isCostSensitive) hidden.add(col.key);
    }
  }
  return hidden;
}

export function stripRestrictedColumns<T extends Record<string, unknown>>(
  ctx: AuthContext,
  screenKey: string,
  rows: T[]
): T[] {
  const hidden = getHiddenColumns(ctx, screenKey);
  if (hidden.size === 0) return rows;
  return rows.map((row) => {
    const copy: Record<string, unknown> = { ...row };
    for (const col of hidden) {
      delete copy[col];
    }
    return copy as T;
  });
}

export function isWarehouseAllowed(ctx: AuthContext, warehouseId: string): boolean {
  if (ctx.effectiveUser.isFullAdmin) return true;
  const scope = ctx.permissions.dataScope.warehouse_ids;
  return scope === "all" || scope.includes(warehouseId);
}

export function isTreasuryAllowed(ctx: AuthContext, treasuryId: string): boolean {
  if (ctx.effectiveUser.isFullAdmin) return true;
  const scope = ctx.permissions.dataScope.treasury_ids;
  return scope === "all" || scope.includes(treasuryId);
}

export function unauthorizedResponse(msg = "غير مصرح — يرجى تسجيل الدخول") {
  return NextResponse.json({ error: msg }, { status: 401 });
}

export function forbiddenResponse(msg = "ليس لديك صلاحية لتنفيذ هذا الإجراء أو عرض هذه البيانات") {
  return NextResponse.json({ error: msg }, { status: 403 });
}
