import { sqliteTable, text, integer, index } from "drizzle-orm/sqlite-core";

export interface ReceiptLineItem {
  nama: string;
  harga: number;
}

export const transactions = sqliteTable(
  "transactions",
  {
    id: text("id").primaryKey(),
    merchant: text("merchant").notNull(),
    merchantNormalized: text("merchant_normalized").notNull(),
    // Disimpan sebagai integer Rupiah (contoh: 25000 untuk Rp 25.000)
    total: integer("total").notNull(),
    // Disimpan sebagai ISO 8601 UTC (contoh: "2026-10-17T07:30:00.000Z")
    transactionAt: text("transaction_at").notNull(),
    category: text("category").notNull(),
    // "struk_belanja" | "transfer"
    type: text("type").notNull(),
    // JSON string: Array<{ nama: string; harga: number }>
    itemsJson: text("items_json").notNull().default("[]"),
    notes: text("notes").notNull().default(""),
    // "struk" | "exif" | "upload"
    timeSource: text("time_source").notNull().default("struk"),
    // SHA-256 hex digest dari gambar (gambar asli tidak disimpan)
    imageHash: text("image_hash"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    index("idx_transactions_date").on(table.transactionAt),
    index("idx_transactions_category").on(table.category),
    index("idx_transactions_merchant_norm").on(table.merchantNormalized),
    index("idx_transactions_image_hash").on(table.imageHash),
  ]
);

export const merchantRules = sqliteTable("merchant_rules", {
  merchantNormalized: text("merchant_normalized").primaryKey(),
  merchantDisplay: text("merchant_display").notNull(),
  category: text("category").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const appSettings = sqliteTable("app_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export type TransactionRow = typeof transactions.$inferSelect;
export type NewTransactionRow = typeof transactions.$inferInsert;
export type MerchantRuleRow = typeof merchantRules.$inferSelect;
export type AppSettingRow = typeof appSettings.$inferSelect;
