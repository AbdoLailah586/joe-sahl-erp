import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users, userPermissions, auditLogs } from "@/db/schema";
import { getAuthContext, hashPassword } from "@/lib/auth";
import { canPerformAction, forbiddenResponse, unauthorizedResponse } from "@/lib/rbac";
import { ROLE_PRESETS } from "@/lib/constants";

export async function GET() {
  const ctx = await getAuthContext();
  if (!ctx) return unauthorizedResponse();
  if (!canPerformAction(ctx, "settings.manage")) {
    return forbiddenResponse("صلاحية إدارة المستخدمين غير متاحة");
  }

  const [allUsers, allPerms] = await Promise.all([db.select().from(users), db.select().from(userPermissions)]);
  const permMap = new Map(allPerms.map((p) => [p.userId, p]));

  return NextResponse.json({
    users: allUsers.map((u) => {
      const p = permMap.get(u.id);
      const fallback = ROLE_PRESETS[u.roleTemplate] || ROLE_PRESETS.cashier;
      return {
        id: u.id,
        username: u.username,
        displayName: u.displayName,
        pinCode: u.pinCode,
        roleTemplate: u.roleTemplate,
        isFullAdmin: u.isFullAdmin,
        isActive: u.isActive,
        allowedIps: u.allowedIps,
        userSettings: u.userSettings,
        commissionEnabled: u.commissionEnabled,
        commissionType: u.commissionType,
        commissionRate: Number(u.commissionRate || 0),
        permissions: p
          ? {
              allowedPages: p.allowedPages,
              allowedTabs: p.allowedTabs,
              columnRules: p.columnRules,
              actionPermissions: p.actionPermissions,
              dataScope: p.dataScope,
            }
          : fallback,
      };
    }),
  });
}

export async function POST(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return unauthorizedResponse();
  if (!canPerformAction(ctx, "settings.manage")) {
    return forbiddenResponse("ليس لديك صلاحية إنشاء أو تعديل المستخدمين");
  }

  const body = await req.json();
  const id = body.id || `usr-${crypto.randomUUID().slice(0, 10)}`;
  const username = String(body.username || "").trim().toLowerCase();
  const displayName = String(body.displayName || "").trim();
  const roleTemplate = String(body.roleTemplate || "cashier");
  const isFullAdmin = Boolean(body.isFullAdmin);

  if (!username || !displayName) {
    return NextResponse.json({ error: "اسم المستخدم والاسم المعروض مطلوبان" }, { status: 400 });
  }

  const existing = await db.select().from(users).where(eq(users.id, id)).limit(1);
  if (existing[0]) {
    const updates: Record<string, unknown> = {
      username,
      displayName,
      pinCode: body.pinCode ?? existing[0].pinCode,
      roleTemplate,
      isFullAdmin,
      isActive: body.isActive !== false,
      allowedIps: Array.isArray(body.allowedIps) ? body.allowedIps : existing[0].allowedIps,
      commissionEnabled: Boolean(body.commissionEnabled),
      commissionType: String(body.commissionType || "percentage_sales"),
      commissionRate: String(Number(body.commissionRate ?? 0)),
      updatedAt: new Date(),
    };
    if (body.password) {
      updates.passwordHash = await hashPassword(String(body.password));
    }
    await db.update(users).set(updates).where(eq(users.id, id));
  } else {
    const passwordHash = await hashPassword(String(body.password || "123456"));
    await db.insert(users).values({
      id,
      username,
      displayName,
      passwordHash,
      pinCode: body.pinCode || null,
      roleTemplate,
      isFullAdmin,
      isActive: body.isActive !== false,
      allowedIps: Array.isArray(body.allowedIps) ? body.allowedIps : [],
      commissionEnabled: Boolean(body.commissionEnabled),
      commissionType: String(body.commissionType || "percentage_sales"),
      commissionRate: String(Number(body.commissionRate ?? 0)),
    });
  }

  if (!isFullAdmin) {
    const preset = ROLE_PRESETS[roleTemplate] || ROLE_PRESETS.cashier;
    const perm = body.permissions || preset;
    await db
      .insert(userPermissions)
      .values({
        userId: id,
        allowedPages: perm.allowedPages || preset.allowedPages,
        allowedTabs: perm.allowedTabs || preset.allowedTabs,
        columnRules: perm.columnRules || preset.columnRules,
        actionPermissions: perm.actionPermissions || preset.actionPermissions,
        dataScope: perm.dataScope || preset.dataScope,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: userPermissions.userId,
        set: {
          allowedPages: perm.allowedPages || preset.allowedPages,
          allowedTabs: perm.allowedTabs || preset.allowedTabs,
          columnRules: perm.columnRules || preset.columnRules,
          actionPermissions: perm.actionPermissions || preset.actionPermissions,
          dataScope: perm.dataScope || preset.dataScope,
          updatedAt: new Date(),
        },
      });
  }

  await db.insert(auditLogs).values({
    id: `aud-${crypto.randomUUID().slice(0, 16)}`,
    actorUserId: ctx.realUser.id,
    actorName: ctx.realUser.displayName,
    action: existing[0] ? "update_user" : "create_user",
    entityType: "user",
    entityId: id,
    ipAddress: ctx.clientIp,
  });

  return NextResponse.json({ ok: true, id });
}
