export const EXPENSE_CATEGORIES = [
  "Makanan dan Minuman",
  "Transportasi",
  "Belanja",
  "Tagihan",
  "Hiburan",
  "Kesehatan",
  "Pendidikan",
  "Transfer",
  "E-Wallet",
  "Biaya Admin",
  "Tarik Tunai",
  "Lainnya",
] as const;

export const CATEGORIES = [
  ...EXPENSE_CATEGORIES,
  "Pemasukan",
] as const;

export type Category = (typeof CATEGORIES)[number];

export const TRANSACTION_TYPES = [
  "struk_belanja",
  "transfer",
  "ewallet",
  "tarik_tunai",
  "uang_masuk",
] as const;
export type TransactionType = (typeof TRANSACTION_TYPES)[number];

export const TIME_SOURCES = ["struk", "exif", "upload"] as const;
export type TimeSource = (typeof TIME_SOURCES)[number];

export const TIME_SOURCE_LABELS: Record<TimeSource, string> = {
  struk: "Waktu Struk",
  exif: "EXIF Foto",
  upload: "Waktu Upload",
};

export const TRANSACTION_TYPE_LABELS: Record<TransactionType, string> = {
  struk_belanja: "Struk Belanja",
  transfer: "Bukti Transfer",
  ewallet: "E-Wallet",
  tarik_tunai: "Tarik Tunai",
  uang_masuk: "Uang Masuk (+)",
};

export const CATEGORY_COLORS: Record<string, string> = {
  "Makanan dan Minuman": "#0D6E52",
  Makanan: "#0D6E52",
  Transportasi: "#1D6FA5",
  Belanja: "#A65E18",
  Tagihan: "#8F2D56",
  Hiburan: "#5B4B8A",
  Kesehatan: "#2A7F62",
  Pendidikan: "#3B5998",
  Transfer: "#2F6690",
  "E-Wallet": "#3B82F6",
  "Biaya Admin": "#475569",
  "Tarik Tunai": "#0284C7",
  Lainnya: "#5C6B64",
  Pemasukan: "#15803D",
};

export function isIncomeTransaction(tx: {
  jenis?: string;
  type?: string;
  kategori?: string;
  category?: string;
}): boolean {
  const jenis = tx.jenis ?? tx.type;
  const kategori = tx.kategori ?? tx.category;
  return jenis === "uang_masuk" || kategori === "Pemasukan";
}

export function normalizeMerchantKey(merchant: string): string {
  return merchant
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
