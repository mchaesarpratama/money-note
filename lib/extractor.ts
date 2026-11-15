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
 * Skema Zod utama untuk memvalidasi tiap objek transaksi dari provider AI.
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

const EXTRACTION_PROMPT = `Kamu adalah asisten akuntansi Indonesia yang sangat ahli dan teliti membaca:
1. Foto struk kasir fisik / nota belanja (Indomaret, Alfamart, SPBU, restoran, toko, dll.)
2. Bukti transfer tunggal (screenshot pop-up m-Banking / e-wallet transfer berhasil, baik uang keluar maupun uang masuk)
3. SCREENSHOT DAFTAR MUTASI REKENING / RIWAYAT TRANSAKSI E-BANKING (seperti daftar "Semua transaksi" BCA, Mandiri, BRImo, BNI, GoPay, OVO, ShopeePay, Dana, dll.) yang memuat BANYAK transaksi sekaligus dalam satu gambar.

TUGAS UTAMA:
Ekstrak SEMUA transaksi yang ada di gambar ini, baik PENGELUARAN (bertanda minus '-', pembayaran QRIS, transfer keluar, top up, belanja, biaya admin) maupun PEMASUKAN / UANG MASUK (bertanda plus '+', transfer masuk, terima dana, gaji).
Kembalikan HANYA JSON murni (tanpa markdown code fence) dengan format persis:
{
  "transaksi": [
    {
      "merchant": "Nama toko / nama penerima / nama pengirim uang masuk / nama merchant QRIS",
      "total": 42000,
      "tanggal_jam": "2026-10-16T12:00:00+07:00",
      "kategori": "Makanan dan Minuman | Transportasi | Belanja | Tagihan | Hiburan | Kesehatan | Pendidikan | Transfer | E-Wallet | Biaya Admin | Tarik Tunai | Lainnya | Pemasukan",
      "item": [
        { "nama": "Nama item jika ada", "harga": 20000 }
      ],
      "jenis": "struk_belanja | transfer | ewallet | tarik_tunai | uang_masuk",
      "catatan": "Catatan singkat, nomor ref, atau metode (misal: Pembayaran QRIS / Top Up GoPay / Tarik Tunai / Uang Masuk)",
      "gambar_buram": false
    }
  ]
}

ATURAN WAJIB:
1. Jika gambar berupa DAFTAR MUTASI BANYAK TRANSAKSI:
   - Ekstrak SETIAP baris transaksi (baik uang keluar '-' maupun uang masuk '+') menjadi satu objek di dalam array "transaksi". Jangan hanya mengambil satu!
   - Jika ada header tanggal (misal: "17 Oktober 2026" atau "16 Oktober 2026"), terapkan tanggal tersebut pada transaksi-transaksi di bawahnya.
   - Untuk baris transaksi yang bertanda plus '+' (contoh: "+Rp200.000", kredit/CR, atau uang masuk/terima transfer): WAJIB isi "jenis": "uang_masuk" dan "kategori": "Pemasukan".
   - Untuk baris penarikan tunai (contoh: "Tarik Tunai", "Tarik Tunai ATM", "Ambil Uang"): WAJIB isi "jenis": "tarik_tunai" dan "kategori": "Tarik Tunai".
   - Untuk baris transaksi yang bertanda minus '-' (contoh: "-Rp42.000", debit/DB, pembayaran QRIS, top up, biaya admin): isi "jenis": "ewallet" jika dari aplikasi e-wallet (GoPay, OVO, ShopeePay, DANA) atau "transfer" jika transfer antar bank, dan pilih kategori pengeluaran yang sesuai.
2. Jika gambar berupa STRUK TUNGGAL atau 1 BUKTI TRANSFER TUNGGAL:
   - Array "transaksi" cukup berisi 1 objek transaksi saja.
3. "total": HARUS angka bulat positif Rupiah (integer) tanpa titik/koma desimal dan tanpa tanda minus/plus. Contoh: "-Rp42.000" -> 42000, "+Rp200.000" -> 200000.
4. "tanggal_jam": Format ISO 8601 dengan offset Asia/Jakarta (+07:00), contoh "2026-10-16T12:00:00+07:00". Jika jam tidak tertulis, gunakan "12:00:00+07:00".
5. "kategori": Pilih satu yang paling tepat:
   - "Pemasukan" (KHUSUS untuk uang masuk / bertanda '+' / terima dana / gaji)
   - "Tarik Tunai" (penarikan uang tunai di ATM atau kasir minimarket)
   - "Biaya Admin" (biaya transfer BI-FAST Rp2.500, biaya top-up e-wallet Rp1.000 seperti GoPay/ShopeePay/DANA, biaya transaksi, biaya admin bulanan bank)
   - "Makanan dan Minuman" (restoran, warung, soto, bakmi, nasi goreng, kafe, kopi, bakery, jajanan, minuman)
   - "Transportasi" (bensin, SPBU, parkir, tol, ojol, motor, servis)
   - "Belanja" (minimarket, supermarket, pakaian, laundry, toko ATK, toko buah)
   - "Tagihan" (listrik PLN, pulsa, internet, BPJS, cicilan, air)
   - "Hiburan" (bioskop, streaming, game, rekreasi)
   - "Kesehatan" (apotek, klinik, rumah sakit, obat)
   - "Pendidikan" (buku, kursus, sekolah, kuliah)
   - "Transfer" (transfer uang keluar antar rekening bank)
   - "E-Wallet" (top up e-wallet saldo pokok, mutasi dompet digital seperti GoPay, OVO, ShopeePay, DANA, LinkAja)
   - "Lainnya" (pengeluaran lain yang tidak termasuk di atas)
6. "jenis":
   - "struk_belanja" untuk nota kasir fisik
   - "transfer" untuk transfer bank / antar rekening
   - "ewallet" untuk pembayaran e-wallet / QRIS dompet digital (GoPay, OVO, ShopeePay, DANA, LinkAja, AstraPay, QRIS)
   - "tarik_tunai" untuk penarikan tunai ATM atau kasir
   - "uang_masuk" untuk uang masuk / bertanda '+' / terima transfer`;

