import { config } from "dotenv";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { attachDatabasePool } from "@vercel/functions";
import * as schema from "./schema";

if (!process.env.DATABASE_URL) {
  config({ path: [".env.local", ".env"], quiet: true });
}

declare global {
  var __sahlPgPool: Pool | undefined;
}

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error("DATABASE_URL is not configured in environment variables");
}

export const pool =
  globalThis.__sahlPgPool ??
  new Pool({
    connectionString,
    max: 10,
    idleTimeoutMillis: 20_000,
    connectionTimeoutMillis: 10_000,
  });

if (!globalThis.__sahlPgPool) {
  pool.on("error", (err) => {
    console.error("Neon Postgres pool error:", err.message);
  });
  try {
    attachDatabasePool(pool);
  } catch {
    // attachDatabasePool is a no-op outside Vercel Fluid Compute
  }
  if (process.env.NODE_ENV !== "production") {
    globalThis.__sahlPgPool = pool;
  }
}

export const db = drizzle(pool, { schema });
export type DB = typeof db;
