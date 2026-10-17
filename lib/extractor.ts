import { GoogleGenerativeAI } from "@google/generative-ai";
import { z } from "zod";
import * as exifr from "exifr";
import {
  CATEGORIES,
  TRANSACTION_TYPES,
  type Category,
  type TimeSource,
  type TransactionType,
} from "./constants";
import { toUtcIso } from "./format";

export const LineItemSchema = z.object({
  nama: z.string().trim().min(1),
  harga: z.number().int().nonnegative(),
});

/**
 * Skema Zod utama untuk memvalidasi output JSON dari provider AI (Gemini).
 */
export const ExtractedReceiptZodSchema = z.object({
  merchant: z.string().trim().min(1, "Nama merchant wajib terisi"),
  total: z
    .number()
    .int("Total harus berupa angka bulat rupiah")
    .positive("Total harus lebih dari Rp 0"),
  tanggal_jam: z.string().trim().nullable().optional(),
  kategori: z.enum(CATEGORIES),
  item: z.array(LineItemSchema).optional().default([]),
  jenis: z.enum(TRANSACTION_TYPES),
  catatan: z.string().optional().default(""),
  gambar_buram: z.boolean().optional().default(false),
});

export type ValidatedReceiptPayload = z.infer<typeof ExtractedReceiptZodSchema>;

export interface ExtractionResult {
  merchant: string;
  total: number;
  /** Disimpan/dikembalikan dalam ISO 8601 (UTC untuk DB, dan bisa ditampilkan di Asia/Jakarta) */
  tanggal_jam: string;
  kategori: Category;
  item: Array<{ nama: string; harga: number }>;
  jenis: TransactionType;
  catatan: string;
  sumber_waktu: TimeSource;
  perlu_diperiksa: boolean;
  alasan_periksa?: string;
  percobaan: number;
}

/**
 * Interface modular agar provider ekstraksi gambar mudah diganti
 * (misal: dari Gemini Flash ke OpenAI Vision, Claude, atau OCR lokal).
 */
export interface ReceiptExtractorProvider {
  readonly name: string;
  extractRawJson(
    imageBuffer: Buffer,
    mimeType: string,
    attempt: number
  ): Promise<string>;
}

export class ExtractorError extends Error {
  public readonly code:
    | "RATE_LIMIT"
    | "BLURRY_IMAGE"
    | "PARSE_ERROR"
    | "CONFIG_MISSING"
    | "PROVIDER_ERROR";

  constructor(
    message: string,
    code:
      | "RATE_LIMIT"
      | "BLURRY_IMAGE"
      | "PARSE_ERROR"
      | "CONFIG_MISSING"
      | "PROVIDER_ERROR"
  ) {
    super(message);
    this.name = "ExtractorError";
    this.code = code;
  }
}

