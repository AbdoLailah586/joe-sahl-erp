import crypto from "node:crypto";
import { cookies, headers } from "next/headers";
import { eq, and, gt } from "drizzle-orm";
import bcrypt from "bcryptjs";
import { db } from "@/db";
import {
  users,
  userPermissions,
  userSessions,
  featureFlags,
  appSettings,
  type UserColumnRule,
  type UserDataScope,
  type UserSettingsJson,
} from "@/db/schema";
import { ROLE_PRESETS } from "@/lib/constants";

export const SESSION_COOKIE_NAME = "sahl_session";
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 14; // 14 days

function getSessionSecret(): string {
  return process.env.SESSION_SECRET || "dev-sahl-fallback-secret-change-in-prod";
}

export function hashToken(rawToken: string): string {
  return crypto.createHmac("sha256", getSessionSecret()).update(rawToken).digest("hex");
}

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, 10);
}

export async function verifyPassword(plain: string, hashed: string): Promise<boolean> {
  return bcrypt.compare(plain, hashed);
}

export interface EffectivePermissions {
  allowedPages: string[];
  allowedTabs: Record<string, string[]>;
  columnRules: Record<string, UserColumnRule>;
  actionPermissions: Record<string, boolean | number>;
  dataScope: UserDataScope;
}

export interface AuthUser {
  id: string;
  username: string;
  displayName: string;
  roleTemplate: string;
  isFullAdmin: boolean;
  isActive: boolean;
  allowedIps: string[];
  userSettings: UserSettingsJson;
  commissionEnabled: boolean;
  commissionType: string;
  commissionRate: number;
}

export interface AuthContext {
  sessionTokenHash: string;
  realUser: AuthUser;
  effectiveUser: AuthUser;
  permissions: EffectivePermissions;
  isImpersonating: boolean;
  clientIp: string;
}

export function extractClientIp(hdrs: Headers): string {
  const fwd = hdrs.get("x-forwarded-for");
  if (fwd) {
    return fwd.split(",")[0].trim();
  }
  return hdrs.get("x-real-ip")?.trim() || "127.0.0.1";
}

function buildAdminPermissions(): EffectivePermissions {
  const p = ROLE_PRESETS.full_admin;
  return {
    allowedPages: p.allowedPages,
    allowedTabs: p.allowedTabs,
    columnRules: p.columnRules,
    actionPermissions: p.actionPermissions,
    dataScope: p.dataScope,
  };
}

function mapDbUser(u: typeof users.$inferSelect): AuthUser {
  return {
    id: u.id,
    username: u.username,
    displayName: u.displayName,
    roleTemplate: u.roleTemplate,
    isFullAdmin: u.isFullAdmin,
    isActive: u.isActive,
    allowedIps: u.allowedIps || [],
    userSettings: u.userSettings,
    commissionEnabled: u.commissionEnabled,
    commissionType: u.commissionType,
    commissionRate: Number(u.commissionRate || 0),
  };
}

export async function createSession(userId: string, clientIp: string): Promise<string> {
  const rawToken = crypto.randomBytes(32).toString("hex");
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

  await db.insert(userSessions).values({
    tokenHash,
    userId,
    ipAddress: clientIp,
    expiresAt,
  });

  const hdrs = await headers();
  const proto = hdrs.get("x-forwarded-proto") || "";
  const origin = hdrs.get("origin") || hdrs.get("referer") || "";
  const isHttps = proto.split(",")[0]?.trim() === "https" || origin.startsWith("https://");

  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: isHttps,
    path: "/",
    expires: expiresAt,
  });

  return rawToken;
}

export async function destroyCurrentSession(): Promise<void> {
  const cookieStore = await cookies();
  const raw = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (raw) {
    await db.delete(userSessions).where(eq(userSessions.tokenHash, hashToken(raw)));
  }
  cookieStore.delete(SESSION_COOKIE_NAME);
}

