import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq, gte, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  treasuries,
  treasuryTransactions,
  vouchers,
  accounts,
  accountLedger,
  expenseCategories,
  recurringExpenseLogs,
  auditLogs,
} from "@/db/schema";
import { getAuthContext, isFeatureEnabled } from "@/lib/auth";
import {
  canAccessPage,
  canPerformAction,
  forbiddenResponse,
  isTreasuryAllowed,
  unauthorizedResponse,
} from "@/lib/rbac";
import { round2 } from "@/lib/accounting";

export async function GET(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return unauthorizedResponse();
  if (!canAccessPage(ctx, "treasury")) return forbiddenResponse();

  const treasuryId = req.nextUrl.searchParams.get("treasuryId") || "all";
  const fromStr = req.nextUrl.searchParams.get("from");
  const toStr = req.nextUrl.searchParams.get("to");
  const fromHour = req.nextUrl.searchParams.get("fromHour"); // "10:00"
  const toHour = req.nextUrl.searchParams.get("toHour"); // "20:00"
  const noteSearch = (req.nextUrl.searchParams.get("q") || "").trim().toLowerCase();

  const now = new Date();
  const startDate = fromStr
    ? new Date(`${fromStr}T${fromHour || "00:00"}:00`)
    : new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0);
  const endDate = toStr
    ? new Date(`${toStr}T${toHour || "23:59"}:59`)
    : new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59);

  const [allTreasuries, allTxs, allVouchers, expCats, accRows] = await Promise.all([
    db.select().from(treasuries).where(eq(treasuries.isActive, true)),
    db.select().from(treasuryTransactions).orderBy(desc(treasuryTransactions.txDate), desc(treasuryTransactions.createdAt)),
    db.select().from(vouchers).orderBy(desc(vouchers.voucherDate)).limit(200),
    db.select().from(expenseCategories).where(eq(expenseCategories.isActive, true)),
    db.select({ id: accounts.id, name: accounts.name }).from(accounts),
  ]);

  const allowedTreasuries = allTreasuries.filter((t) => isTreasuryAllowed(ctx, t.id));
  const allowedIds = new Set(allowedTreasuries.map((t) => t.id));
  const trMap = new Map(allTreasuries.map((t) => [t.id, t.name]));
  const accMap = new Map(accRows.map((a) => [a.id, a.name]));
  const catMap = new Map(expCats.map((c) => [c.id, c]));

  // Summary per treasury (Video 5: previous balance before startDate, in, out, current)
  const summaryMap = new Map<
    string,
    { id: string; name: string; treasuryType: string; previousBalance: number; totalIn: number; totalOut: number; balance: number }
  >();
  for (const t of allowedTreasuries) {
    summaryMap.set(t.id, {
      id: t.id,
      name: t.name,
      treasuryType: t.treasuryType,
      previousBalance: Number(t.openingBalance),
      totalIn: 0,
      totalOut: 0,
      balance: Number(t.openingBalance),
    });
  }

  const filteredTxs = [];
  for (const tx of allTxs) {
    if (!allowedIds.has(tx.treasuryId)) continue;
    const dt = new Date(tx.txDate);
    const sum = summaryMap.get(tx.treasuryId);
    const amtIn = Number(tx.amountIn);
    const amtOut = Number(tx.amountOut);

    if (dt < startDate) {
      if (sum) {
        sum.previousBalance = round2(sum.previousBalance + amtIn - amtOut);
        sum.balance = sum.previousBalance;
      }
      continue;
    }
    if (dt > endDate) continue;

    if (sum) {
      sum.totalIn = round2(sum.totalIn + amtIn);
      sum.totalOut = round2(sum.totalOut + amtOut);
      sum.balance = round2(sum.previousBalance + sum.totalIn - sum.totalOut);
    }

    if (treasuryId !== "all" && tx.treasuryId !== treasuryId) continue;
    if (noteSearch) {
      const hay = `${tx.refNumber} ${tx.notes} ${tx.accountId ? accMap.get(tx.accountId) || "" : ""}`.toLowerCase();
      if (!hay.includes(noteSearch)) continue;
    }

    filteredTxs.push({
      ...tx,
      treasuryName: trMap.get(tx.treasuryId) || "",
      accountName: tx.accountId ? accMap.get(tx.accountId) || "" : "",
      amountIn: amtIn,
      amountOut: amtOut,
      balanceAfter: Number(tx.balanceAfter),
    });
  }

  // Auto-generate current month recurring fixed expense entries (Voice 1!)
  const monthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const recEnabled = await isFeatureEnabled("recurring_expenses");
  if (recEnabled) {
    for (const c of expCats.filter((ec) => ec.isFixedMonthly)) {
      await db
        .insert(recurringExpenseLogs)
        .values({
          id: `rec-${c.id}-${monthKey}`.slice(0, 75),
          categoryId: c.id,
          monthKey,
          expectedAmount: c.defaultAmount,
          status: "pending",
        })
        .onConflictDoNothing();
    }
  }

  const recurringRows = await db
    .select()
    .from(recurringExpenseLogs)
    .where(eq(recurringExpenseLogs.monthKey, monthKey));

  return NextResponse.json({
    summary: Array.from(summaryMap.values()),
    transactions: filteredTxs,
    vouchers: allVouchers
      .filter((v) => allowedIds.has(v.treasuryId))
      .map((v) => ({
        ...v,
        amount: Number(v.amount),
        treasuryName: trMap.get(v.treasuryId) || "",
        accountName: v.accountId ? accMap.get(v.accountId) || "" : "",
        categoryName: v.categoryId ? catMap.get(v.categoryId)?.name || "" : "",
      })),
    expenseCategories: expCats.map((c) => ({ ...c, defaultAmount: Number(c.defaultAmount) })),
    recurringExpenses: recurringRows.map((r) => ({
      ...r,
      expectedAmount: Number(r.expectedAmount),
      categoryName: catMap.get(r.categoryId)?.name || "",
    })),
    monthKey,
  });
}