const EXTRACTION_PROMPT = `Kamu adalah asisten akuntansi Indonesia yang sangat teliti membaca foto struk belanja dan screenshot bukti transfer bank/e-wallet Indonesia (BCA, Mandiri Livin, BRImo, BNI, SeaBank, Jago, GoPay, OVO, Dana, ShopeePay, QRIS, Indomaret, Alfamart, SPBU, restoran, dll).

Ekstrak data dari gambar ini dan kembalikan HANYA JSON murni (tanpa markdown block) dengan struktur persis berikut:
{
  "merchant": "Nama toko/merchant atau nama penerima transfer (string)",
  "total": 25000,
  "tanggal_jam": "2026-10-17T14:30:00+07:00",
  "kategori": "Makanan",
  "item": [
    { "nama": "Nama barang/item", "harga": 15000 }
  ],
  "jenis": "struk_belanja",
  "catatan": "Catatan singkat, nomor ref, atau metode pembayaran",
  "gambar_buram": false
}

ATURAN WAJIB:
1. "total": HARUS angka bulat Rupiah (integer) tanpa titik/koma desimal. Contoh: tertulis "Rp 25.000,00" atau "25,000" -> tulis 25000. Ambil GRAND TOTAL / TOTAL BAYAR (termasuk pajak/biaya admin jika ada).
2. "tanggal_jam": Format ISO 8601 dengan zona waktu Asia/Jakarta (+07:00), contoh "2026-10-17T14:30:00+07:00". Jika di struk hanya ada tanggal tanpa jam, gunakan jam "12:00:00+07:00". Jika tanggal SAMA SEKALI tidak terlihat atau tidak ada di gambar, isi dengan null.
3. "kategori": Wajib pilih SATU yang paling tepat dari daftar ini:
   - "Makanan" (restoran, warung, kopi, makanan/minuman, kafe, bakery)
   - "Transportasi" (bensin, SPBU, parkir, tol, ojek online, tiket kereta/pesawat, servis kendaraan)
   - "Belanja" (minimarket, supermarket, pakaian, marketplace, kebutuhan rumah)
   - "Tagihan" (listrik PLN, air, internet, pulsa, BPJS, cicilan, pajak)
   - "Hiburan" (bioskop, game, langganan streaming, rekreasi)
   - "Kesehatan" (apotek, rumah sakit, klinik, obat, vitamin)
   - "Pendidikan" (buku, kursus, sekolah, alat tulis)
   - "Transfer" (bukti transfer antar rekening/e-wallet yang tidak menyebutkan pembelian spesifik)
   - "Lainnya" (jika tidak masuk kategori di atas)
4. "jenis": Pilih "struk_belanja" untuk nota/struk fisik/kasir, atau "transfer" untuk screenshot mutasi/bukti transfer mobile banking/e-wallet/QRIS.
5. "item": Daftar barang yang dibeli (nama dan harga integer rupiah). Jika bukti transfer tanpa rincian item, kembalikan array kosong [].
6. "gambar_buram": Isi true JIKA gambar sangat buram, gelap total, atau bukan gambar struk/bukti transaksi sama sekali sehingga merchant dan total tidak bisa dibaca.`;

/**
 * Implementasi Provider Gemini Flash (Server-side only)
 */
export class GeminiFlashExtractor implements ReceiptExtractorProvider {
  public readonly name = "gemini-flash";
  private readonly apiKey: string;
  private readonly preferredModel: string;

  constructor(apiKey?: string, model?: string) {
    this.apiKey = (apiKey ?? process.env.GEMINI_API_KEY ?? "").trim();
    this.preferredModel = (
      model ??
      process.env.GEMINI_MODEL ??
      "gemini-3.8-flash"
    ).trim();
  }

  public isConfigured(): boolean {
    return (
      this.apiKey.length > 10 &&
      this.apiKey !== "AIzaSyYourGeminiApiKeyHere"
    );
  }

  public async extractRawJson(
    imageBuffer: Buffer,
    mimeType: string,
    attempt: number
  ): Promise<string> {
    if (!this.isConfigured()) {
      throw new ExtractorError(
        "GEMINI_API_KEY belum dikonfigurasi di environment variable (.env.local).",
        "CONFIG_MISSING"
      );
    }

    const genAI = new GoogleGenerativeAI(this.apiKey);
    const modelsToTry = Array.from(
      new Set([
        this.preferredModel,
        "gemini-3.8-flash",
        "gemini-3.7-flash",
        "gemini-3.6-flash",
        "gemini-2.5-flash",
      ])
    );

    const prompt =
      attempt > 1
        ? `${EXTRACTION_PROMPT}\n\nPERHATIAN (PERCOBAAN ULANG): Pastikan output HANYA objek JSON valid, field "merchant" tidak kosong, dan "total" adalah integer positif Rupiah.`
        : EXTRACTION_PROMPT;

    const imagePart = {
      inlineData: {
        data: imageBuffer.toString("base64"),
        mimeType: mimeType || "image/jpeg",
      },
    };

    let lastError: unknown = null;

    for (const modelName of modelsToTry) {
      try {
        const model = genAI.getGenerativeModel({
          model: modelName,
          generationConfig: {
            responseMimeType: "application/json",
            temperature: attempt > 1 ? 0.1 : 0,
          },
        });

        const result = await model.generateContent([prompt, imagePart]);
        const text = result.response.text();
        if (!text || !text.trim()) {
          throw new ExtractorError(
            "Respons dari Gemini kosong.",
            "PARSE_ERROR"
          );
        }
        return text.trim();
      } catch (err: unknown) {
        lastError = err;
        const message = err instanceof Error ? err.message : String(err);

        // Deteksi Rate Limit / Quota Exceeded dari Gemini API
        if (
          message.includes("429") ||
          message.toLowerCase().includes("quota") ||
          message.toLowerCase().includes("rate limit") ||
          message.includes("RESOURCE_EXHAUSTED")
        ) {
          throw new ExtractorError(
            "Kuota gratis Gemini API sedang mencapai batas (Rate Limit). Mohon tunggu sekitar 30–60 detik lalu coba lagi.",
            "RATE_LIMIT"
          );
        }

        // Jika model spesifik tidak ditemukan (404), lanjut ke model cadangan berikutnya
        if (message.includes("404") || message.includes("not found")) {
          continue;
        }

        break;
      }
    }

    const msg =
      lastError instanceof Error ? lastError.message : "Gagal menghubungi Gemini API";
    throw new ExtractorError(
      `Gagal memproses gambar dengan Gemini API: ${msg}`,
      "PROVIDER_ERROR"
    );
  }
}

