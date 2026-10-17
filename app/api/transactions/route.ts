import { randomUUID } from "crypto";
import { NextResponse, type NextRequest } from "next/server";
import { desc, sql } from "drizzle-orm";
import { z } from "zod";
import { isRequestAuthenticated } from "@/lib/auth";
import {
  CATEGORIES,
  TIME_SOURCES,
  TRANSACTION_TYPES,
  isIncomeTransaction,
  normalizeMerchantKey,
} from "@/lib/constants";
import { ensureDbReady } from "@/lib/db";
import { appSettings, merchantRules, transactions } from "@/lib/db/schema";
import { getJakartaDateKey, toUtcIso } from "@/lib/format";

const LineItemInputSchema = z.object({
  nama: z.string().trim().min(1),
  harga: z.number().int().nonnegative(),
});

const CreateTransactionInputSchema = z.object({
  merchant: z.string().trim().min(1, "Nama merchant wajib diisi").max(200),
  total: z.number().int().positive("Total harus lebih dari Rp 0"),
  tanggal_jam: z.string().trim().min(1, "Tanggal & jam wajib diisi"),
  kategori: z.enum(CATEGORIES),
  jenis: z.enum(TRANSACTION_TYPES),
  item: z.array(LineItemInputSchema).optional().default([]),
  catatan: z.string().max(1000).optional().default(""),
  sumber_waktu: z.enum(TIME_SOURCES).optional().default("struk"),
  image_hash: z.string().max(128).nullable().optional(),
  remember_category: z.boolean().optional().default(true),
});

const BatchCreateInputSchema = z.union([
  CreateTransactionInputSchema,
  z.object({
    transactions: z
      .array(CreateTransactionInputSchema)
      .min(1)
      .max(500, "Maksimal 500 transaksi dalam sekali simpan"),
  }),
]);

/**
 * Menghitung batas awal minggu (Senin) di zona waktu Asia/Jakarta (YYYY-MM-DD)
 */
function getJakartaWeekStartKey(now: Date): string {
  const todayKey = getJakartaDateKey(now);
  const [y, m, d] = todayKey.split("-").map(Number);
  const utcDate = new Date(Date.UTC(y, m - 1, d));
  const dayOfWeek = utcDate.getUTCDay(); // 0=Minggu, 1=Senin, ...
  const diffToMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
  utcDate.setUTCDate(utcDate.getUTCDate() - diffToMonday);
  return utcDate.toISOString().slice(0, 10);
}

export async function GET(req: NextRequest) {
  if (!(await isRequestAuthenticated(req))) {
    return NextResponse.json({ error: "Akses ditolak." }, { status: 401 });
  }

  const db = await ensureDbReady();
  const { searchParams } = req.nextUrl;

  const fromParam = searchParams.get("from")?.trim() || "";
  const toParam = searchParams.get("to")?.trim() || "";
  const categoryParam = searchParams.get("category")?.trim() || "";
  const typeParam = searchParams.get("type")?.trim() || "";
  const qParam = (searchParams.get("q") || "").trim().toLowerCase();

  const [allRows, rulesRows, settingsRows] = await Promise.all([
    db.select().from(transactions).orderBy(desc(transactions.transactionAt)),
    db.select().from(merchantRules),
    db.select().from(appSettings),
  ]);

  const settingsMap: Record<string, string> = {};
  for (const s of settingsRows) {
    settingsMap[s.key] = s.value;
  }
  const initialBalance = Number(settingsMap["initial_balance"] || 0) || 0;

  // Hitung ringkasan hari ini, minggu ini, bulan ini, dan saldo kas riil kumulatif
  const now = new Date();
  const todayKey = getJakartaDateKey(now);
  const weekStartKey = getJakartaWeekStartKey(now);
  const monthPrefix = todayKey.slice(0, 7); // YYYY-MM

  let todayTotal = 0;
  let weekTotal = 0;
  let monthTotal = 0;
  let todayIncome = 0;
  let weekIncome = 0;
  let monthIncome = 0;
  let allTimeIncome = 0;
  let allTimeExpense = 0;

  for (const row of allRows) {
    const rowDateKey = getJakartaDateKey(row.transactionAt);
    const isIncome = isIncomeTransaction(row);

    if (isIncome) {
      allTimeIncome += row.total;
    } else {
      allTimeExpense += row.total;
    }

    if (rowDateKey === todayKey) {
      if (isIncome) todayIncome += row.total;
      else todayTotal += row.total;
    }
    if (rowDateKey >= weekStartKey && rowDateKey <= todayKey) {
      if (isIncome) weekIncome += row.total;
      else weekTotal += row.total;
    }
    if (rowDateKey.slice(0, 7) === monthPrefix) {
      if (isIncome) monthIncome += row.total;
      else monthTotal += row.total;
    }
  }

  const allTimeNet = allTimeIncome - allTimeExpense;
  const realBalance = initialBalance + allTimeNet;

  // Terapkan filter untuk daftar transaksi
  const filtered = allRows.filter((row) => {
    const rowDateKey = getJakartaDateKey(row.transactionAt);

    if (fromParam && /^\d{4}-\d{2}-\d{2}$/.test(fromParam)) {
      if (rowDateKey < fromParam) return false;
    }
    if (toParam && /^\d{4}-\d{2}-\d{2}$/.test(toParam)) {
      if (rowDateKey > toParam) return false;
    }
    if (categoryParam && categoryParam !== "Semua") {
      if (row.category !== categoryParam) return false;
    }
    if (typeParam && typeParam !== "Semua") {
      if (row.type !== typeParam) return false;
    }
    if (qParam) {
      const matchMerchant = row.merchant.toLowerCase().includes(qParam);
      const matchNotes = (row.notes || "").toLowerCase().includes(qParam);
      const matchItems = (row.itemsJson || "").toLowerCase().includes(qParam);
      if (!matchMerchant && !matchNotes && !matchItems) return false;
    }
    return true;
  });

  const formattedTransactions = filtered.map((row) => {
    let parsedItems: Array<{ nama: string; harga: number }> = [];
    try {
      parsedItems = JSON.parse(row.itemsJson || "[]");
    } catch {
      parsedItems = [];
    }
    return {
      id: row.id,
      merchant: row.merchant,
      total: row.total,
      tanggal_jam: row.transactionAt,
      kategori: row.category,
      jenis: row.type,
      item: parsedItems,
      catatan: row.notes,
      sumber_waktu: row.timeSource,
      image_hash: row.imageHash,
      created_at: row.createdAt,
    };
  });

  let filteredExpense = 0;
  let filteredIncome = 0;
  for (const t of formattedTransactions) {
    if (isIncomeTransaction(t)) {
      filteredIncome += t.total;
    } else {
      filteredExpense += t.total;
    }
  }

  const rulesMap: Record<string, string> = {};
  for (const rule of rulesRows) {
    rulesMap[rule.merchantNormalized] = rule.category;
  }

  return NextResponse.json({
    transactions: formattedTransactions,
    summary: {
      todayTotal,
      weekTotal,
      monthTotal,
      todayIncome,
      weekIncome,
      monthIncome,
      monthNet: monthIncome - monthTotal,
      allTimeIncome,
      allTimeExpense,
      allTimeNet,
      initialBalance,
      realBalance,
      filteredTotal: filteredExpense,
      filteredExpense,
      filteredIncome,
      filteredNet: filteredIncome - filteredExpense,
      filteredCount: formattedTransactions.length,
    },
    merchantRules: rulesMap,
    appSettings: settingsMap,
  });
}

