import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users, userPermissions, auditLogs } from "@/db/schema";
import {
  createSession,
  verifyPassword,
  extractClientIp,
  checkIpRestriction,
} from "@/lib/auth";
import { ROLE_PRESETS } from "@/lib/constants";
import crypto from "node:crypto";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const username = String(body.username || "").trim().toLowerCase();
    const password = String(body.password || "");
    const pinCode = body.pinCode ? String(body.pinCode).trim() : "";

    if (!username || (!password && !pinCode)) {
      return NextResponse.json({ error: "يرجى إدخال اسم المستخدم وكلمة المرور" }, { status: 400 });
    }

    const found = await db.select().from(users).where(eq(users.username, username)).limit(1);
    const user = found[0];
    if (!user || !user.isActive) {
      return NextResponse.json({ error: "اسم المستخدم غير موجود أو الحساب معطّل" }, { status: 401 });
    }

    let valid = false;
    if (password) {
      valid = await verifyPassword(password, user.passwordHash);
    } else if (pinCode && user.pinCode) {
      valid = user.pinCode === pinCode;
    }

    if (!valid) {
      return NextResponse.json({ error: "كلمة المرور أو رمز الدخول غير صحيح" }, { status: 401 });
    }

    const clientIp = extractClientIp(req.headers);
    const permRows = await db.select().from(userPermissions).where(eq(userPermissions.userId, user.id)).limit(1);
    const preset = ROLE_PRESETS[user.roleTemplate] || ROLE_PRESETS.cashier;
    const perms = permRows[0]
      ? {
          allowedPages: permRows[0].allowedPages,
          allowedTabs: permRows[0].allowedTabs,
          columnRules: permRows[0].columnRules,
          actionPermissions: permRows[0].actionPermissions,
          dataScope: permRows[0].dataScope,
        }
      : preset;

    const ipAllowed = await checkIpRestriction(
      {
        id: user.id,
        username: user.username,
        displayName: user.displayName,
        roleTemplate: user.roleTemplate,
        isFullAdmin: user.isFullAdmin,
        isActive: user.isActive,
        allowedIps: user.allowedIps || [],
        userSettings: user.userSettings,
        commissionEnabled: user.commissionEnabled,
        commissionType: user.commissionType,
        commissionRate: Number(user.commissionRate || 0),
      },
      perms,
      clientIp
    );

    if (!ipAllowed) {
      return NextResponse.json(
        { error: `الدخول مقيّد بعناوين IP محددة. عنوانك الحالي (${clientIp}) غير مصرح له.` },
        { status: 403 }
      );
    }

    await createSession(user.id, clientIp);

    await db.insert(auditLogs).values({
      id: `aud-${crypto.randomUUID().slice(0, 16)}`,
      actorUserId: user.id,
      actorName: user.displayName,
      action: "login",
      entityType: "user",
      entityId: user.id,
      ipAddress: clientIp,
    });

    return NextResponse.json({
      ok: true,
      user: {
        id: user.id,
        username: user.username,
        displayName: user.displayName,
        isFullAdmin: user.isFullAdmin,
        roleTemplate: user.roleTemplate,
      },
    });
  } catch (err) {
    console.error("Login error:", err);
    return NextResponse.json({ error: "حدث خطأ أثناء تسجيل الدخول" }, { status: 500 });
  }
}
