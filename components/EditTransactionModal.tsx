"use client";

import { useState, useEffect, type FormEvent } from "react";
import { Save, X } from "lucide-react";
import {
  CATEGORIES,
  TRANSACTION_TYPES,
  TRANSACTION_TYPE_LABELS,
  type Category,
  type TimeSource,
  type TransactionType,
} from "@/lib/constants";
import { toJakartaDateTimeLocalValue } from "@/lib/format";

export interface SavedTransactionItem {
  id: string;
  merchant: string;
  total: number;
  tanggal_jam: string;
  kategori: Category;
  jenis: TransactionType;
  item: Array<{ nama: string; harga: number }>;
  catatan: string;
  sumber_waktu: TimeSource;
}

interface EditTransactionModalProps {
  transaction: SavedTransactionItem | null;
  onClose: () => void;
  onSaved: () => void;
}

export function EditTransactionModal({
  transaction,
  onClose,
  onSaved,
}: EditTransactionModalProps) {
  const [merchant, setMerchant] = useState(transaction?.merchant ?? "");
  const [totalStr, setTotalStr] = useState(
    transaction ? String(transaction.total) : ""
  );
  const [dateTimeLocal, setDateTimeLocal] = useState(
    transaction ? toJakartaDateTimeLocalValue(transaction.tanggal_jam) : ""
  );
  const [kategori, setKategori] = useState<Category>(
    transaction?.kategori ?? "Makanan dan Minuman"
  );
  const [jenis, setJenis] = useState<TransactionType>(
    transaction?.jenis ?? "struk_belanja"
  );
  const [catatan, setCatatan] = useState(transaction?.catatan ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (transaction) {
      setMerchant(transaction.merchant ?? "");
      setTotalStr(transaction.total ? String(transaction.total) : "");
      setDateTimeLocal(
        transaction.tanggal_jam
          ? toJakartaDateTimeLocalValue(transaction.tanggal_jam)
          : ""
      );
      setKategori(transaction.kategori ?? "Makanan dan Minuman");
      setJenis(transaction.jenis ?? "struk_belanja");
      setCatatan(transaction.catatan ?? "");
      setError(null);
    }
  }, [transaction]);

  if (!transaction) return null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!transaction) return;

    const cleanTotal = parseInt(totalStr.replace(/[^\d]/g, ""), 10);
    if (!merchant.trim()) {
      setError("Nama merchant wajib diisi.");
      return;
    }
    if (!Number.isFinite(cleanTotal) || cleanTotal <= 0) {
      setError("Total harus lebih dari Rp 0.");
      return;
    }

    setSaving(true);
    setError(null);

    try {
      const res = await fetch(`/api/transactions/${transaction.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          merchant: merchant.trim(),
          total: cleanTotal,
          tanggal_jam: dateTimeLocal,
          kategori,
          jenis,
          catatan: catatan.trim(),
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Gagal menyimpan perubahan.");
        setSaving(false);
        return;
      }

      onSaved();
      onClose();
    } catch {
      setError("Gagal menghubungi server.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-ink/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4 animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-tx-title"
    >
      <div className="w-full max-w-lg bg-paper-card border-t-2 sm:border-2 border-paper-border rounded-t-2xl sm:rounded-2xl p-5 sm:p-6 shadow-xl max-h-[92vh] overflow-y-auto animate-sheet-up sm:animate-modal-pop">
        <div className="flex items-center justify-between pb-4 border-b border-paper-border">
          <h2 id="edit-tx-title" className="text-lg font-bold text-ink">
            Edit Transaksi
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="w-10 h-10 rounded-xl flex items-center justify-center text-ink-muted hover:bg-paper-subtle hover:rotate-90 active:scale-95 transition-all duration-200"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 pt-4">
          <div>
            <label className="block text-xs font-semibold text-ink-muted mb-1">
              Merchant / Penerima / Pengirim
            </label>
            <input
              type="text"
              value={merchant}
              onChange={(e) => setMerchant(e.target.value)}
              required
              className="w-full min-h-[46px] px-3.5 py-2.5 rounded-xl bg-paper-subtle border border-paper-border text-sm font-medium text-ink focus:outline-none focus:ring-2 focus:ring-stamp"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-ink-muted mb-1">
                Total (Rupiah)
              </label>
              <input
                type="number"
                inputMode="numeric"
                min={1}
                value={totalStr}
                onChange={(e) => setTotalStr(e.target.value)}
                required
                className="w-full min-h-[46px] px-3.5 py-2.5 rounded-xl bg-paper-subtle border border-paper-border text-sm font-mono font-bold text-ink focus:outline-none focus:ring-2 focus:ring-stamp"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-ink-muted mb-1">
                Tanggal & Jam (WIB)
              </label>
              <input
                type="datetime-local"
                value={dateTimeLocal}
                onChange={(e) => setDateTimeLocal(e.target.value)}
                required
                className="w-full min-h-[46px] px-3.5 py-2.5 rounded-xl bg-paper-subtle border border-paper-border text-sm font-mono text-ink focus:outline-none focus:ring-2 focus:ring-stamp"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-ink-muted mb-1">
                Kategori
              </label>
              <select
                value={kategori}
                onChange={(e) => {
                  const nextCat = e.target.value as Category;
                  setKategori(nextCat);
                  if (nextCat === "Pemasukan") {
                    setJenis("uang_masuk");
                  } else if (nextCat === "Tarik Tunai") {
                    setJenis("tarik_tunai");
                  } else if (nextCat === "E-Wallet") {
                    setJenis("ewallet");
                  } else if (jenis === "uang_masuk" || jenis === "tarik_tunai") {
                    setJenis("transfer");
                  }
                }}
                className="w-full min-h-[46px] px-3 py-2.5 rounded-xl bg-paper-subtle border border-paper-border text-sm font-medium text-ink focus:outline-none focus:ring-2 focus:ring-stamp"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-ink-muted mb-1">
                Jenis Bukti
              </label>
              <select
                value={jenis}
                onChange={(e) => {
                  const nextJenis = e.target.value as TransactionType;
                  setJenis(nextJenis);
                  if (nextJenis === "uang_masuk") {
                    setKategori("Pemasukan");
                  } else if (nextJenis === "tarik_tunai") {
                    setKategori("Tarik Tunai");
                  } else if (nextJenis === "ewallet") {
                    if (kategori === "Pemasukan" || kategori === "Tarik Tunai") {
                      setKategori("E-Wallet");
                    }
                  } else if (kategori === "Pemasukan" || kategori === "Tarik Tunai") {
                    setKategori("Transfer");
                  }
                }}
                className="w-full min-h-[46px] px-3 py-2.5 rounded-xl bg-paper-subtle border border-paper-border text-sm font-medium text-ink focus:outline-none focus:ring-2 focus:ring-stamp"
              >
                {TRANSACTION_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {TRANSACTION_TYPE_LABELS[t]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <p className="text-xs text-ink-muted bg-stamp-light/60 border border-stamp/20 rounded-xl px-3 py-2">
            Pilihan kategori untuk <strong>{merchant || "merchant ini"}</strong>{" "}
            akan diingat otomatis untuk upload struk berikutnya.
          </p>

          <div>
            <label className="block text-xs font-semibold text-ink-muted mb-1">
              Catatan
            </label>
            <input
              type="text"
              value={catatan}
              onChange={(e) => setCatatan(e.target.value)}
              placeholder="Catatan tambahan..."
              className="w-full min-h-[46px] px-3.5 py-2.5 rounded-xl bg-paper-subtle border border-paper-border text-sm text-ink focus:outline-none focus:ring-2 focus:ring-stamp"
            />
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-stamp-redLight text-stamp-red text-xs font-semibold">
              {error}
            </div>
          )}

          <div className="flex gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 min-h-[48px] rounded-xl border border-paper-border bg-paper-subtle hover:bg-paper active:scale-[0.98] text-ink font-semibold text-sm transition-all duration-150"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="flex-[2] min-h-[48px] rounded-xl bg-stamp hover:bg-stamp-hover active:scale-[0.98] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-all duration-150 shadow-sm hover:shadow disabled:opacity-60"
            >
              <Save className="w-4 h-4" />
              {saving ? "Menyimpan..." : "Simpan Perubahan"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
