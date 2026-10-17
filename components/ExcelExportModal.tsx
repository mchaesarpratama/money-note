"use client";

import { useState } from "react";
import { Download, FileSpreadsheet, X } from "lucide-react";
import { getJakartaDateKey } from "@/lib/format";

interface ExcelExportModalProps {
  open: boolean;
  onClose: () => void;
}

type RangePreset = "this_month" | "last_month" | "custom";

function getPresetDates(preset: "this_month" | "last_month"): {
  from: string;
  to: string;
} {
  const todayStr = getJakartaDateKey(new Date()); // YYYY-MM-DD
  const [year, month] = todayStr.split("-").map(Number);

  if (preset === "this_month") {
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    return {
      from: `${year}-${String(month).padStart(2, "0")}-01`,
      to: `${year}-${String(month).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`,
    };
  }

  // Bulan lalu
  const prevYear = month === 1 ? year - 1 : year;
  const prevMonth = month === 1 ? 12 : month - 1;
  const prevLastDay = new Date(Date.UTC(prevYear, prevMonth, 0)).getUTCDate();
  return {
    from: `${prevYear}-${String(prevMonth).padStart(2, "0")}-01`,
    to: `${prevYear}-${String(prevMonth).padStart(2, "0")}-${String(prevLastDay).padStart(2, "0")}`,
  };
}

export function ExcelExportModal({ open, onClose }: ExcelExportModalProps) {
  const initialRange = getPresetDates("this_month");
  const [preset, setPreset] = useState<RangePreset>("this_month");
  const [fromDate, setFromDate] = useState(initialRange.from);
  const [toDate, setToDate] = useState(initialRange.to);
  const [downloading, setDownloading] = useState(false);

  if (!open) return null;

  function handleSelectPreset(next: RangePreset) {
    setPreset(next);
    if (next === "this_month" || next === "last_month") {
      const range = getPresetDates(next);
      setFromDate(range.from);
      setToDate(range.to);
    }
  }

  async function handleDownload() {
    setDownloading(true);
    try {
      const start = fromDate <= toDate ? fromDate : toDate;
      const end = fromDate <= toDate ? toDate : fromDate;
      const url = `/api/export?from=${encodeURIComponent(start)}&to=${encodeURIComponent(end)}`;

      const res = await fetch(url);
      if (!res.ok) {
        throw new Error("Gagal membuat file Excel.");
      }

      const blob = await res.blob();
      const downloadUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = downloadUrl;
      a.download = `keuangan_${start}_sampai_${end}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(downloadUrl);
      onClose();
    } catch {
      alert("Gagal mengunduh file Excel. Coba lagi.");
    } finally {
      setDownloading(false);
    }
  }

  const startLabel = fromDate <= toDate ? fromDate : toDate;
  const endLabel = fromDate <= toDate ? toDate : fromDate;

  return (
    <div
      className="fixed inset-0 z-50 bg-ink/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4 animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="excel-modal-title"
    >
      <div className="w-full max-w-md bg-paper-card border-t-2 sm:border-2 border-paper-border rounded-t-2xl sm:rounded-2xl p-5 sm:p-6 shadow-xl animate-sheet-up sm:animate-modal-pop">
        <div className="flex items-center justify-between pb-4 border-b border-paper-border">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-stamp-light text-stamp flex items-center justify-center">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <h2 id="excel-modal-title" className="text-lg font-bold text-ink">
                Unduh Rekap Excel (.xlsx)
              </h2>
              <p className="text-xs text-ink-muted">
                Lengkap dengan rumus SUMIFS & ringkasan kategori
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup dialog"
            className="w-10 h-10 rounded-xl flex items-center justify-center text-ink-muted hover:bg-paper-subtle hover:rotate-90 active:scale-95 transition-all duration-200"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="py-5 space-y-4">
          <div>
            <label className="block text-xs font-semibold text-ink-muted mb-2">
              Pilih Rentang Waktu
            </label>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => handleSelectPreset("this_month")}
                className={`min-h-[46px] px-3 py-2 rounded-xl text-sm font-semibold border active:scale-95 transition-all duration-150 ${
                  preset === "this_month"
                    ? "bg-stamp text-white border-stamp shadow-sm"
                    : "bg-paper-subtle text-ink border-paper-border hover:bg-paper"
                }`}
              >
                Bulan Ini
              </button>
              <button
                type="button"
                onClick={() => handleSelectPreset("last_month")}
                className={`min-h-[46px] px-3 py-2 rounded-xl text-sm font-semibold border active:scale-95 transition-all duration-150 ${
                  preset === "last_month"
                    ? "bg-stamp text-white border-stamp shadow-sm"
                    : "bg-paper-subtle text-ink border-paper-border hover:bg-paper"
                }`}
              >
                Bulan Lalu
              </button>
              <button
                type="button"
                onClick={() => handleSelectPreset("custom")}
                className={`min-h-[46px] px-3 py-2 rounded-xl text-sm font-semibold border active:scale-95 transition-all duration-150 ${
                  preset === "custom"
                    ? "bg-stamp text-white border-stamp shadow-sm"
                    : "bg-paper-subtle text-ink border-paper-border hover:bg-paper"
                }`}
              >
                Kustom
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="excel-from"
                className="block text-xs font-semibold text-ink-muted mb-1"
              >
                Dari Tanggal
              </label>
              <input
                id="excel-from"
                type="date"
                value={fromDate}
                onChange={(e) => {
                  setPreset("custom");
                  setFromDate(e.target.value);
                }}
                className="w-full min-h-[46px] px-3 py-2 rounded-xl bg-paper-subtle border border-paper-border text-sm font-mono text-ink focus:outline-none focus:ring-2 focus:ring-stamp"
              />
            </div>
            <div>
              <label
                htmlFor="excel-to"
                className="block text-xs font-semibold text-ink-muted mb-1"
              >
                Sampai Tanggal
              </label>
              <input
                id="excel-to"
                type="date"
                value={toDate}
                onChange={(e) => {
                  setPreset("custom");
                  setToDate(e.target.value);
                }}
                className="w-full min-h-[46px] px-3 py-2 rounded-xl bg-paper-subtle border border-paper-border text-sm font-mono text-ink focus:outline-none focus:ring-2 focus:ring-stamp"
              />
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-paper-subtle border border-paper-border text-xs text-ink-muted space-y-1">
            <div className="font-semibold text-ink">Nama file:</div>
            <div className="font-mono text-ink break-all">
              keuangan_{startLabel}_sampai_{endLabel}.xlsx
            </div>
            <div className="pt-1 text-[11px]">
              Berisi 3 sheet: <strong>Transaksi</strong>,{" "}
              <strong>Ringkasan Bulanan</strong> (rumus SUMIFS), dan{" "}
              <strong>Per Kategori</strong>.
            </div>
          </div>
        </div>

        <div className="flex gap-2.5 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 min-h-[48px] rounded-xl border border-paper-border bg-paper-subtle text-ink font-semibold text-sm hover:bg-paper active:scale-[0.98] transition-all duration-150"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={handleDownload}
            disabled={downloading}
            className="flex-[2] min-h-[48px] rounded-xl bg-stamp hover:bg-stamp-hover active:scale-[0.98] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-all duration-150 shadow-sm hover:shadow disabled:opacity-60"
          >
            <Download className="w-4 h-4" />
            {downloading ? "Menyiapkan Excel..." : "Unduh .xlsx"}
          </button>
        </div>
      </div>
    </div>
  );
}