/**
 * Implementasi Provider Gemini Flash (Server-side only)
 */
export class GeminiFlashExtractor implements ReceiptExtractorProvider {
  public readonly name = "gemini-flash";
  private readonly apiKeys: string[];
  private readonly preferredModel: string;

  constructor(apiKey?: string, model?: string) {
    const rawKeys =
      apiKey ??
      process.env.GEMINI_API_KEYS ??
      process.env.GEMINI_API_KEY ??
      "";
    this.apiKeys = rawKeys
      .split(/[,;\n]/)
      .map((k) => k.trim())
      .filter((k) => k.length > 10 && k !== "AIzaSyYourGeminiApiKeyHere");

    this.preferredModel = (
      model ??
      process.env.GEMINI_MODEL ??
      "gemini-3-flash-preview"
    ).trim();
  }

  public isConfigured(): boolean {
    return this.apiKeys.length > 0;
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

    const modelsToTry = Array.from(
      new Set([
        this.preferredModel,
        "gemini-3-flash-preview",
        "gemini-3.5-flash",
        "gemini-3.5-flash-lite",
        "gemini-3.8-flash",
        "gemini-3.7-flash",
        "gemini-3.6-flash",
        "gemini-flash-latest",
      ])
    ).filter((m) => m !== "gemini-2.5-flash");

    const prompt =
      attempt > 1
        ? `${EXTRACTION_PROMPT}\n\nPERHATIAN (PERCOBAAN ULANG): Pastikan output HANYA objek JSON dengan property "transaksi" berupa array objek, masing-masing memiliki "merchant" tidak kosong dan "total" integer Rupiah positif.`
        : EXTRACTION_PROMPT;

    const imagePart = {
      inlineData: {
        data: imageBuffer.toString("base64"),
        mimeType: mimeType || "image/jpeg",
      },
    };

    let lastError: unknown = null;
    let hitRateLimit = false;
    let hitUnavailable = false;
    const PER_MODEL_TIMEOUT_MS = 14000;

    // Coba seluruh kunci API dan model yang tersedia
    for (const key of this.apiKeys) {
      const genAI = new GoogleGenerativeAI(key);

      for (const modelName of modelsToTry) {
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          const model = genAI.getGenerativeModel({
            model: modelName,
            generationConfig: {
              responseMimeType: "application/json",
              temperature: attempt > 1 ? 0.1 : 0,
            },
          });

          const controller = new AbortController();
          const result = await Promise.race([
            model.generateContent([prompt, imagePart], {
              signal: controller.signal,
              timeout: PER_MODEL_TIMEOUT_MS,
            }),
            new Promise<never>((_, reject) => {
              timer = setTimeout(() => {
                controller.abort();
                reject(new Error(`Timeout after ${PER_MODEL_TIMEOUT_MS}ms (${modelName})`));
              }, PER_MODEL_TIMEOUT_MS);
            }),
          ]);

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
          const lower = message.toLowerCase();

          if (
            lower.includes("api_key_invalid") ||
            lower.includes("api key not valid")
          ) {
            // Kunci API ini tidak valid, coba key berikutnya jika ada
            break;
          }

          if (
            message.includes("429") ||
            lower.includes("quota") ||
            lower.includes("rate limit") ||
            message.includes("RESOURCE_EXHAUSTED")
          ) {
            hitRateLimit = true;
            continue;
          }

          if (
            message.includes("503") ||
            message.includes("502") ||
            message.includes("500") ||
            message.includes("504") ||
            message.includes("404") ||
            message.includes("UNAVAILABLE") ||
            lower.includes("high demand") ||
            lower.includes("overloaded") ||
            lower.includes("not found") ||
            lower.includes("no longer available") ||
            lower.includes("timeout") ||
            lower.includes("abort")
          ) {
            hitUnavailable = true;
            continue;
          }

          // Untuk error jaringan/SDK tak terduga lainnya, tetap coba model fallback berikutnya
          continue;
        } finally {
          if (timer) clearTimeout(timer);
        }
      }
    }