export async function POST(req: NextRequest) {
  if (!(await isRequestAuthenticated(req))) {
    return NextResponse.json({ error: "Akses ditolak." }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: "Body JSON tidak valid." },
      { status: 400 }
    );
  }

  const parsed = BatchCreateInputSchema.safeParse(body);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]?.message || "Data tidak valid.";
    return NextResponse.json({ error: firstIssue }, { status: 400 });
  }

  const itemsToInsert =
    "transactions" in parsed.data ? parsed.data.transactions : [parsed.data];

  const db = await ensureDbReady();
  const nowUtc = new Date().toISOString();
  const createdIds: string[] = [];

  const txRowsToInsert: Array<typeof transactions.$inferInsert> = [];
  const rulesToUpsert = new Map<
    string,
    typeof merchantRules.$inferInsert
  >();

  for (const item of itemsToInsert) {
    let utcIso: string;
    try {
      utcIso = toUtcIso(item.tanggal_jam);
    } catch (err) {
      return NextResponse.json(
        {
          error:
            err instanceof Error
              ? err.message
              : "Format tanggal_jam tidak valid.",
        },
        { status: 400 }
      );
    }

    const id = randomUUID();
    const merchantNorm = normalizeMerchantKey(item.merchant);
    const isIncome =
      item.jenis === "uang_masuk" || item.kategori === "Pemasukan";
    const finalCategory = isIncome ? "Pemasukan" : item.kategori;
    const finalType = isIncome ? "uang_masuk" : item.jenis;

    txRowsToInsert.push({
      id,
      merchant: item.merchant.trim(),
      merchantNormalized: merchantNorm,
      total: Math.round(item.total),
      transactionAt: utcIso,
      category: finalCategory,
      type: finalType,
      itemsJson: JSON.stringify(item.item ?? []),
      notes: (item.catatan ?? "").trim(),
      timeSource: item.sumber_waktu ?? "struk",
      imageHash: item.image_hash || null,
      createdAt: nowUtc,
      updatedAt: nowUtc,
    });

    if (
      !isIncome &&
      item.remember_category !== false &&
      merchantNorm.length > 0
    ) {
      rulesToUpsert.set(merchantNorm, {
        merchantNormalized: merchantNorm,
        merchantDisplay: item.merchant.trim(),
        category: finalCategory,
        updatedAt: nowUtc,
      });
    }

    createdIds.push(id);
  }

  // Insert transaksi secara batch per 50 baris agar cepat di Turso Cloud
  const CHUNK_SIZE = 50;
  for (let i = 0; i < txRowsToInsert.length; i += CHUNK_SIZE) {
    const chunk = txRowsToInsert.slice(i, i + CHUNK_SIZE);
    await db.insert(transactions).values(chunk);
  }

  // Upsert aturan kategori per merchant unik
  const uniqueRules = Array.from(rulesToUpsert.values());
  for (let i = 0; i < uniqueRules.length; i += CHUNK_SIZE) {
    const chunk = uniqueRules.slice(i, i + CHUNK_SIZE);
    await db
      .insert(merchantRules)
      .values(chunk)
      .onConflictDoUpdate({
        target: merchantRules.merchantNormalized,
        set: {
          merchantDisplay: sql`excluded.merchant_display`,
          category: sql`excluded.category`,
          updatedAt: sql`excluded.updated_at`,
        },
      });
  }

  return NextResponse.json({
    ok: true,
    createdIds,
    count: createdIds.length,
  });
}
