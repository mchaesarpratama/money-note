const JAKARTA_TZ = "Asia/Jakarta";

/**
 * Format integer Rupiah to id-ID currency string: "Rp 25.000"
 */
export function formatRupiah(amount: number): string {
  const safeAmount = Number.isFinite(amount) ? Math.round(amount) : 0;
  const formatted = new Intl.NumberFormat("id-ID", {
    maximumFractionDigits: 0,
  }).format(Math.abs(safeAmount));
  return safeAmount < 0 ? `-Rp ${formatted}` : `Rp ${formatted}`;
}

/**
 * Format UTC ISO date string or Date to "17 Okt 2026" in Asia/Jakarta timezone
 */
export function formatDateId(input: string | Date): string {
  const date = typeof input === "string" ? new Date(input) : input;
  if (Number.isNaN(date.getTime())) return "-";
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: JAKARTA_TZ,
  }).format(date);
}

/**
 * Format UTC ISO date string or Date to "14.30" in Asia/Jakarta timezone
 */
export function formatTimeId(input: string | Date): string {
  const date = typeof input === "string" ? new Date(input) : input;
  if (Number.isNaN(date.getTime())) return "-";
  const parts = new Intl.DateTimeFormat("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: JAKARTA_TZ,
  }).formatToParts(date);
  const hour = parts.find((p) => p.type === "hour")?.value ?? "00";
  const minute = parts.find((p) => p.type === "minute")?.value ?? "00";
  return `${hour}.${minute}`;
}

/**
 * Format UTC ISO date string or Date to "17 Okt 2026, 14.30" in Asia/Jakarta timezone
 */
export function formatDateTimeId(input: string | Date): string {
  const date = typeof input === "string" ? new Date(input) : input;
  if (Number.isNaN(date.getTime())) return "-";
  return `${formatDateId(date)}, ${formatTimeId(date)}`;
}

/**
 * Convert UTC ISO string into "YYYY-MM-DDTHH:mm" in Asia/Jakarta for <input type="datetime-local">
 */
export function toJakartaDateTimeLocalValue(utcIso: string): string {
  const date = new Date(utcIso);
  if (Number.isNaN(date.getTime())) {
    return toJakartaDateTimeLocalValue(new Date().toISOString());
  }
  const parts = new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: JAKARTA_TZ,
  }).formatToParts(date);

  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "00";
  const hour = get("hour") === "24" ? "00" : get("hour");
  return `${get("year")}-${get("month")}-${get("day")}T${hour}:${get("minute")}`;
}

/**
 * Convert a datetime string (either ISO with offset, UTC ISO, or "YYYY-MM-DDTHH:mm" in Asia/Jakarta)
 * to a canonical UTC ISO 8601 string ("YYYY-MM-DDTHH:mm:ss.sssZ").
 */
export function toUtcIso(dateStr: string): string {
  const trimmed = dateStr.trim();
  // If no timezone offset is present, treat as Asia/Jakarta (+07:00)
  const hasTz = /([zZ]|[+-]\d{2}:?\d{2})$/.test(trimmed);
  const normalized = hasTz
    ? trimmed
    : /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(trimmed)
      ? `${trimmed}:00+07:00`
      : /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(trimmed)
        ? `${trimmed}+07:00`
        : /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
          ? `${trimmed}T12:00:00+07:00`
          : trimmed;

  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error(`Format tanggal tidak valid: ${dateStr}`);
  }
  return parsed.toISOString();
}

/**
 * Get YYYY-MM-DD in Asia/Jakarta timezone for a given Date or UTC ISO string
 */
export function getJakartaDateKey(input: string | Date): string {
  const date = typeof input === "string" ? new Date(input) : input;
  const parts = new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone: JAKARTA_TZ,
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "01";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/**
 * Get YYYY-MM in Asia/Jakarta timezone
 */
export function getJakartaMonthKey(input: string | Date): string {
  return getJakartaDateKey(input).slice(0, 7);
}