    if (hitRateLimit && !hitUnavailable) {
      throw new ExtractorError(
        "Kuota gratis Gemini API sedang mencapai batas (Rate Limit). Mohon tunggu sekitar 30–60 detik lalu coba lagi.",
        "RATE_LIMIT"
      );
    }

    if (hitUnavailable) {
      throw new ExtractorError(
        "Server model AI Gemini sedang sibuk/padat sementara. Mohon coba unggah ulang beberapa saat lagi.",
        "PROVIDER_ERROR"
      );
    }

    const msg =
      lastError instanceof Error ? lastError.message : "Gagal menghubungi Gemini API";
    throw new ExtractorError(
      `Gagal memproses gambar dengan Gemini API: ${msg}`,
      "PROVIDER_ERROR"
    );
  }
}

function normalizeSingleReceiptRaw(raw: Record<string, unknown>): Record<string, unknown> {
  let normalizedTotal = raw.total;
  if (typeof normalizedTotal === "string") {
    const digits = normalizedTotal.replace(/[^\d]/g, "");
    normalizedTotal = digits ? parseInt(digits, 10) : 0;
  } else if (typeof normalizedTotal === "number") {
    normalizedTotal = Math.round(Math.abs(normalizedTotal));
  }

  let normalizedCategory = raw.kategori;
  if (typeof normalizedCategory === "string") {
    const rawCatLower = normalizedCategory.trim().toLowerCase();
    if (
      rawCatLower === "makanan" ||
      rawCatLower === "minuman" ||
      rawCatLower === "makanan & minuman" ||
      rawCatLower === "makanan dan minuman"
    ) {
      normalizedCategory = "Makanan dan Minuman";
    } else {
      const match = CATEGORIES.find(
        (c) => c.toLowerCase() === rawCatLower
      );
      normalizedCategory = match ?? "Lainnya";
    }
  } else {
    normalizedCategory = "Lainnya";
  }

  let normalizedJenis = raw.jenis;
  if (
    normalizedJenis !== "struk_belanja" &&
    normalizedJenis !== "transfer" &&
    normalizedJenis !== "ewallet" &&
    normalizedJenis !== "tarik_tunai" &&
    normalizedJenis !== "uang_masuk"
  ) {
    normalizedJenis = "transfer";
  }

  if (normalizedJenis === "tarik_tunai" || normalizedCategory === "Tarik Tunai") {
    normalizedJenis = "tarik_tunai";
    normalizedCategory = "Tarik Tunai";
  } else if (
    normalizedJenis === "uang_masuk" ||
    normalizedCategory === "Pemasukan"
  ) {
    normalizedJenis = "uang_masuk";
    normalizedCategory = "Pemasukan";
  } else if (
    normalizedCategory === "E-Wallet" &&
    normalizedJenis === "transfer"
  ) {
    normalizedJenis = "ewallet";
  }

  const rawItems = Array.isArray(raw.item) ? raw.item : [];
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
    merchant: typeof raw.merchant === "string" ? raw.merchant.trim() : "",
    total: normalizedTotal,
    tanggal_jam:
      typeof raw.tanggal_jam === "string" && raw.tanggal_jam.trim().length > 0
        ? raw.tanggal_jam.trim()
        : null,
    kategori: normalizedCategory,
    item: normalizedItems,
    jenis: normalizedJenis,
    catatan: typeof raw.catatan === "string" ? raw.catatan.trim() : "",
    gambar_buram: Boolean(raw.gambar_buram),
  };
}

/**
 * Membersihkan teks JSON dan menormalisasi array transaksi
 */
