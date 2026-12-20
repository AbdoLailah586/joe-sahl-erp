import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { eq, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import { accounts, accountLedger, auditLogs } from "@/db/schema";
import { bumpCatalogEpoch, getAuthContext, isFeatureEnabled } from "@/lib/auth";
import { canAccessPage, canPerformAction, forbiddenResponse, unauthorizedResponse } from "@/lib/rbac";
import { buildTextVocabContext, smartErpTextMatches } from "@/lib/nlp-search";

export async function GET(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return unauthorizedResponse();
  if (!canAccessPage(ctx, "accounts") && !canAccessPage(ctx, "pos")) return forbiddenResponse();

  const typeFilter = req.nextUrl.searchParams.get("type") || "all"; // customer | supplier | sales_rep | other | all
  const classification = req.nextUrl.searchParams.get("classification");
  const q = (req.nextUrl.searchParams.get("q") || "").trim().toLowerCase();
  const includeInactive = req.nextUrl.searchParams.get("includeInactive") === "1";
  const onlyInactive = req.nextUrl.searchParams.get("onlyInactive") === "1";
  const hideZero = req.nextUrl.searchParams.get("hideZero") === "1";
  const reviewOnly = req.nextUrl.searchParams.get("reviewOnly") === "1";
  const asOfDateParam = req.nextUrl.searchParams.get("asOfDate");

  const [rows, ledgerRows] = await Promise.all([
    db.select().from(accounts).orderBy(accounts.accountNumber),
    asOfDateParam
      ? db
          .select()
          .from(accountLedger)
          .where(lte(accountLedger.entryDate, new Date(`${asOfDateParam}T23:59:59`)))
      : Promise.resolve([]),
  ]);

  const asOfMap = new Map<string, number>();
  if (asOfDateParam) {
    for (const l of ledgerRows) {
      asOfMap.set(l.accountId, (asOfMap.get(l.accountId) ?? 0) + Number(l.debitAmount) - Number(l.creditAmount));
    }
  }

  const classifications = Array.from(
    new Set(rows.map((a) => a.classification).filter((c) => Boolean(c && c.trim())))
  );

  const accVocabCtx = q
    ? buildTextVocabContext(rows.map((a) => `${a.accountNumber} ${a.code || ""} ${a.name} ${a.phone || ""} ${a.classification || ""}`))
    : undefined;

  const filtered = rows
    .map((a) => ({
      ...a,
      effectiveBalance: asOfDateParam
        ? Math.round((asOfMap.get(a.id) ?? 0) * 100) / 100
        : Number(a.currentBalance),
    }))
    .filter((a) => {
      if (onlyInactive) {
        if (a.isActive) return false;
      } else if (!includeInactive && !a.isActive) {
        return false;
      }
      if (typeFilter !== "all" && a.accountType !== typeFilter) return false;
      if (classification && classification !== "all" && a.classification !== classification) return false;
      if (hideZero && a.effectiveBalance === 0) return false;
      if (reviewOnly && !(a.notes || "").trim()) return false;
      if (q) {
        const hay = `${a.accountNumber} ${a.code || ""} ${a.name} ${a.phone || ""} ${a.classification || ""}`;
        if (!smartErpTextMatches(q, hay, accVocabCtx)) return false;
      }
      return true;
    });

  // Positive = مدين / عليه، Negative = دائن / له
  let totalDebit = 0;
  let totalCredit = 0;
  for (const a of filtered) {
    const b = a.effectiveBalance;
    if (b > 0) totalDebit += b;
    else if (b < 0) totalCredit += Math.abs(b);
  }

  return NextResponse.json({
    accounts: filtered.map((a) => ({
      ...a,
      openingBalance: Number(a.openingBalance),
      currentBalance: a.effectiveBalance,
    })),
    classifications,
    summary: {
      totalDebit: Math.round(totalDebit * 100) / 100,
      totalCredit: Math.round(totalCredit * 100) / 100,
    },
  });
}

export async function POST(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return unauthorizedResponse();
  if (!canPerformAction(ctx, "accounts.create_edit")) return forbiddenResponse();

  const body = await req.json();
  const name = String(body.name || "").trim();
  if (!name) return NextResponse.json({ error: "اسم الحساب مطلوب" }, { status: 400 });

  // Duplicate name check including inactive accounts (Video 20)
  const existingSameName = await db
    .select({ id: accounts.id, isActive: accounts.isActive })
    .from(accounts)
    .where(sql`LOWER(${accounts.name}) = LOWER(${name})`)
    .limit(1);

  if (existingSameName[0] && !body.confirmDuplicate) {
    return NextResponse.json(
      {
        error: `يوجد حساب مسجل بنفس الاسم (${name})${existingSameName[0].isActive ? "" : " (غير نشط)"}. يُفضّل استخدام اسم مميز، أو أكد الحفظ.`,
        requiresConfirm: true,
      },
      { status: 409 }
    );
  }

  // Video 20: If phone digits entered as account name, auto-copy to phone
  let phone = String(body.phone || "").trim();
  const autoPhoneEnabled = await isFeatureEnabled("accounts_auto_phone_copy");
  if (autoPhoneEnabled && !phone && /^[0-9+\-\s]{7,20}$/.test(name)) {
    phone = name;
  }

  const accountId = `acc-${crypto.randomUUID().slice(0, 12)}`;
  const rawOpening = Number(body.openingBalance || 0);
  // debit = positive (عليه), credit = negative (له)
  const signedOpening = body.openingSide === "credit" ? -Math.abs(rawOpening) : Math.abs(rawOpening);
  const openingDate = body.openingDate ? new Date(body.openingDate) : new Date("2026-01-01T00:00:00.000Z");

  await db.transaction(async (tx) => {
    await tx.insert(accounts).values({
      id: accountId,
      code: body.code ? String(body.code).trim() : null,
      name,
      accountType: String(body.accountType || "customer"),
      classification: String(body.classification || "").trim(),
      phone,
      email: String(body.email || "").trim(),
      address1: String(body.address1 || "").trim(),
      address2: String(body.address2 || "").trim(),
      taxNumber: String(body.taxNumber || "").trim(),
      defaultPriceTierId: body.defaultPriceTierId ? String(body.defaultPriceTierId) : null,
      openingBalance: String(signedOpening),
      openingDate,
      currentBalance: String(signedOpening),
      notes: String(body.notes || "").trim(),
      isActive: body.isActive !== false,
    });

    if (signedOpening !== 0) {
      await tx.insert(accountLedger).values({
        id: `al-open-${accountId}`,
        accountId,
        refType: "opening",
        refId: "opening",
        refNumber: "OPEN",
        debitAmount: signedOpening > 0 ? String(signedOpening) : "0",
        creditAmount: signedOpening < 0 ? String(Math.abs(signedOpening)) : "0",
        balanceAfter: String(signedOpening),
        notes: "رصيد افتتاحي",
        entryDate: openingDate,
      });
    }
  });

  await bumpCatalogEpoch();
  return NextResponse.json({ ok: true, id: accountId });
}

export async function PATCH(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return unauthorizedResponse();
  if (!canPerformAction(ctx, "accounts.create_edit")) return forbiddenResponse();

  const body = await req.json();
  const id = String(body.id || "");
  if (!id) return NextResponse.json({ error: "معرف الحساب مطلوب" }, { status: 400 });

  const updates: Record<string, unknown> = { updatedAt: new Date() };
  if (body.name !== undefined) updates.name = String(body.name).trim();
  if (body.code !== undefined) updates.code = body.code ? String(body.code).trim() : null;
  if (body.accountType !== undefined) updates.accountType = String(body.accountType);
  if (body.classification !== undefined) updates.classification = String(body.classification);
  if (body.phone !== undefined) updates.phone = String(body.phone);
  if (body.email !== undefined) updates.email = String(body.email);
  if (body.address1 !== undefined) updates.address1 = String(body.address1);
  if (body.address2 !== undefined) updates.address2 = String(body.address2);
  if (body.taxNumber !== undefined) updates.taxNumber = String(body.taxNumber);
  if (body.defaultPriceTierId !== undefined) updates.defaultPriceTierId = body.defaultPriceTierId || null;
  if (body.notes !== undefined) updates.notes = String(body.notes);
  if (body.isActive !== undefined) updates.isActive = Boolean(body.isActive);

  await db.update(accounts).set(updates).where(eq(accounts.id, id));
  await bumpCatalogEpoch();
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return unauthorizedResponse();
  if (!canPerformAction(ctx, "accounts.create_edit")) return forbiddenResponse();

  const id = req.nextUrl.searchParams.get("id");
  const confirmOpening = req.nextUrl.searchParams.get("confirmOpening") === "1";
  if (!id) return NextResponse.json({ error: "معرف الحساب مطلوب" }, { status: 400 });

  const nonOpening = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(accountLedger)
    .where(sql`${accountLedger.accountId} = ${id} AND ${accountLedger.refType} <> 'opening'`);

  if ((nonOpening[0]?.count ?? 0) > 0) {
    return NextResponse.json(
      { error: "توجد حركات وفواتير مسجلة على هذا الحساب؛ لا يمكن حذفه (يمكنك تعطيله بدلاً من الحذف)." },
      { status: 409 }
    );
  }

  const accRows = await db.select().from(accounts).where(eq(accounts.id, id)).limit(1);
  if (accRows[0] && Number(accRows[0].openingBalance) !== 0 && !confirmOpening) {
    return NextResponse.json(
      { error: "يوجد رصيد افتتاحي لهذا الحساب؛ هل أنت متأكد من الحذف؟", requiresConfirm: true },
      { status: 409 }
    );
  }

  await db.delete(accounts).where(eq(accounts.id, id));
  await bumpCatalogEpoch();
  await db.insert(auditLogs).values({
    id: `aud-${crypto.randomUUID().slice(0, 16)}`,
    actorUserId: ctx.effectiveUser.id,
    actorName: ctx.effectiveUser.displayName,
    action: "delete_account",
    entityType: "account",
    entityId: id,
    ipAddress: ctx.clientIp,
  });

  return NextResponse.json({ ok: true });
}