/**
 * Membersihkan teks JSON jika dibungkus markdown code fence dan menormalisasi angka.
 */
export function parseAndNormalizeRawReceipt(rawText: string): unknown {
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    throw new ExtractorError(
      "Respons AI bukan JSON yang valid (gagal diparse).",
      "PARSE_ERROR"
    );
  }

  if (!parsed || typeof parsed !== "object") {
    throw new ExtractorError("Struktur JSON kosong atau tidak dikenali.", "PARSE_ERROR");
  }

  // Normalisasi total jika AI mengembalikan string seperti "Rp 25.000"
  let normalizedTotal = parsed.total;
  if (typeof normalizedTotal === "string") {
    const digits = normalizedTotal.replace(/[^\d]/g, "");
    normalizedTotal = digits ? parseInt(digits, 10) : 0;
  } else if (typeof normalizedTotal === "number") {
    normalizedTotal = Math.round(normalizedTotal);
  }

  // Normalisasi kategori jika huruf kecil/tidak pas
  let normalizedCategory = parsed.kategori;
  if (typeof normalizedCategory === "string") {
    const match = CATEGORIES.find(
      (c) => c.toLowerCase() === (normalizedCategory as string).trim().toLowerCase()
    );
    normalizedCategory = match ?? "Lainnya";
  } else {
    normalizedCategory = "Lainnya";
  }

  // Normalisasi jenis
  let normalizedJenis = parsed.jenis;
  if (normalizedJenis !== "struk_belanja" && normalizedJenis !== "transfer") {
    normalizedJenis = "struk_belanja";
  }

  // Normalisasi item
  const rawItems = Array.isArray(parsed.item) ? parsed.item : [];
  const normalizedItems = rawItems
    .map((it) => {
      if (!it || typeof it !== "object") return null;
      const obj = it as Record<string, unknown>;
      const nama = typeof obj.nama === "string" ? obj.nama.trim() : "";
      let harga = 0;
      if (typeof obj.harga === "number") {
        harga = Math.round(obj.harga);
      } else if (typeof obj.harga === "string") {
        const digits = obj.harga.replace(/[^\d]/g, "");
        harga = digits ? parseInt(digits, 10) : 0;
      }
      if (!nama) return null;
      return { nama, harga: Math.max(0, harga) };
    })
    .filter((it): it is { nama: string; harga: number } => it !== null);

  return {
    merchant: typeof parsed.merchant === "string" ? parsed.merchant.trim() : "",
    total: normalizedTotal,
    tanggal_jam:
      typeof parsed.tanggal_jam === "string" && parsed.tanggal_jam.trim().length > 0
        ? parsed.tanggal_jam.trim()
        : null,
    kategori: normalizedCategory,
    item: normalizedItems,
    jenis: normalizedJenis,
    catatan: typeof parsed.catatan === "string" ? parsed.catatan.trim() : "",
    gambar_buram: Boolean(parsed.gambar_buram),
  };
}

