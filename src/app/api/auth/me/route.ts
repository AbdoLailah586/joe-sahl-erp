import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users, appSettings } from "@/db/schema";
import {
  getAuthContext,
  getAllFeatureFlagsMap,
  hashPassword,
  verifyPassword,
} from "@/lib/auth";
import { unauthorizedResponse } from "@/lib/rbac";
import { mergeSahlConfig, type SahlDesktopConfig } from "@/lib/sahl-config";

export async function GET() {
  const ctx = await getAuthContext();
  if (!ctx) return unauthorizedResponse();

  const [settingsRows, flags, allUsersRows] = await Promise.all([
    db.select().from(appSettings).where(eq(appSettings.id, "main")).limit(1),
    getAllFeatureFlagsMap(),
    db
      .select({
        id: users.id,
        username: users.username,
        displayName: users.displayName,
        roleTemplate: users.roleTemplate,
        isFullAdmin: users.isFullAdmin,
        isActive: users.isActive,
      })
      .from(users),
  ]);

  const activeUsersForSwitch = allUsersRows.filter((u) => u.isActive);

  const rawSettings = settingsRows[0] || null;
  return NextResponse.json({
    effectiveUser: ctx.effectiveUser,
    realUser: ctx.realUser,
    isImpersonating: ctx.isImpersonating,
    permissions: ctx.permissions,
    appSettings: rawSettings
      ? {
          ...rawSettings,
          sahlConfig: mergeSahlConfig(rawSettings.sahlConfig as Partial<SahlDesktopConfig>),
        }
      : null,
    featureFlags: flags,
    switchableUsers: activeUsersForSwitch,
  });
}

export async function PATCH(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return unauthorizedResponse();

  const body = await req.json();
  const targetUserId = ctx.effectiveUser.id;

  // Update Video 23 User Settings (number format, currency decimals, qty decimals, sound, auto-lock)
  if (body.userSettings) {
    const cur = ctx.effectiveUser.userSettings;
    const nextSettings = {
      number_format: body.userSettings.number_format ?? cur.number_format,
      show_currency_decimals:
        typeof body.userSettings.show_currency_decimals === "boolean"
          ? body.userSettings.show_currency_decimals
          : cur.show_currency_decimals,
      show_qty_decimals:
        typeof body.userSettings.show_qty_decimals === "boolean"
          ? body.userSettings.show_qty_decimals
          : cur.show_qty_decimals,
      sound_enabled:
        typeof body.userSettings.sound_enabled === "boolean"
          ? body.userSettings.sound_enabled
          : cur.sound_enabled,
      auto_lock_minutes:
        typeof body.userSettings.auto_lock_minutes === "number"
          ? Math.max(0, Math.floor(body.userSettings.auto_lock_minutes))
          : cur.auto_lock_minutes,
      default_view_mode: body.userSettings.default_view_mode ?? cur.default_view_mode,
    };

    await db
      .update(users)
      .set({ userSettings: nextSettings, updatedAt: new Date() })
      .where(eq(users.id, targetUserId));
  }

  // Change password (Video 23)
  if (body.newPassword) {
    const newPass = String(body.newPassword);
    if (newPass.length < 4) {
      return NextResponse.json({ error: "كلمة السر الجديدة يجب أن تكون 4 أحرف على الأقل" }, { status: 400 });
    }
    const row = await db.select().from(users).where(eq(users.id, targetUserId)).limit(1);
    if (!row[0]) return NextResponse.json({ error: "المستخدم غير موجود" }, { status: 404 });

    if (!ctx.realUser.isFullAdmin || targetUserId === ctx.realUser.id) {
      if (body.currentPassword) {
        const ok = await verifyPassword(String(body.currentPassword), row[0].passwordHash);
        if (!ok) {
          return NextResponse.json({ error: "كلمة السر الحالية غير صحيحة" }, { status: 400 });
        }
      }
    }

    const passwordHash = await hashPassword(newPass);
    await db
      .update(users)
      .set({ passwordHash, updatedAt: new Date() })
      .where(eq(users.id, targetUserId));
  }

  return NextResponse.json({ ok: true });
}
