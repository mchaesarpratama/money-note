import { createHash } from "crypto";
import { NextResponse, type NextRequest } from "next/server";
import { and, eq } from "drizzle-orm";
import { isRequestAuthenticated } from "@/lib/auth";
import {
  CATEGORIES,
  normalizeMerchantKey,
  type Category,
} from "@/lib/constants";
import { ensureDbReady } from "@/lib/db";
import { merchantRules, transactions } from "@/lib/db/schema";
import { ExtractorError, extractReceiptsFromImage } from "@/lib/extractor";
import { formatDateTimeId, formatRupiah } from "@/lib/format";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

const MAX_UPLOAD_BYTES = 8 * 1024 * 1024; // 8 MB batas aman server

export async function POST(req: NextRequest) {
  if (!(await isRequestAuthenticated(req))) {
    return NextResponse.json(
      { error: "Akses ditolak. Silakan login terlebih dahulu." },
      { status: 401 }
    );
  }

  const ip = getClientIp(req);
  // Batasi maksimal 15 ekstraksi per menit agar kuota gratis Gemini aman
  const rate = checkRateLimit("extract", ip, 15, 60 * 1000);
  if (!rate.allowed) {
    return NextResponse.json(
      {
        error: `Terlalu banyak permintaan ekstraksi gambar. Tunggu ${rate.retryAfterSeconds} detik sebelum upload lagi.`,
        code: "RATE_LIMIT",
      },
      {
        status: 429,
        headers: { "Retry-After": String(rate.retryAfterSeconds) },
      }
    );
  }

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return NextResponse.json(
      { error: "Gagal membaca form upload gambar." },
      { status: 400 }
    );
  }

  const file = formData.get("file");
  if (!file || !(file instanceof Blob)) {
    return NextResponse.json(
      { error: "File gambar tidak ditemukan pada request." },
      { status: 400 }
    );
  }

  if (file.size <= 0 || file.size > MAX_UPLOAD_BYTES) {
    return NextResponse.json(
      { error: "Ukuran gambar tidak valid atau melebihi batas 8 MB." },
      { status: 400 }
    );
  }

  const arrayBuffer = await file.arrayBuffer();
  const imageBuffer = Buffer.from(arrayBuffer);
  const mimeType = file.type || "image/jpeg";

  const clientSha256 = formData.get("sha256");
  const imageHash =
    typeof clientSha256 === "string" && clientSha256.trim().length > 0
      ? clientSha256.trim().toLowerCase()
      : createHash("sha256").update(imageBuffer).digest("hex");

  const clientExifIso = formData.get("exifIso");
  const exifIsoStr =
    typeof clientExifIso === "string" && clientExifIso.trim().length > 0
      ? clientExifIso.trim()
      : null;

  try {
    const extractedList = await extractReceiptsFromImage({
      imageBuffer,
      mimeType,
      clientExifIso: exifIsoStr,
    });

    const db = await ensureDbReady();
    const processedList = [];

    for (const extracted of extractedList) {
      const merchantNorm = normalizeMerchantKey(extracted.merchant);

      // 1. Cek apakah ada preferensi kategori yang diingat untuk merchant ini (khusus pengeluaran)
      let kategoriFinal: Category = extracted.kategori;
      let kategoriDiingat = false;

      if (
        merchantNorm.length > 0 &&
        extracted.jenis !== "uang_masuk" &&
        extracted.kategori !== "Pemasukan"
      ) {
        const ruleRows = await db
          .select()
          .from(merchantRules)
          .where(eq(merchantRules.merchantNormalized, merchantNorm))
          .limit(1);

        if (
          ruleRows.length > 0 &&
          CATEGORIES.includes(ruleRows[0].category as Category) &&
          ruleRows[0].category !== "Pemasukan"
        ) {
          kategoriFinal = ruleRows[0].category as Category;
          kategoriDiingat = true;
        }
      }

      // 2. Cek duplikat berdasarkan SHA-256 gambar ATAU kombinasi (merchant, total, tanggal_jam)
      let duplikatTerdeteksi = false;
      let alasanDuplikat: string | undefined;

      if (extractedList.length === 1) {
        const sameHashRows = await db
          .select()
          .from(transactions)
          .where(eq(transactions.imageHash, imageHash))
          .limit(1);

        if (sameHashRows.length > 0) {
          const old = sameHashRows[0];
          duplikatTerdeteksi = true;
          alasanDuplikat = `Foto dengan hash identik sudah pernah disimpan (${old.merchant} • ${formatRupiah(old.total)} pada ${formatDateTimeId(old.transactionAt)}).`;
        }
      }

      if (!duplikatTerdeteksi && merchantNorm.length > 0 && extracted.total > 0) {
        const sameComboRows = await db
          .select()
          .from(transactions)
          .where(
            and(
              eq(transactions.merchantNormalized, merchantNorm),
              eq(transactions.total, extracted.total),
              eq(transactions.transactionAt, extracted.tanggal_jam)
            )
          )
          .limit(1);

        if (sameComboRows.length > 0) {
          duplikatTerdeteksi = true;
          alasanDuplikat = `Transaksi "${extracted.merchant}" (${formatRupiah(extracted.total)}) pada ${formatDateTimeId(extracted.tanggal_jam)} sudah tercatat sebelumnya.`;
        }
      }

      processedList.push({
        ...extracted,
        kategori: kategoriFinal,
        kategori_diingat: kategoriDiingat,
        image_hash: imageHash,
        duplikat: {
          terdeteksi: duplikatTerdeteksi,
          alasan: alasanDuplikat,
        },
      });
    }

    return NextResponse.json({
      data: processedList,
    });
  } catch (err: unknown) {
    if (err instanceof ExtractorError) {
      const status = err.code === "RATE_LIMIT" ? 429 : 422;
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status }
      );
    }
    const msg =
      err instanceof Error
        ? err.message
        : "Terjadi kesalahan saat mengekstrak gambar.";
    return NextResponse.json(
      { error: msg, code: "INTERNAL_ERROR" },
      { status: 500 }
    );
  }
}