/**
 * Membaca waktu pembuatan foto dari metadata EXIF jika ada.
 */
export async function extractExifTimestamp(
  imageBuffer: Buffer,
  clientExifIso?: string | null
): Promise<string | null> {
  if (clientExifIso && clientExifIso.trim().length > 0) {
    try {
      return toUtcIso(clientExifIso);
    } catch {
      // Lanjut cek buffer
    }
  }

  try {
    const exifData = await exifr.parse(imageBuffer, [
      "DateTimeOriginal",
      "CreateDate",
      "ModifyDate",
    ]);
    const rawDate =
      exifData?.DateTimeOriginal || exifData?.CreateDate || exifData?.ModifyDate;
    if (rawDate instanceof Date && !Number.isNaN(rawDate.getTime())) {
      return rawDate.toISOString();
    }
    if (typeof rawDate === "string") {
      return toUtcIso(rawDate);
    }
  } catch {
    // Abaikan jika format gambar tidak memiliki segmen EXIF
  }
  return null;
}

/**
 * Menentukan waktu transaksi beserta sumber waktunya:
 * 1. Waktu dari struk/bukti (jika terbaca dan valid)
 * 2. Waktu dari EXIF foto (cadangan pertama)
 * 3. Waktu saat upload (cadangan terakhir)
 */
export async function resolveTransactionTime(
  extractedIso: string | null | undefined,
  imageBuffer: Buffer,
  clientExifIso?: string | null,
  uploadTime: Date = new Date()
): Promise<{ utcIso: string; sumber_waktu: TimeSource }> {
  if (extractedIso && extractedIso.trim().length > 0) {
    try {
      const utcIso = toUtcIso(extractedIso);
      const year = new Date(utcIso).getUTCFullYear();
      if (year >= 2000 && year <= 2100) {
        return { utcIso, sumber_waktu: "struk" };
      }
    } catch {
      // Jatuh ke EXIF jika string waktu dari AI tidak valid
    }
  }

  const exifIso = await extractExifTimestamp(imageBuffer, clientExifIso);
  if (exifIso) {
    return { utcIso: exifIso, sumber_waktu: "exif" };
  }

  return { utcIso: uploadTime.toISOString(), sumber_waktu: "upload" };
}

/**
 * Fungsi utama ekstraksi struk/bukti transfer dengan validasi Zod dan otomatis retry 1 kali
 * jika hasil tidak valid atau field wajib kosong.
 */
