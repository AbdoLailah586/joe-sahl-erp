import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { userSessions } from "@/db/schema";
import { getAuthContext } from "@/lib/auth";
import { forbiddenResponse, unauthorizedResponse } from "@/lib/rbac";

export async function POST(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return unauthorizedResponse();
  if (!ctx.realUser.isFullAdmin) {
    return forbiddenResponse("معاينة صلاحيات المستخدمين متاحة لمدير النظام الكامل فقط");
  }

  const body = await req.json();
  const targetUserId = body.targetUserId ? String(body.targetUserId) : null;

  await db
    .update(userSessions)
    .set({ impersonatingUserId: targetUserId })
    .where(eq(userSessions.tokenHash, ctx.sessionTokenHash));

  return NextResponse.json({ ok: true, impersonatingUserId: targetUserId });
}
