import { createClient, type Client } from "@libsql/client";
import { drizzle, type LibSQLDatabase } from "drizzle-orm/libsql";
import * as schema from "./schema";

let clientInstance: Client | null = null;
let dbInstance: LibSQLDatabase<typeof schema> | null = null;
let initPromise: Promise<void> | null = null;

function getClient(): Client {
  if (!clientInstance) {
    const url = process.env.TURSO_DATABASE_URL || "file:./local.db";
    const authToken = process.env.TURSO_AUTH_TOKEN || undefined;
    clientInstance = createClient({
      url,
      authToken: authToken && authToken.trim().length > 0 ? authToken : undefined,
    });
  }
  return clientInstance;
}

export function getDb(): LibSQLDatabase<typeof schema> {
  if (!dbInstance) {
    dbInstance = drizzle(getClient(), { schema });
  }
  return dbInstance;
}

/**
 * Ensures tables and indexes exist in SQLite / Turso before executing queries.
 * Applies SQLite best-practice PRAGMAs on local file databases.
 */
export async function ensureDbReady(): Promise<LibSQLDatabase<typeof schema>> {
  const db = getDb();
  if (!initPromise) {
    initPromise = (async () => {
      const client = getClient();
      const url = process.env.TURSO_DATABASE_URL || "file:./local.db";

      if (url.startsWith("file:")) {
        try {
          await client.execute("PRAGMA foreign_keys = ON;");
          await client.execute("PRAGMA journal_mode = WAL;");
          await client.execute("PRAGMA synchronous = NORMAL;");
          await client.execute("PRAGMA busy_timeout = 5000;");
        } catch {
          // Ignore pragma warnings on remote/unsupported drivers
        }
      }

      await client.batch(
        [
          `CREATE TABLE IF NOT EXISTS transactions (
            id TEXT PRIMARY KEY NOT NULL,
            merchant TEXT NOT NULL,
            merchant_normalized TEXT NOT NULL,
            total INTEGER NOT NULL,
            transaction_at TEXT NOT NULL,
            category TEXT NOT NULL,
            type TEXT NOT NULL,
            items_json TEXT NOT NULL DEFAULT '[]',
            notes TEXT NOT NULL DEFAULT '',
            time_source TEXT NOT NULL DEFAULT 'struk',
            image_hash TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
          );`,
          `CREATE INDEX IF NOT EXISTS idx_transactions_date ON transactions(transaction_at);`,
          `CREATE INDEX IF NOT EXISTS idx_transactions_category ON transactions(category);`,
          `CREATE INDEX IF NOT EXISTS idx_transactions_merchant_norm ON transactions(merchant_normalized);`,
          `CREATE INDEX IF NOT EXISTS idx_transactions_image_hash ON transactions(image_hash);`,
          `CREATE TABLE IF NOT EXISTS merchant_rules (
            merchant_normalized TEXT PRIMARY KEY NOT NULL,
            merchant_display TEXT NOT NULL,
            category TEXT NOT NULL,
            updated_at TEXT NOT NULL
          );`,
          `CREATE TABLE IF NOT EXISTS app_settings (
            key TEXT PRIMARY KEY NOT NULL,
            value TEXT NOT NULL,
            updated_at TEXT NOT NULL
          );`,
          `UPDATE transactions SET category = 'Makanan dan Minuman' WHERE category = 'Makanan';`,
          `UPDATE merchant_rules SET category = 'Makanan dan Minuman' WHERE category = 'Makanan';`,
        ],
        "write"
      );
    })().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  await initPromise;
  return db;
}
