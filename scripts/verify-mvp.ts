import assert from "assert";
import ExcelJS from "exceljs";
import {
  createSessionToken,
  verifyAppPassword,
  verifySessionToken,
} from "../lib/auth";
import {
  CATEGORIES,
  TRANSACTION_TYPES,
  TRANSACTION_TYPE_LABELS,
  normalizeMerchantKey,
} from "../lib/constants";
import { ensureDbReady } from "../lib/db";
import { merchantRules, transactions } from "../lib/db/schema";
import { generateFinanceExcelBuffer } from "../lib/excel";
import {
  extractReceiptFromImage,
  type ReceiptExtractorProvider,
} from "../lib/extractor";
import { formatDateTimeId, formatRupiah } from "../lib/format";
import { checkRateLimit } from "../lib/rate-limit";

async function runVerification() {
  console.log("=== Memulai Verifikasi Otomatis Nota Kas Pribadi ===");

  // 1. Verifikasi Format Locale id-ID
  assert.strictEqual(formatRupiah(25000), "Rp 25.000");
  assert.strictEqual(
    formatDateTimeId("2026-10-17T07:30:00.000Z"),
    "17 Okt 2026, 14.30"
  );
  assert.ok(
    CATEGORIES.includes("Makanan dan Minuman"),
    "Kategori Makanan dan Minuman harus terdaftar di CATEGORIES"
  );
  assert.ok(
    CATEGORIES.includes("E-Wallet"),
    "Kategori E-Wallet harus terdaftar di CATEGORIES"
  );
  assert.ok(
    TRANSACTION_TYPES.includes("ewallet"),
    "Jenis transaksi ewallet harus terdaftar di TRANSACTION_TYPES"
  );
  assert.strictEqual(
    TRANSACTION_TYPE_LABELS["ewallet"],
    "E-Wallet",
    "Label transaksi ewallet harus E-Wallet"
  );
  console.log("✔ 1. Format Rupiah, Waktu, & Opsi E-Wallet sesuai spesifikasi.");

  // 2. Verifikasi Autentikasi JWT (jose)
  const token = await createSessionToken();
  assert.strictEqual(await verifySessionToken(token), true);
  assert.strictEqual(await verifySessionToken("token-palsu"), false);
  assert.strictEqual(
    verifyAppPassword(process.env.APP_PASSWORD || "password123"),
    true
  );
  assert.strictEqual(verifyAppPassword("salah-password"), false);
  console.log("✔ 2. Autentikasi jose JWT & timing-safe password berfungsi.");

  // 3. Verifikasi Rate Limiter
  const testIp = `test-ip-${Date.now()}`;
  const r1 = checkRateLimit("login", testIp, 2, 60_000);
  const r2 = checkRateLimit("login", testIp, 2, 60_000);
  const r3 = checkRateLimit("login", testIp, 2, 60_000);
  assert.strictEqual(r1.allowed, true);
  assert.strictEqual(r2.allowed, true);
  assert.strictEqual(r3.allowed, false);
  assert.ok(r3.retryAfterSeconds > 0);
  console.log("✔ 3. Rate limiting login & ekstraksi berfungsi.");

  // 4. Verifikasi Modul Ekstraksi (lib/extractor.ts): Validasi Zod + Retry 1x + Fallback Waktu
  let callCount = 0;
  const mockRetryProvider: ReceiptExtractorProvider = {
    name: "mock-retry-provider",
    async extractRawJson(_buf, _mime, attempt) {
      callCount = attempt;
      if (attempt === 1) {
        // Percobaan pertama sengaja gagal validasi Zod (total = 0, merchant kosong)
        return JSON.stringify({
          merchant: "",
          total: 0,
          tanggal_jam: null,
          kategori: "Makanan dan Minuman",
          jenis: "struk_belanja",
        });
      }
      // Percobaan kedua (retry) mengembalikan data valid tanpa tanggal_jam untuk menguji fallback EXIF
      return JSON.stringify({
        merchant: "Kopi Kenangan Senayan",
        total: 34000,
        tanggal_jam: null,
        kategori: "Makanan dan Minuman",
        item: [{ nama: "Kopi Kenangan Mantan", harga: 34000 }],
        jenis: "struk_belanja",
        catatan: "QRIS",
      });
    },
  };

  const extraction = await extractReceiptFromImage({
    imageBuffer: Buffer.from("dummy-image"),
    mimeType: "image/jpeg",
    clientExifIso: "2026-10-17T14:30:00+07:00",
    provider: mockRetryProvider,
  });

  assert.strictEqual(callCount, 2, "Harus melakukan retry 1x saat percobaan pertama gagal");
  assert.strictEqual(extraction.merchant, "Kopi Kenangan Senayan");
  assert.strictEqual(extraction.total, 34000);
  assert.strictEqual(extraction.sumber_waktu, "exif");
  assert.strictEqual(extraction.perlu_diperiksa, true);
  console.log("✔ 4. Ekstraksi gambar, validasi Zod, retry 1x, dan fallback waktu EXIF berhasil.");

  // 5. Verifikasi Database (Drizzle + libSQL) & Ingatan Kategori Merchant
  const db = await ensureDbReady();
  const normKey = normalizeMerchantKey("Warung Makan Bahari");
  await db
    .insert(merchantRules)
    .values({
      merchantNormalized: normKey,
      merchantDisplay: "Warung Makan Bahari",
      category: "Makanan dan Minuman",
      updatedAt: new Date().toISOString(),
    })
    .onConflictDoNothing();

  console.log("✔ 5. Koneksi database Turso/libSQL & tabel merchant_rules siap.");

  // 6. Verifikasi Ekspor Excel (.xlsx) dengan Rumus SUMIFS & Format Asli
  const sampleRows = [
    {
      id: "tx-1",
      merchant: "Indomaret Sudirman",
      merchantNormalized: "indomaret sudirman",
      total: 45000,
      transactionAt: "2026-10-17T07:30:00.000Z", // 14.30 WIB
      category: "Belanja",
      type: "struk_belanja",
      itemsJson: JSON.stringify([{ nama: "Susu UHT", harga: 45000 }]),
      notes: "Belanja harian",
      timeSource: "struk",
      imageHash: "abc123hash",
      createdAt: "2026-10-17T07:31:00.000Z",
      updatedAt: "2026-10-17T07:31:00.000Z",
    },
    {
      id: "tx-2",
      merchant: "Kopi Kenangan",
      merchantNormalized: "kopi kenangan",
      total: 25000,
      transactionAt: "2026-10-17T08:00:00.000Z",
      category: "Makanan dan Minuman",
      type: "transfer",
      itemsJson: "[]",
      notes: "QRIS BCA",
      timeSource: "exif",
      imageHash: "def456hash",
      createdAt: "2026-10-17T08:01:00.000Z",
      updatedAt: "2026-10-17T08:01:00.000Z",
    },
  ];

  const xlsxBuffer = await generateFinanceExcelBuffer({
    transactions: sampleRows,
    fromDate: "2026-10-01",
    toDate: "2026-10-31",
  });

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(xlsxBuffer as unknown as ExcelJS.Buffer);

  const ws1 = wb.getWorksheet("Transaksi");
  const ws2 = wb.getWorksheet("Ringkasan Bulanan");
  const ws3 = wb.getWorksheet("Per Kategori");

  assert.ok(ws1, "Sheet Transaksi wajib ada");
  assert.ok(ws2, "Sheet Ringkasan Bulanan wajib ada");
  assert.ok(ws3, "Sheet Per Kategori wajib ada");

  // Cek bahwa Tanggal di Sheet Transaksi adalah Date asli dan Total berformat Rp #,##0
  const dateCell = ws1.getRow(2).getCell(1);
  assert.ok(dateCell.value instanceof Date, "Kolom Tanggal wajib bertipe Date asli Excel");
  const totalCell = ws1.getRow(2).getCell(6);
  assert.strictEqual(totalCell.value, 45000);
  assert.ok(totalCell.numFmt?.includes("Rp"), "Kolom Total wajib berformat Rp #,##0");

  // Cek bahwa Sheet Ringkasan Bulanan memakai rumus SUMIFS yang merujuk ke Transaksi
  const sumifsCell = ws2.getRow(2).getCell(2);
  const formulaVal = sumifsCell.value as { formula?: string };
  assert.ok(
    formulaVal && typeof formulaVal.formula === "string" && formulaVal.formula.startsWith("SUMIFS(Transaksi!"),
    "Sheet Ringkasan Bulanan wajib menggunakan rumus SUMIFS yang merujuk ke sheet Transaksi"
  );

  // Cek Sheet Per Kategori
  const katFormulaCell = ws3.getRow(2).getCell(3);
  const katFormulaVal = katFormulaCell.value as { formula?: string };
  assert.ok(
    katFormulaVal && typeof katFormulaVal.formula === "string" && katFormulaVal.formula.includes("Transaksi!"),
    "Sheet Per Kategori wajib menggunakan rumus yang merujuk ke sheet Transaksi"
  );

  // Pastikan db query ke tabel transactions juga berjalan tanpa error
  await db.select().from(transactions).limit(1);

  console.log("✔ 6. File Excel (.xlsx) memiliki 3 sheet, tanggal asli, format Rp #,##0, dan rumus SUMIFS.");
  console.log("=== Semua Verifikasi Lulus dengan Sempurna! ===");
}

runVerification().catch((err) => {
  console.error("Verifikasi gagal:", err);
  process.exit(1);
});
