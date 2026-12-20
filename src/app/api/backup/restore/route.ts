import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { pool, db } from "@/db";
import { auditLogs, backupSnapshots } from "@/db/schema";
import { bumpCatalogEpoch, getAuthContext } from "@/lib/auth";
import { canPerformAction, forbiddenResponse, unauthorizedResponse } from "@/lib/rbac";

const ALLOWED_RESTORE_TABLES = [
  "app_settings",
  "feature_flags",
  "warehouses",
  "treasuries",
  "price_tiers",
  "categories",
  "units",
  "expense_categories",
  "items",
  "item_prices",
  "warehouse_stock",
  "stock_batches",
  "item_price_history",
  "accounts",
  "shifts",
  "invoices",
  "invoice_items",
  "stock_adjustments",
  "stocktakes",
  "stocktake_items",
  "stock_ledger",
  "vouchers",
  "treasury_transactions",
  "account_ledger",
  "recurring_expense_logs",
  "salesman_scans",
  "missing_items_log",
  "item_damage_complaints",
  "saved_views",
] as const;

export async function POST(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return unauthorizedResponse();
  if (!canPerformAction(ctx, "backup.manage")) return forbiddenResponse("ليس لديك صلاحية استرجاع النسخ الاحتياطية");

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "ملف النسخة الاحتياطية غير صالح" }, { status: 400 });
  }

  const mode = body.mode === "restore" ? "restore" : "preview";
  const tablesObj = body.tables as Record<string, unknown> | undefined;
  if (!tablesObj || typeof tablesObj !== "object") {
    return NextResponse.json({ error: "هيكل الملف لا يحتوي على جدول tables" }, { status: 400 });
  }

  const summary: { table: string; rows: number }[] = [];
  for (const tbl of ALLOWED_RESTORE_TABLES) {
    const arr = tablesObj[tbl];
    if (Array.isArray(arr)) {
      summary.push({ table: tbl, rows: arr.length });
    }
  }

  if (summary.length === 0) {
    return NextResponse.json({ error: "لم يتم العثور على أي جداول صالحة داخل النسخة" }, { status: 400 });
  }

  if (mode === "preview") {
    return NextResponse.json({
      ok: true,
      mode: "preview",
      project: body.project || "joe-sahl-erp",
      exportedAt: body.exportedAt || null,
      tables: summary,
      totalRows: summary.reduce((s, r) => s + r.rows, 0),
    });
  }

  // Upsert rows safely inside a transaction
  const client = await pool.connect();
  let restoredRows = 0;
  try {
    await client.query("BEGIN");
    for (const tbl of ALLOWED_RESTORE_TABLES) {
      const rows = tablesObj[tbl];
      if (!Array.isArray(rows) || rows.length === 0) continue;

      // Query allowed column names from DB to avoid SQL injection from arbitrary JSON keys
      const colMeta = await client.query(
        `SELECT column_name, data_type FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1`,
        [tbl]
      );
      const validCols = new Map<string, string>(
        colMeta.rows.map((r: { column_name: string; data_type: string }) => [r.column_name, r.data_type])
      );
      if (validCols.size === 0) continue;

      for (const rawRow of rows) {
        if (!rawRow || typeof rawRow !== "object") continue;
        const rec = rawRow as Record<string, unknown>;
        const cols = Object.keys(rec).filter((k) => validCols.has(k));
        if (cols.length === 0) continue;

        const placeholders = cols.map((c, idx) => {
          const dt = validCols.get(c);
          return dt === "jsonb" || dt === "json" ? `$${idx + 1}::jsonb` : `$${idx + 1}`;
        });
        const vals = cols.map((c) => {
          const dt = validCols.get(c);
          const v = rec[c];
          if (v === undefined) return null;
          if ((dt === "jsonb" || dt === "json") && v !== null) {
            return typeof v === "string" ? v : JSON.stringify(v);
          }
          return v;
        });
        const colSql = cols.map((c) => `"${c}"`).join(", ");
        await client.query(
          `INSERT INTO "${tbl}" (${colSql}) VALUES (${placeholders.join(", ")}) ON CONFLICT DO NOTHING`,
          vals
        );
        restoredRows += 1;
      }
    }
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    const msg = err instanceof Error ? err.message : "خطأ أثناء الاسترجاع";
    return NextResponse.json({ error: `فشل استرجاع النسخة: ${msg}` }, { status: 500 });
  } finally {
    client.release();
  }

  await bumpCatalogEpoch();
  await db.insert(backupSnapshots).values({
    id: `rst-${crypto.randomUUID().slice(0, 12)}`,
    triggerReason: "manual_json_restore",
    tablesCount: summary.length,
    totalRows: restoredRows,
    fileName: String(body.fileName || "restore.json"),
    createdBy: ctx.effectiveUser.id,
  });
  await db.insert(auditLogs).values({
    id: `aud-${crypto.randomUUID().slice(0, 16)}`,
    actorUserId: ctx.realUser.id,
    actorName: ctx.realUser.displayName,
    action: "restore_backup",
    entityType: "backup",
    afterJson: { restoredRows, tables: summary.length },
    ipAddress: ctx.clientIp,
  });

  return NextResponse.json({ ok: true, mode: "restore", restoredRows, tablesCount: summary.length });
}
