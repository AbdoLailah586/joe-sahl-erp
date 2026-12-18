import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { desc } from "drizzle-orm";
import { db, pool } from "@/db";
import { backupSnapshots } from "@/db/schema";
import { getAuthContext } from "@/lib/auth";
import { canPerformAction, forbiddenResponse, unauthorizedResponse } from "@/lib/rbac";

const EXPORT_TABLES = [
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
];

export async function GET(req: NextRequest) {
  const ctx = await getAuthContext();
  if (!ctx) return unauthorizedResponse();

  const download = req.nextUrl.searchParams.get("download"); // json | sql
  if (!download) {
    const snapshots = await db.select().from(backupSnapshots).orderBy(desc(backupSnapshots.createdAt)).limit(30);
    return NextResponse.json({ snapshots });
  }

  if (!canPerformAction(ctx, "backup.manage")) return forbiddenResponse();

  const dump: Record<string, unknown[]> = {};
  let totalRows = 0;

  for (const tbl of EXPORT_TABLES) {
    const res = await pool.query(`SELECT * FROM "${tbl}"`);
    dump[tbl] = res.rows;
    totalRows += res.rows.length;
  }

  const stamp = new Date().toISOString().slice(0, 19).replace(/:/g, "-");
  const fileName = `joe-sahl-erp-backup-${stamp}.${download === "sql" ? "sql" : "json"}`;

  await db.insert(backupSnapshots).values({
    id: `bkp-${crypto.randomUUID().slice(0, 12)}`,
    triggerReason: `manual_${download}_export`,
    tablesCount: EXPORT_TABLES.length,
    totalRows,
    fileName,
    createdBy: ctx.effectiveUser.id,
  });

  if (download === "sql") {
    const sqlLines = [
      `-- JOE SAHL ERP PostgreSQL Backup`,
      `-- Generated at: ${new Date().toISOString()}`,
      `-- Tables: ${EXPORT_TABLES.length} | Total rows: ${totalRows}`,
      `BEGIN;`,
    ];
    for (const tbl of EXPORT_TABLES) {
      const rows = dump[tbl];
      if (!rows.length) continue;
      const cols = Object.keys(rows[0] as Record<string, unknown>);
      const colList = cols.map((c) => `"${c}"`).join(", ");
      for (const r of rows as Record<string, unknown>[]) {
        const vals = cols.map((c) => {
          const v = r[c];
          if (v === null || v === undefined) return "NULL";
          if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
          if (typeof v === "number") return String(v);
          if (v instanceof Date) return `'${v.toISOString()}'`;
          if (typeof v === "object") return `'${JSON.stringify(v).replace(/'/g, "''")}'::jsonb`;
          return `'${String(v).replace(/'/g, "''")}'`;
        });
        sqlLines.push(`INSERT INTO "${tbl}" (${colList}) VALUES (${vals.join(", ")}) ON CONFLICT DO NOTHING;`);
      }
    }
    sqlLines.push("COMMIT;");
    return new NextResponse(sqlLines.join("\n"), {
      headers: {
        "Content-Type": "application/sql; charset=utf-8",
        "Content-Disposition": `attachment; filename="${fileName}"`,
      },
    });
  }

  return new NextResponse(
    JSON.stringify({ project: "joe-sahl-erp", exportedAt: new Date().toISOString(), totalRows, tables: dump }, null, 2),
    {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${fileName}"`,
      },
    }
  );
}
