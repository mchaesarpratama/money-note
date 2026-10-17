import { NextResponse, type NextRequest } from "next/server";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { isRequestAuthenticated } from "@/lib/auth";
import {
  CATEGORIES,
  TIME_SOURCES,
  TRANSACTION_TYPES,
  normalizeMerchantKey,
} from "@/lib/constants";
import { ensureDbReady } from "@/lib/db";
import { merchantRules, transactions } from "@/lib/db/schema";
import { toUtcIso } from "@/lib/format";

const UpdateTransactionSchema = z.object({
  merchant: z.string().trim().min(1, "Merchant wajib diisi").max(200),
  total: z.number().int().positive("Total harus lebih dari Rp 0"),
  tanggal_jam: z.string().trim().min(1, "Tanggal & jam wajib diisi"),
  kategori: z.enum(CATEGORIES),
  jenis: z.enum(TRANSACTION_TYPES),
  item: z
    .array(
      z.object({
        nama: z.string().trim().min(1),
        harga: z.number().int().nonnegative(),
      })
    )
    .optional(),
  catatan: z.string().max(1000).optional(),
  sumber_waktu: z.enum(TIME_SOURCES).optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  if (!(await isRequestAuthenticated(req))) {
    return NextResponse.json({ error: "Akses ditolak." }, { status: 401 });
  }

  const { id } = await context.params;
  if (!id || id.length > 100) {
    return NextResponse.json({ error: "ID tidak valid." }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON tidak valid." }, { status: 400 });
  }

  const parsed = UpdateTransactionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Data tidak valid." },
      { status: 400 }
    );
  }

  const data = parsed.data;
  let utcIso: string;
  try {
    utcIso = toUtcIso(data.tanggal_jam);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Tanggal tidak valid." },
      { status: 400 }
    );
  }

  const db = await ensureDbReady();
  const nowUtc = new Date().toISOString();
  const merchantNorm = normalizeMerchantKey(data.merchant);

  const existing = await db
    .select()
    .from(transactions)
    .where(eq(transactions.id, id))
    .limit(1);

  if (existing.length === 0) {
    return NextResponse.json(
      { error: "Transaksi tidak ditemukan." },
      { status: 404 }
    );
  }

  const isIncome =
    data.jenis === "uang_masuk" || data.kategori === "Pemasukan";
  const finalCategory = isIncome ? "Pemasukan" : data.kategori;
  const finalType = isIncome ? "uang_masuk" : data.jenis;

  await db
    .update(transactions)
    .set({
      merchant: data.merchant.trim(),
      merchantNormalized: merchantNorm,
      total: Math.round(data.total),
      transactionAt: utcIso,
      category: finalCategory,
      type: finalType,
      ...(data.item !== undefined
        ? { itemsJson: JSON.stringify(data.item) }
        : {}),
      ...(data.catatan !== undefined ? { notes: data.catatan.trim() } : {}),
      ...(data.sumber_waktu !== undefined
        ? { timeSource: data.sumber_waktu }
        : {}),
      updatedAt: nowUtc,
    })
    .where(eq(transactions.id, id));

  // Ingat pilihan kategori untuk merchant ini (khusus pengeluaran)
  if (!isIncome && merchantNorm.length > 0) {
    await db
      .insert(merchantRules)
      .values({
        merchantNormalized: merchantNorm,
        merchantDisplay: data.merchant.trim(),
        category: finalCategory,
        updatedAt: nowUtc,
      })
      .onConflictDoUpdate({
        target: merchantRules.merchantNormalized,
        set: {
          merchantDisplay: sql`excluded.merchant_display`,
          category: sql`excluded.category`,
          updatedAt: sql`excluded.updated_at`,
        },
      });
  }

  return NextResponse.json({ ok: true });
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  if (!(await isRequestAuthenticated(req))) {
    return NextResponse.json({ error: "Akses ditolak." }, { status: 401 });
  }

  const { id } = await context.params;
  if (!id || id.length > 100) {
    return NextResponse.json({ error: "ID tidak valid." }, { status: 400 });
  }

  const db = await ensureDbReady();
  await db.delete(transactions).where(eq(transactions.id, id));

  return NextResponse.json({ ok: true });
}