export async function extractReceiptFromImage(options: {
  imageBuffer: Buffer;
  mimeType: string;
  clientExifIso?: string | null;
  provider?: ReceiptExtractorProvider;
}): Promise<ExtractionResult> {
  const { imageBuffer, mimeType, clientExifIso } = options;
  const provider = options.provider ?? new GeminiFlashExtractor();
  const uploadTime = new Date();

  // Jika provider adalah GeminiFlashExtractor dan GEMINI_API_KEY belum diisi,
  // kembalikan kartu perlu diperiksa agar user tetap bisa mengisi manual di localhost
  if (
    provider instanceof GeminiFlashExtractor &&
    !provider.isConfigured()
  ) {
    const resolvedTime = await resolveTransactionTime(
      null,
      imageBuffer,
      clientExifIso,
      uploadTime
    );
    return {
      merchant: "",
      total: 0,
      tanggal_jam: resolvedTime.utcIso,
      kategori: "Lainnya",
      item: [],
      jenis: "struk_belanja",
      catatan: "",
      sumber_waktu: resolvedTime.sumber_waktu,
      perlu_diperiksa: true,
      alasan_periksa:
        "GEMINI_API_KEY belum diisi di .env.local. Silakan isi data struk secara manual atau tambahkan GEMINI_API_KEY untuk ekstraksi otomatis.",
      percobaan: 1,
    };
  }

  let lastReason = "";
  let partialCandidate: Record<string, unknown> | null = null;

  // Maksimal 2 percobaan (1x percobaan awal + 1x retry otomatis sesuai spesifikasi)
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const rawJson = await provider.extractRawJson(imageBuffer, mimeType, attempt);
      const normalized = parseAndNormalizeRawReceipt(rawJson) as Record<
        string,
        unknown
      >;
      partialCandidate = normalized;

      if (normalized.gambar_buram === true) {
        lastReason =
          "Gambar terdeteksi buram atau bukan struk/bukti transaksi yang jelas. Mohon periksa angkanya.";
      }

      const validation = ExtractedReceiptZodSchema.safeParse(normalized);

      if (validation.success && !normalized.gambar_buram) {
        const data = validation.data;
        const resolvedTime = await resolveTransactionTime(
          data.tanggal_jam,
          imageBuffer,
          clientExifIso,
          uploadTime
        );

        return {
          merchant: data.merchant,
          total: data.total,
          tanggal_jam: resolvedTime.utcIso,
          kategori: data.kategori,
          item: data.item ?? [],
          jenis: data.jenis,
          catatan: data.catatan ?? "",
          sumber_waktu: resolvedTime.sumber_waktu,
          perlu_diperiksa: attempt > 1, // Jika baru berhasil setelah retry, tandai agar user mengecek sekilas
          alasan_periksa:
            attempt > 1
              ? "Berhasil diekstrak pada percobaan ke-2. Mohon pastikan angka total sudah sesuai."
              : undefined,
          percobaan: attempt,
        };
      }

      if (!validation.success) {
        const fieldErrors = validation.error.issues
          .map((i) => i.message)
          .join(", ");
        lastReason = `Data wajib belum lengkap (${fieldErrors}).`;
      }
    } catch (err: unknown) {
      if (err instanceof ExtractorError && err.code === "RATE_LIMIT") {
        // Jangan retry jika sudah terkena rate limit
        throw err;
      }
      lastReason =
        err instanceof Error
          ? err.message
          : "Gagal memparse respons JSON dari AI.";
    }
  }

  // Jika setelah 1x retry masih gagal validasi atau gambar buram,
  // kembalikan kartu yang ditandai "perlu_diperiksa = true" dengan data parsial yang berhasil terbaca
  const fallbackTime = await resolveTransactionTime(
    typeof partialCandidate?.tanggal_jam === "string"
      ? partialCandidate.tanggal_jam
      : null,
    imageBuffer,
    clientExifIso,
    uploadTime
  );

  const fallbackCategory = CATEGORIES.includes(
    partialCandidate?.kategori as Category
  )
    ? (partialCandidate?.kategori as Category)
    : "Lainnya";

  const fallbackJenis = TRANSACTION_TYPES.includes(
    partialCandidate?.jenis as TransactionType
  )
    ? (partialCandidate?.jenis as TransactionType)
    : "struk_belanja";

  return {
    merchant:
      typeof partialCandidate?.merchant === "string"
        ? partialCandidate.merchant
        : "",
    total:
      typeof partialCandidate?.total === "number" &&
      Number.isFinite(partialCandidate.total) &&
      partialCandidate.total > 0
        ? Math.round(partialCandidate.total)
        : 0,
    tanggal_jam: fallbackTime.utcIso,
    kategori: fallbackCategory,
    item: Array.isArray(partialCandidate?.item)
      ? (partialCandidate.item as Array<{ nama: string; harga: number }>)
      : [],
    jenis: fallbackJenis,
    catatan:
      typeof partialCandidate?.catatan === "string"
        ? partialCandidate.catatan
        : "",
    sumber_waktu: fallbackTime.sumber_waktu,
    perlu_diperiksa: true,
    alasan_periksa:
      lastReason ||
      "Sebagian field tidak terbaca dengan yakin setelah 2x percobaan. Mohon periksa dan lengkapi sebelum disimpan.",
    percobaan: 2,
  };
}
