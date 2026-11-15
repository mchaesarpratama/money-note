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
import {
  formatDateTimeId,
  formatRupiah,
  getJakartaDateKey,
} from "@/lib/format";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

export const maxDuration = 60;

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
    const [allRules, existingTxs] = await Promise.all([
      db.select().from(merchantRules),
      db.select().from(transactions),
    ]);

    const rulesMap = new Map<string, string>();
    for (const r of allRules) {
      rulesMap.set(r.merchantNormalized, r.category);
    }

    const processedList: any[] = [];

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
        const rememberedCategory = rulesMap.get(merchantNorm);
        if (
          rememberedCategory &&
          CATEGORIES.includes(rememberedCategory as Category) &&
          rememberedCategory !== "Pemasukan"
        ) {
          kategoriFinal = rememberedCategory as Category;
          kategoriDiingat = true;
        }
      }

      // 2. Cek duplikat berdasarkan SHA-256 gambar ATAU kombinasi (merchant, total, tanggal)
      let duplikatTerdeteksi = false;
      let alasanDuplikat: string | undefined;

      const sameHash = existingTxs.find(
        (t) => Boolean(t.imageHash) && t.imageHash === imageHash
      );
      if (sameHash) {
        duplikatTerdeteksi = true;
        alasanDuplikat = `Foto dengan file/hash identik sudah pernah disimpan (${sameHash.merchant} • ${formatRupiah(sameHash.total)} pada ${formatDateTimeId(sameHash.transactionAt)}).`;
      }

      if (!duplikatTerdeteksi && merchantNorm.length > 0 && extracted.total > 0) {
        let extractedDateKey = "";
        try {
          extractedDateKey = getJakartaDateKey(extracted.tanggal_jam);
        } catch {
          extractedDateKey = "";
        }

        function isMerchantMatch(a: string, b: string): boolean {
          if (a === b) return true;
          if (a.length >= 6 && b.length >= 6) {
            if (a.startsWith(b) || b.startsWith(a)) return true;
            if (a.includes(b) || b.includes(a)) return true;
          }
          return false;
        }

        const sameCombo = existingTxs.find((t) => {
          if (t.total !== extracted.total) return false;
          if (!isMerchantMatch(t.merchantNormalized, merchantNorm)) return false;
          if (!extractedDateKey) return false;
          try {
            return getJakartaDateKey(t.transactionAt) === extractedDateKey;
          } catch {
            return false;
          }
        });

        if (sameCombo) {
          duplikatTerdeteksi = true;
          alasanDuplikat = `Transaksi serupa "${extracted.merchant}" (${formatRupiah(extracted.total)}) pada tanggal ${formatDateTimeId(sameCombo.transactionAt)} sudah tercatat di database.`;
        } else {
          // Cek apakah di daftar batch ini sudah ada item yang identik
          const duplicateInBatch = processedList.find((p) => {
            if (p.total !== extracted.total) return false;
            const pNorm = normalizeMerchantKey(p.merchant);
            if (!isMerchantMatch(pNorm, merchantNorm)) return false;
            if (!extractedDateKey) return false;
            try {
              return getJakartaDateKey(p.tanggal_jam) === extractedDateKey;
            } catch {
              return false;
            }
          });
          if (duplicateInBatch) {
            duplikatTerdeteksi = true;
            alasanDuplikat = `Transaksi serupa (${extracted.merchant} • ${formatRupiah(extracted.total)}) muncul lebih dari 1 kali dalam gambar/mutasi ini.`;
          }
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