export function parseAndNormalizeRawReceipt(rawText: string): Array<Record<string, unknown>> {
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  let parsed: unknown;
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

  const root = parsed as Record<string, unknown>;
  let list: Array<Record<string, unknown>> = [];

  if (Array.isArray(root.transaksi)) {
    list = root.transaksi as Array<Record<string, unknown>>;
  } else if (Array.isArray(parsed)) {
    list = parsed as Array<Record<string, unknown>>;
  } else if ("merchant" in root || "total" in root) {
    list = [root];
  }

  if (list.length === 0) {
    return [normalizeSingleReceiptRaw(root)];
  }

  return list.map(normalizeSingleReceiptRaw);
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
 * Mengekstrak transaksi dari gambar (mendukung 1 struk fisik MAUPUN screenshot mutasi banyak transaksi)
 */
export async function extractReceiptsFromImage(options: {
  imageBuffer: Buffer;
  mimeType: string;
  clientExifIso?: string | null;
  provider?: ReceiptExtractorProvider;
}): Promise<ExtractionResult[]> {
  const { imageBuffer, mimeType, clientExifIso } = options;
  const provider = options.provider ?? new GeminiFlashExtractor();
  const uploadTime = new Date();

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
    return [
      {
        merchant: "",
        total: 0,
        tanggal_jam: resolvedTime.utcIso,
        kategori: "Lainnya",
        item: [],
        jenis: "transfer",
        catatan: "",
        sumber_waktu: resolvedTime.sumber_waktu,
        perlu_diperiksa: true,
        alasan_periksa:
          "GEMINI_API_KEY belum diisi. Silakan masukkan data manual atau atur kunci API untuk ekstraksi otomatis.",
        percobaan: 1,
      },
    ];
  }

  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const rawJson = await provider.extractRawJson(imageBuffer, mimeType, attempt);
      const normalizedList = parseAndNormalizeRawReceipt(rawJson);

      const allValid = normalizedList.every((item) => {
        const v = ExtractedReceiptZodSchema.safeParse(item);
        return v.success && !item.gambar_buram;
      });

      if (!allValid && attempt === 1) {
        continue;
      }

      const results: ExtractionResult[] = [];

      for (const item of normalizedList) {
        const validation = ExtractedReceiptZodSchema.safeParse(item);
        const resolvedTime = await resolveTransactionTime(
          typeof item.tanggal_jam === "string" ? item.tanggal_jam : null,
          imageBuffer,
          clientExifIso,
          uploadTime
        );

        if (validation.success && !item.gambar_buram) {
          const data = validation.data;
          results.push({
            merchant: data.merchant,
            total: data.total,
            tanggal_jam: resolvedTime.utcIso,
            kategori: data.kategori,
            item: data.item ?? [],
            jenis: data.jenis,
            catatan: data.catatan ?? "",
            sumber_waktu: resolvedTime.sumber_waktu,
            perlu_diperiksa: attempt > 1,
            alasan_periksa:
              attempt > 1
                ? "Berhasil diekstrak pada percobaan ke-2. Periksa kembali angkanya."
                : undefined,
            percobaan: attempt,
          });
        } else {
          // Parsial fallback untuk item ini
          const rawTotal =
            typeof item.total === "number" && item.total > 0
              ? Math.round(item.total)
              : 0;
          results.push({
            merchant: typeof item.merchant === "string" ? item.merchant : "",
            total: rawTotal,
            tanggal_jam: resolvedTime.utcIso,
            kategori: (item.kategori as Category) || "Lainnya",
            item: (item.item as Array<{ nama: string; harga: number }>) || [],
            jenis: (item.jenis as TransactionType) || "transfer",
            catatan: typeof item.catatan === "string" ? item.catatan : "",
            sumber_waktu: resolvedTime.sumber_waktu,
            perlu_diperiksa: true,
            alasan_periksa:
              item.gambar_buram === true
                ? "Gambar buram atau teks tidak terbaca jelas."
                : "Nama merchant atau total transaksi perlu dilengkapi.",
            percobaan: attempt,
          });
        }
      }

      if (results.length > 0) {
        return results;
      }
    } catch (err: unknown) {
      if (
        err instanceof ExtractorError &&
        (err.code === "RATE_LIMIT" ||
          err.code === "CONFIG_MISSING" ||
          err.code === "PROVIDER_ERROR")
      ) {
        throw err;
      }
      if (attempt === 2) {
        throw err;
      }
    }
  }

  const fallbackTime = await resolveTransactionTime(
    null,
    imageBuffer,
    clientExifIso,
    uploadTime
  );

  return [
    {
      merchant: "",
      total: 0,
      tanggal_jam: fallbackTime.utcIso,
      kategori: "Lainnya",
      item: [],
      jenis: "transfer",
      catatan: "",
      sumber_waktu: fallbackTime.sumber_waktu,
      perlu_diperiksa: true,
      alasan_periksa:
        "Teks pada gambar tidak dapat diparse dengan lengkap setelah 2x percobaan. Silakan isi manual.",
      percobaan: 2,
    },
  ];
}

/**
 * Backward compatibility: mengembalikan transaksi pertama
 */
export async function extractReceiptFromImage(options: {
  imageBuffer: Buffer;
  mimeType: string;
  clientExifIso?: string | null;
  provider?: ReceiptExtractorProvider;
}): Promise<ExtractionResult> {
  const list = await extractReceiptsFromImage(options);
  return list[0];
}
