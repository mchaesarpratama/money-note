export const CATEGORIES = [
  "Makanan",
  "Transportasi",
  "Belanja",
  "Tagihan",
  "Hiburan",
  "Kesehatan",
  "Pendidikan",
  "Transfer",
  "Lainnya",
] as const;

export type Category = (typeof CATEGORIES)[number];

export const TRANSACTION_TYPES = ["struk_belanja", "transfer"] as const;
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
};

export const CATEGORY_COLORS: Record<Category, string> = {
  Makanan: "#0D6E52",
  Transportasi: "#1D6FA5",
  Belanja: "#A65E18",
  Tagihan: "#8F2D56",
  Hiburan: "#5B4B8A",
  Kesehatan: "#2A7F62",
  Pendidikan: "#3B5998",
  Transfer: "#2F6690",
  Lainnya: "#5C6B64",
};

export function normalizeMerchantKey(merchant: string): string {
  return merchant
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