export async function POST(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return unauthorizedResponse();
  if (!canPerformAction(ctx, "treasury.voucher")) return forbiddenResponse();

  const body = await req.json();
  const voucherType = String(body.voucherType || "receipt"); // receipt | payment
  const targetKind = String(body.targetKind || "account"); // account | category
  const treasuryId = String(body.treasuryId || "tr-cash");
  const amount = Math.max(0, Number(body.amount || 0));

  if (!isTreasuryAllowed(ctx, treasuryId)) return forbiddenResponse("الخزينة غير مسموحة");
  if (amount <= 0) return NextResponse.json({ error: "المبلغ يجب أن يكون أكبر من صفر" }, { status: 400 });

  let categoryId = body.categoryId ? String(body.categoryId) : null;
  if (targetKind === "category" && !categoryId && body.newCategoryName) {
    const newName = String(body.newCategoryName).trim();
    if (newName) {
      categoryId = `exp-${crypto.randomUUID().slice(0, 8)}`;
      await db.insert(expenseCategories).values({
        id: categoryId,
        name: newName,
        kind: voucherType === "receipt" ? "revenue" : "expense",
        costGroup: String(body.costGroup || (voucherType === "receipt" ? "other_income" : "operating")),
        isFixedMonthly: Boolean(body.isFixedMonthly),
        defaultAmount: String(amount),
      });
    }
  }

  const accountId = targetKind === "account" && body.accountId ? String(body.accountId) : null;
  if (targetKind === "account" && !accountId) {
    return NextResponse.json({ error: "يرجى اختيار الحساب أو البند" }, { status: 400 });
  }
  if (targetKind === "category" && !categoryId) {
    return NextResponse.json({ error: "يرجى اختيار البند أو كتابة اسم بند جديد" }, { status: 400 });
  }

  const voucherId = `vch-${crypto.randomUUID().slice(0, 12)}`;
  const vDate = body.voucherDate ? new Date(body.voucherDate) : new Date();

  await db.transaction(async (tx) => {
    const inserted = await tx
      .insert(vouchers)
      .values({
        id: voucherId,
        voucherType,
        targetKind,
        accountId,
        categoryId,
        treasuryId,
        amount: String(amount),
        linkedItemId: body.linkedItemId ? String(body.linkedItemId) : null,
        notes: String(body.notes || "").trim(),
        voucherDate: vDate,
        createdBy: ctx.effectiveUser.id,
      })
      .returning({ voucherNumber: vouchers.voucherNumber });

    const vNo = String(inserted[0]?.voucherNumber || "");

    const trRes = await tx.execute<{ current_balance: string }>(
      sql`SELECT current_balance FROM treasuries WHERE id = ${treasuryId} FOR UPDATE`
    );
    const curTr = Number(trRes.rows[0]?.current_balance ?? 0);
    const amtIn = voucherType === "receipt" ? amount : 0;
    const amtOut = voucherType === "payment" ? amount : 0;
    const nextTr = round2(curTr + amtIn - amtOut);

    await tx.update(treasuries).set({ currentBalance: String(nextTr) }).where(eq(treasuries.id, treasuryId));

    await tx.insert(treasuryTransactions).values({
      id: `tt-${crypto.randomUUID().slice(0, 14)}`,
      treasuryId,
      refType: voucherType === "receipt" ? "receipt_voucher" : "payment_voucher",
      refId: voucherId,
      refNumber: vNo,
      accountId,
      amountIn: String(amtIn),
      amountOut: String(amtOut),
      balanceAfter: String(nextTr),
      notes: String(body.notes || ""),
      txDate: vDate,
      createdBy: ctx.effectiveUser.id,
    });

    if (accountId) {
      const accRes = await tx.execute<{ current_balance: string }>(
        sql`SELECT current_balance FROM accounts WHERE id = ${accountId} FOR UPDATE`
      );
      const curAcc = Number(accRes.rows[0]?.current_balance ?? 0);
      // Receipt from customer reduces debt (-amount), Payment to supplier increases our payment (+amount)
      const nextAcc = voucherType === "receipt" ? round2(curAcc - amount) : round2(curAcc + amount);
      await tx.update(accounts).set({ currentBalance: String(nextAcc) }).where(eq(accounts.id, accountId));

      await tx.insert(accountLedger).values({
        id: `al-${crypto.randomUUID().slice(0, 14)}`,
        accountId,
        refType: voucherType === "receipt" ? "receipt_voucher" : "payment_voucher",
        refId: voucherId,
        refNumber: vNo,
        debitAmount: voucherType === "payment" ? String(amount) : "0",
        creditAmount: voucherType === "receipt" ? String(amount) : "0",
        balanceAfter: String(nextAcc),
        notes: String(body.notes || (voucherType === "receipt" ? "سند قبض" : "سند صرف")),
        entryDate: vDate,
      });
    }

    if (body.recurringExpenseLogId) {
      await tx
        .update(recurringExpenseLogs)
        .set({ status: "paid", voucherId, expectedAmount: String(amount) })
        .where(eq(recurringExpenseLogs.id, String(body.recurringExpenseLogId)));
    }

    await tx.insert(auditLogs).values({
      id: `aud-${crypto.randomUUID().slice(0, 16)}`,
      actorUserId: ctx.effectiveUser.id,
      actorName: ctx.effectiveUser.displayName,
      action: `create_${voucherType}_voucher`,
      entityType: "voucher",
      entityId: voucherId,
      afterJson: { amount, targetKind, accountId, categoryId },
      ipAddress: ctx.clientIp,
    });
  });

  return NextResponse.json({ ok: true, id: voucherId });
}