export async function getAuthContext(): Promise<AuthContext | null> {
  const cookieStore = await cookies();
  const raw = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!raw) return null;

  const tokenHash = hashToken(raw);
  const now = new Date();
  const sessionRows = await db
    .select()
    .from(userSessions)
    .where(and(eq(userSessions.tokenHash, tokenHash), gt(userSessions.expiresAt, now)))
    .limit(1);

  const session = sessionRows[0];
  if (!session) return null;

  const realRows = await db.select().from(users).where(eq(users.id, session.userId)).limit(1);
  const realDb = realRows[0];
  if (!realDb || !realDb.isActive) return null;

  const realUser = mapDbUser(realDb);
  let effectiveUser = realUser;
  let isImpersonating = false;

  if (realUser.isFullAdmin && session.impersonatingUserId && session.impersonatingUserId !== realUser.id) {
    const targetRows = await db
      .select()
      .from(users)
      .where(eq(users.id, session.impersonatingUserId))
      .limit(1);
    if (targetRows[0]) {
      effectiveUser = mapDbUser(targetRows[0]);
      isImpersonating = true;
    }
  }

  let permissions: EffectivePermissions;
  if (effectiveUser.isFullAdmin) {
    permissions = buildAdminPermissions();
  } else {
    const permRows = await db
      .select()
      .from(userPermissions)
      .where(eq(userPermissions.userId, effectiveUser.id))
      .limit(1);
    const perm = permRows[0];
    if (perm) {
      permissions = {
        allowedPages: perm.allowedPages || [],
        allowedTabs: perm.allowedTabs || {},
        columnRules: perm.columnRules || {},
        actionPermissions: perm.actionPermissions || {},
        dataScope: perm.dataScope,
      };
    } else {
      const fallback = ROLE_PRESETS[effectiveUser.roleTemplate] || ROLE_PRESETS.cashier;
      permissions = {
        allowedPages: fallback.allowedPages,
        allowedTabs: fallback.allowedTabs,
        columnRules: fallback.columnRules,
        actionPermissions: fallback.actionPermissions,
        dataScope: fallback.dataScope,
      };
    }
  }

  const hdrs = await headers();
  const clientIp = extractClientIp(hdrs);

  return {
    sessionTokenHash: tokenHash,
    realUser,
    effectiveUser,
    permissions,
    isImpersonating,
    clientIp,
  };
}

export async function isFeatureEnabled(flagKey: string): Promise<boolean> {
  const rows = await db
    .select({ isEnabled: featureFlags.isEnabled })
    .from(featureFlags)
    .where(eq(featureFlags.key, flagKey))
    .limit(1);
  return rows[0]?.isEnabled ?? true;
}

export async function getAllFeatureFlagsMap(): Promise<Record<string, boolean>> {
  const rows = await db.select().from(featureFlags);
  return Object.fromEntries(rows.map((r) => [r.key, r.isEnabled]));
}

export async function checkIpRestriction(user: AuthUser, permissions: EffectivePermissions, clientIp: string): Promise<boolean> {
  if (user.isFullAdmin) return true;
  const globalIpFlag = await isFeatureEnabled("ip_allowlist_global");
  if (!globalIpFlag && !permissions.dataScope.enforce_ip_allowlist) {
    return true;
  }
  if (!permissions.dataScope.enforce_ip_allowlist && (!user.allowedIps || user.allowedIps.length === 0)) {
    return true;
  }
  if (!user.allowedIps || user.allowedIps.length === 0) return false;
  return user.allowedIps.includes(clientIp) || user.allowedIps.includes("*");
}

export async function bumpCatalogEpoch(): Promise<void> {
  const rows = await db.select({ catalogEpoch: appSettings.catalogEpoch }).from(appSettings).where(eq(appSettings.id, "main")).limit(1);
  const next = (rows[0]?.catalogEpoch ?? 1) + 1;
  await db
    .update(appSettings)
    .set({ catalogEpoch: next, updatedAt: new Date() })
    .where(eq(appSettings.id, "main"));
}
