"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
} from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  BarChart3,
  Camera,
  Check,
  Clock,
  Edit3,
  Eye,
  EyeOff,
  FileSpreadsheet,
  ImagePlus,
  ListFilter,
  LogOut,
  Plus,
  ReceiptText,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Wallet,
  X,
} from "lucide-react";
import {
  CATEGORIES,
  TIME_SOURCE_LABELS,
  TRANSACTION_TYPES,
  TRANSACTION_TYPE_LABELS,
  isIncomeTransaction,
  normalizeMerchantKey,
  type Category,
  type TimeSource,
  type TransactionType,
} from "@/lib/constants";
import {
  formatDateTimeId,
  formatRupiah,
  getJakartaDateKey,
  toJakartaDateTimeLocalValue,
} from "@/lib/format";
import { prepareAndCompressImage } from "@/lib/client-image";
import { ChartsPanel } from "./ChartsPanel";
import {
  EditTransactionModal,
  type SavedTransactionItem,
} from "./EditTransactionModal";
import { ExcelExportModal } from "./ExcelExportModal";

interface DraftReceipt {
  draftId: string;
  fileName: string;
  previewUrl?: string;
  sizeInfo?: string;
  merchant: string;
  total: number;
  dateTimeLocal: string; // YYYY-MM-DDTHH:mm in WIB
  kategori: Category;
  jenis: TransactionType;
  item: Array<{ nama: string; harga: number }>;
  catatan: string;
  sumber_waktu: TimeSource;
  perlu_diperiksa: boolean;
  alasan_periksa?: string;
  kategori_diingat?: boolean;
  image_hash?: string | null;
  duplikat?: {
    terdeteksi: boolean;
    alasan?: string;
  };
}

type DateFilterPreset =
  | "all"
  | "today"
  | "this_week"
  | "this_month"
  | "last_month"
  | "custom";

function computeDateRangeForPreset(preset: DateFilterPreset): {
  from: string;
  to: string;
} {
  if (preset === "all") return { from: "", to: "" };
  const now = new Date();
  const todayKey = getJakartaDateKey(now);
  const [y, m, d] = todayKey.split("-").map(Number);

  if (preset === "today") {
    return { from: todayKey, to: todayKey };
  }

  if (preset === "this_week") {
    const utc = new Date(Date.UTC(y, m - 1, d));
    const day = utc.getUTCDay();
    const diff = day === 0 ? 6 : day - 1;
    utc.setUTCDate(utc.getUTCDate() - diff);
    return { from: utc.toISOString().slice(0, 10), to: todayKey };
  }

  if (preset === "this_month") {
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return {
      from: `${y}-${String(m).padStart(2, "0")}-01`,
      to: `${y}-${String(m).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`,
    };
  }

  if (preset === "last_month") {
    const py = m === 1 ? y - 1 : y;
    const pm = m === 1 ? 12 : m - 1;
    const lastDay = new Date(Date.UTC(py, pm, 0)).getUTCDate();
    return {
      from: `${py}-${String(pm).padStart(2, "0")}-01`,
      to: `${py}-${String(pm).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`,
    };
  }

  return { from: "", to: "" };
}

export function DashboardClient() {
  const router = useRouter();
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);

  // State antrean kartu konfirmasi hasil ekstraksi
  const [drafts, setDrafts] = useState<DraftReceipt[]>([]);
  const [extractingCount, setExtractingCount] = useState(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [savingDraftId, setSavingDraftId] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  // State data rekap transaksi & ringkasan
  const [transactions, setTransactions] = useState<SavedTransactionItem[]>([]);
  const [summary, setSummary] = useState({
    todayTotal: 0,
    weekTotal: 0,
    monthTotal: 0,
    todayIncome: 0,
    weekIncome: 0,
    monthIncome: 0,
    monthNet: 0,
    allTimeIncome: 0,
    allTimeExpense: 0,
    allTimeNet: 0,
    initialBalance: 0,
    realBalance: 0,
    filteredTotal: 0,
    filteredExpense: 0,
    filteredIncome: 0,
    filteredNet: 0,
    filteredCount: 0,
  });
  const [merchantRules, setMerchantRules] = useState<Record<string, Category>>(
    {}
  );
  const [loadingTx, setLoadingTx] = useState(true);

  // State filter rekap
  const [datePreset, setDatePreset] = useState<DateFilterPreset>("this_month");
  const initialRange = computeDateRangeForPreset("this_month");
  const [filterFrom, setFilterFrom] = useState(initialRange.from);
  const [filterTo, setFilterTo] = useState(initialRange.to);
  const [filterCategory, setFilterCategory] = useState<string>("Semua");
  const [filterType, setFilterType] = useState<string>("Semua");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [activeTab, setActiveTab] = useState<"list" | "charts">("list");

  // Modal state
  const [excelModalOpen, setExcelModalOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<SavedTransactionItem | null>(null);
  const [initialBalanceModalOpen, setInitialBalanceModalOpen] = useState(false);
  const [initialBalanceInput, setInitialBalanceInput] = useState("");
  const [savingBalance, setSavingBalance] = useState(false);
  const [isBalanceHidden, setIsBalanceHidden] = useState(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("nota_kas_hide_balance");
      if (saved === "true") setIsBalanceHidden(true);
    } catch {}
  }, []);

  function toggleHideBalance() {
    setIsBalanceHidden((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("nota_kas_hide_balance", String(next));
      } catch {}
      return next;
    });
  }

  function showToast(msg: string) {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((cur) => (cur === msg ? null : cur));
    }, 3500);
  }

  async function handleSaveInitialBalance(e: FormEvent) {
    e.preventDefault();
    setSavingBalance(true);
    try {
      const cleanNum = Math.round(
        Number(initialBalanceInput.replace(/[^0-9]/g, "")) || 0
      );
      const res = await fetch("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ initial_balance: String(cleanNum) }),
      });
      if (res.ok) {
        showToast("Saldo awal berhasil diperbarui!");
        setInitialBalanceModalOpen(false);
        fetchTransactions();
      } else {
        const data = await res.json().catch(() => ({}));
        showToast(data.error || "Gagal menyimpan saldo awal");
      }
    } catch {
      showToast("Terjadi gangguan jaringan saat menyimpan saldo awal");
    } finally {
      setSavingBalance(false);
    }
  }

  const fetchTransactions = useCallback(async () => {
    setLoadingTx(true);
    try {
      const params = new URLSearchParams();
      if (filterFrom) params.set("from", filterFrom);
      if (filterTo) params.set("to", filterTo);
      if (filterCategory && filterCategory !== "Semua") {
        params.set("category", filterCategory);
      }
      if (filterType && filterType !== "Semua") {
        params.set("type", filterType);
      }
      if (searchQuery.trim()) {
        params.set("q", searchQuery.trim());
      }

      const res = await fetch(`/api/transactions?${params.toString()}`);
      if (res.status === 401) {
        router.replace("/login");
        return;
      }
      if (!res.ok) return;

      const data = await res.json();
      setTransactions(data.transactions || []);
      if (data.summary) setSummary(data.summary);
      if (data.merchantRules) setMerchantRules(data.merchantRules);
    } catch {
      // Abaikan gangguan jaringan sementara
    } finally {
      setLoadingTx(false);
    }
  }, [filterFrom, filterTo, filterCategory, filterType, searchQuery, router]);

  useEffect(() => {
    fetchTransactions();
  }, [fetchTransactions]);

  // Memproses banyak file gambar sekaligus (kompresi client + kirim ke /api/extract)
  const processFiles = useCallback(async (fileList: File[] | FileList) => {
    const files = Array.from(fileList).filter((f) =>
      f.type.startsWith("image/")
    );
    if (files.length === 0) {
      setUploadError(
        "Pilih file gambar (JPG, PNG, WebP, atau HEIC) dari kamera atau galeri."
      );
      return;
    }

    setUploadError(null);
    setExtractingCount((c) => c + files.length);

    for (const file of files) {
      try {
        const prepared = await prepareAndCompressImage(file);
        const origKb = Math.max(1, Math.round(prepared.originalSize / 1024));
        const compKb = Math.max(1, Math.round(prepared.compressedSize / 1024));

        const formData = new FormData();
        formData.append("file", prepared.compressedBlob, file.name || "struk.jpg");
        formData.append("sha256", prepared.sha256);
        if (prepared.exifIso) {
          formData.append("exifIso", prepared.exifIso);
        }

        const res = await fetch("/api/extract", {
          method: "POST",
          body: formData,
        });

        const payload = await res.json().catch(() => ({}));

        if (!res.ok) {
          URL.revokeObjectURL(prepared.previewUrl);
          setUploadError(
            payload.error ||
              `Gagal mengekstrak "${file.name}". Pastikan gambar jelas dan coba lagi.`
          );
          continue;
        }

        const extList = Array.isArray(payload.data) ? payload.data : [payload.data];
        const newDrafts: DraftReceipt[] = extList.map((ext: any, idx: number) => ({
          draftId: `${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 8)}`,
          fileName:
            extList.length > 1
              ? `${file.name} • ${ext.merchant || `Baris ${idx + 1}`}`
              : file.name || "Foto Struk",
          previewUrl: prepared.previewUrl,
          sizeInfo: `${origKb} KB → ${compKb} KB`,
          merchant: ext.merchant || "",
          total: typeof ext.total === "number" ? ext.total : 0,
          dateTimeLocal: toJakartaDateTimeLocalValue(ext.tanggal_jam),
          kategori: (ext.kategori as Category) || "Lainnya",
          jenis: (ext.jenis as TransactionType) || "transfer",
          item: Array.isArray(ext.item) ? ext.item : [],
          catatan: ext.catatan || "",
          sumber_waktu: (ext.sumber_waktu as TimeSource) || "upload",
          perlu_diperiksa: Boolean(ext.perlu_diperiksa),
          alasan_periksa: ext.alasan_periksa,
          kategori_diingat: Boolean(ext.kategori_diingat),
          image_hash: ext.image_hash || prepared.sha256,
          duplikat: ext.duplikat,
        }));

        setDrafts((prev) => [...newDrafts, ...prev]);
        if (newDrafts.length > 1) {
          showToast(`Berhasil membaca ${newDrafts.length} transaksi dari mutasi`);
        }
      } catch (err) {
        setUploadError(
          err instanceof Error
            ? err.message
            : "Terjadi kesalahan saat mengompres atau mengunggah gambar."
        );
      } finally {
        setExtractingCount((c) => Math.max(0, c - 1));
      }
    }
  }, []);

  // Listener Paste (Ctrl+V / Tempel gambar langsung di halaman)
  useEffect(() => {
    function handlePaste(e: ClipboardEvent) {
      const items = e.clipboardData?.items;
      if (!items) return;
      const imageFiles: File[] = [];
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.type.startsWith("image/")) {
          const f = item.getAsFile();
          if (f) imageFiles.push(f);
        }
      }
      if (imageFiles.length > 0) {
        e.preventDefault();
        processFiles(imageFiles);
      }
    }

    window.addEventListener("paste", handlePaste);
    return () => window.removeEventListener("paste", handlePaste);
  }, [processFiles]);

  function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    if (e.target.files && e.target.files.length > 0) {
      processFiles(e.target.files);
      e.target.value = "";
    }
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      processFiles(e.dataTransfer.files);
    }
  }

  // Fungsi simulasi contoh struk untuk mencoba alur konfirmasi tanpa upload foto
  function handleAddSampleDraft() {
    const samples: Array<{
      merchant: string;
      total: number;
      kategori: Category;
      jenis: TransactionType;
      item: Array<{ nama: string; harga: number }>;
      catatan: string;
    }> = [
      {
        merchant: "Indomaret Point Sudirman",
        total: 43500,
        kategori: "Belanja",
        jenis: "struk_belanja",
        item: [
          { nama: "Kopi Susu Gula Aren", harga: 18000 },
          { nama: "Roti Tawar Kupas", harga: 15500 },
          { nama: "Air Mineral 600ml x2", harga: 10000 },
        ],
        catatan: "Tunai / Struk Kasir",
      },
      {
        merchant: "RM Padang Sederhana",
        total: 68000,
        kategori: "Makanan dan Minuman",
        jenis: "transfer",
        item: [
          { nama: "Nasi Rendang + Sayur", harga: 38000 },
          { nama: "Ayam Pop + Es Teh Tawar", harga: 30000 },
        ],
        catatan: "QRIS BCA Mobile • Ref 8291042",
      },
    ];
    const picked = samples[drafts.length % samples.length];
    const norm = normalizeMerchantKey(picked.merchant);
    const rememberedCat = merchantRules[norm];

    const sampleDraft: DraftReceipt = {
      draftId: `sample-${Date.now()}`,
      fileName: "contoh_struk.jpg",
      sizeInfo: "Contoh Simulasi",
      merchant: picked.merchant,
      total: picked.total,
      dateTimeLocal: toJakartaDateTimeLocalValue(new Date().toISOString()),
      kategori: rememberedCat || picked.kategori,
      jenis: picked.jenis,
      item: picked.item,
      catatan: picked.catatan,
      sumber_waktu: "struk",
      perlu_diperiksa: false,
      kategori_diingat: Boolean(rememberedCat),
      image_hash: null,
      duplikat: { terdeteksi: false },
    };

    setDrafts((prev) => [sampleDraft, ...prev]);
  }

  function updateDraft(draftId: string, patch: Partial<DraftReceipt>) {
    setDrafts((prev) =>
      prev.map((d) => {
        if (d.draftId !== draftId) return d;
        const updated = { ...d, ...patch };
        if (patch.kategori !== undefined) {
          if (patch.kategori === "Pemasukan") {
            updated.jenis = "uang_masuk";
          } else if (patch.kategori === "Tarik Tunai") {
            updated.jenis = "tarik_tunai";
          } else if (patch.kategori === "E-Wallet") {
            updated.jenis = "ewallet";
          } else if (d.jenis === "uang_masuk" || d.jenis === "tarik_tunai") {
            updated.jenis = "transfer";
          }
        }
        if (patch.jenis !== undefined) {
          if (patch.jenis === "uang_masuk") {
            updated.kategori = "Pemasukan";
          } else if (patch.jenis === "tarik_tunai") {
            updated.kategori = "Tarik Tunai";
          } else if (patch.jenis === "ewallet") {
            if (d.kategori === "Pemasukan" || d.kategori === "Tarik Tunai") {
              updated.kategori = "E-Wallet";
            }
          } else if (d.kategori === "Pemasukan" || d.kategori === "Tarik Tunai") {
            updated.kategori = "Transfer";
          }
        }
        // Jika user mengetik nama merchant yang sudah punya aturan kategori di memori, terapkan otomatis (khusus pengeluaran)
        if (
          patch.merchant !== undefined &&
          updated.jenis !== "uang_masuk" &&
          updated.kategori !== "Pemasukan"
        ) {
          const norm = normalizeMerchantKey(patch.merchant);
          const remembered = merchantRules[norm];
          if (remembered && remembered !== "Pemasukan") {
            updated.kategori = remembered;
            updated.kategori_diingat = true;
          } else {
            updated.kategori_diingat = false;
          }
        }
        return updated;
      })
    );
  }

  function discardDraft(draftId: string) {
    setDrafts((prev) => {
      const target = prev.find((d) => d.draftId === draftId);
      if (target?.previewUrl) {
        URL.revokeObjectURL(target.previewUrl);
      }
      return prev.filter((d) => d.draftId !== draftId);
    });
  }

  async function saveDraft(draft: DraftReceipt) {
    if (!draft.merchant.trim()) {
      setUploadError("Nama merchant pada kartu konfirmasi tidak boleh kosong.");
      return;
    }
    if (!Number.isFinite(draft.total) || draft.total <= 0) {
      setUploadError("Total Rupiah harus lebih dari Rp 0.");
      return;
    }

    setSavingDraftId(draft.draftId);
    setUploadError(null);

    try {
      const res = await fetch("/api/transactions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          merchant: draft.merchant.trim(),
          total: Math.round(draft.total),
          tanggal_jam: draft.dateTimeLocal,
          kategori: draft.kategori,
          jenis: draft.jenis,
          item: draft.item,
          catatan: draft.catatan,
          sumber_waktu: draft.sumber_waktu,
          image_hash: draft.image_hash,
          remember_category: true,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setUploadError(data.error || "Gagal menyimpan transaksi.");
        return;
      }

      discardDraft(draft.draftId);
      showToast(`Tersimpan: ${draft.merchant} (${formatRupiah(draft.total)})`);
      await fetchTransactions();
    } catch {
      setUploadError("Gagal menghubungi server saat menyimpan.");
    } finally {
      setSavingDraftId(null);
    }
  }

  function discardDuplicateDrafts() {
    setDrafts((prev) => {
      const dupCount = prev.filter((d) => d.duplikat?.terdeteksi).length;
      if (dupCount > 0) {
        showToast(`${dupCount} transaksi duplikat dibuang dari antrean`);
      }
      return prev.filter((d) => !d.duplikat?.terdeteksi);
    });
  }

  function discardAllDrafts() {
    setDrafts((prev) => {
      prev.forEach((d) => {
        if (d.previewUrl) URL.revokeObjectURL(d.previewUrl);
      });
      return [];
    });
  }

  async function saveAllDrafts() {
    const validDrafts = drafts.filter(
      (d) => d.merchant.trim().length > 0 && d.total > 0
    );
    if (validDrafts.length === 0) {
      setUploadError(
        "Pastikan nama merchant dan total (> Rp 0) sudah terisi sebelum menyimpan semua."
      );
      return;
    }

    setSavingDraftId("all");
    setUploadError(null);

    try {
      const BATCH_SIZE = 100;
      const savedIds = new Set<string>();

      for (let i = 0; i < validDrafts.length; i += BATCH_SIZE) {
        const batch = validDrafts.slice(i, i + BATCH_SIZE);
        const res = await fetch("/api/transactions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            transactions: batch.map((d) => ({
              merchant: d.merchant.trim(),
              total: Math.round(d.total),
              tanggal_jam: d.dateTimeLocal,
              kategori: d.kategori,
              jenis: d.jenis,
              item: d.item,
              catatan: d.catatan,
              sumber_waktu: d.sumber_waktu,
              image_hash: d.image_hash,
              remember_category: true,
            })),
          }),
        });

        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setUploadError(data.error || "Gagal menyimpan semua transaksi.");
          break;
        }

        batch.forEach((d) => savedIds.add(d.draftId));
      }

      if (savedIds.size > 0) {
        setDrafts((prev) => {
          prev.forEach((d) => {
            if (savedIds.has(d.draftId) && d.previewUrl) {
              URL.revokeObjectURL(d.previewUrl);
            }
          });
          return prev.filter((d) => !savedIds.has(d.draftId));
        });

        showToast(`${savedIds.size} transaksi berhasil disimpan ke Buku Kas`);
        await fetchTransactions();
      }
    } catch {
      setUploadError("Gagal menghubungi server.");
    } finally {
      setSavingDraftId(null);
    }
  }

  async function handleDeleteTransaction(tx: SavedTransactionItem) {
    const ok = window.confirm(
      `Hapus transaksi "${tx.merchant}" senilai ${formatRupiah(tx.total)}?`
    );
    if (!ok) return;

    try {
      const res = await fetch(`/api/transactions/${tx.id}`, {
        method: "DELETE",
      });
      if (res.ok) {
        showToast("Transaksi dihapus");
        fetchTransactions();
      }
    } catch {
      alert("Gagal menghapus transaksi.");
    }
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
    router.refresh();
  }

  function handlePresetChange(next: DateFilterPreset) {
    setDatePreset(next);
    if (next !== "custom") {
      const range = computeDateRangeForPreset(next);
      setFilterFrom(range.from);
      setFilterTo(range.to);
    }
  }

  return (
    <div className="min-h-screen bg-paper pb-20">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 bg-paper/95 backdrop-blur-sm border-b border-paper-border">
        <div className="mx-auto max-w-2xl px-4 h-16 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-stamp text-white flex items-center justify-center shrink-0">
              <ReceiptText className="w-5 h-5" />
            </div>
            <div className="truncate">
              <h1 className="text-base font-bold text-ink leading-tight truncate">
                Nota Kas
              </h1>
              <p className="text-[11px] text-ink-muted leading-tight">
                Buku Kas Struk & Transfer
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setExcelModalOpen(true)}
              className="min-h-[42px] px-3.5 py-2 rounded-xl bg-stamp hover:bg-stamp-hover active:scale-95 text-white text-xs sm:text-sm font-semibold flex items-center gap-1.5 shadow-sm hover:shadow transition-all duration-150"
            >
              <FileSpreadsheet className="w-4 h-4 shrink-0" />
              <span>Unduh Excel</span>
            </button>

            <button
              type="button"
              onClick={handleLogout}
              title="Keluar"
              aria-label="Keluar dari sesi"
              className="w-10 h-10 rounded-xl border border-paper-border bg-paper-card hover:bg-paper-subtle active:scale-95 text-ink-muted hover:text-ink flex items-center justify-center transition-all duration-150"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Notifikasi Toast */}
      {toastMessage && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 px-4 py-3 rounded-xl bg-ink text-white text-sm font-medium shadow-xl flex items-center gap-2 max-w-[92vw] animate-toast-slide">
          <Check className="w-4 h-4 text-emerald-400 shrink-0" />
          <span className="truncate">{toastMessage}</span>
        </div>
      )}

      <main className="mx-auto max-w-2xl px-4 pt-5 space-y-6">
        {/* ====================================================================
            1. AREA UPLOAD UTAMA (Kamera, Galeri, Drag & Drop, Paste)
           ==================================================================== */}
        <section aria-labelledby="upload-heading">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            className={`rounded-2xl border-2 transition-all duration-200 p-4 sm:p-5 ${
              isDragging
                ? "border-stamp bg-stamp-light/60 scale-[1.01] shadow-md"
                : "border-paper-border bg-paper-card hover:border-paper-border/80"
            }`}
          >
            <div className="flex items-center justify-between gap-2 mb-3.5">
              <div>
                <h2
                  id="upload-heading"
                  className="text-base font-bold text-ink"
                >
                  Catat dari Foto Struk atau Bukti Transfer
                </h2>
                <p className="text-xs text-ink-muted">
                  Bisa pilih banyak gambar sekaligus, drag & drop, atau tempel
                  (Ctrl+V). Dikompres otomatis di HP.
                </p>
              </div>
            </div>

            {/* Input file tersembunyi untuk Kamera dan Galeri */}
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handleFileChange}
              className="hidden"
            />
            <input
              ref={galleryInputRef}
              type="file"
              accept="image/*"
              multiple
              onChange={handleFileChange}
              className="hidden"
            />

            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => cameraInputRef.current?.click()}
                disabled={extractingCount > 0}
                className="min-h-[58px] rounded-xl bg-stamp hover:bg-stamp-hover active:scale-[0.98] text-white font-semibold text-sm sm:text-base px-4 py-3 flex items-center justify-center gap-2.5 shadow-sm hover:shadow transition-all duration-150 disabled:opacity-60"
              >
                <Camera className="w-5 h-5 shrink-0" />
                <span>Ambil Foto Struk</span>
              </button>

              <button
                type="button"
                onClick={() => galleryInputRef.current?.click()}
                disabled={extractingCount > 0}
                className="min-h-[58px] rounded-xl bg-paper-subtle hover:bg-paper-border/50 active:scale-[0.98] border border-paper-border text-ink font-semibold text-sm sm:text-base px-4 py-3 flex items-center justify-center gap-2.5 transition-all duration-150 disabled:opacity-60"
              >
                <ImagePlus className="w-5 h-5 text-stamp shrink-0" />
                <span>Pilih dari Galeri</span>
              </button>
            </div>

            <div className="mt-3 pt-3 border-t border-dashed border-paper-border flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
              <span>
                Gambar asli tidak disimpan di server • Hemat kuota otomatis
              </span>
              <button
                type="button"
                onClick={handleAddSampleDraft}
                className="font-semibold text-stamp hover:underline inline-flex items-center gap-1 active:scale-95 transition-transform"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Muat Contoh Struk
              </button>
            </div>

            {extractingCount > 0 && (
              <div className="relative overflow-hidden mt-4 p-3.5 rounded-xl bg-stamp-light border border-stamp/30 flex items-center gap-3 text-sm font-medium text-ink animate-fade-in shadow-sm">
                <div className="absolute inset-x-0 h-0.5 scan-beam-line animate-scan-beam pointer-events-none" />
                <div className="w-4 h-4 rounded-full border-2 border-stamp border-t-transparent animate-spin shrink-0" />
                <span>
                  Mengompres & mengekstrak {extractingCount} gambar dengan AI...
                </span>
              </div>
            )}

            {uploadError && (
              <div
                role="alert"
                className="mt-4 p-3.5 rounded-xl bg-stamp-redLight border border-stamp-red/30 flex items-start justify-between gap-2 text-xs sm:text-sm font-medium text-stamp-red animate-fade-in"
              >
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{uploadError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setUploadError(null)}
                  className="text-stamp-red hover:opacity-75 active:scale-90 transition-transform"
                  aria-label="Tutup pesan error"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>
        </section>

        {/* ====================================================================
            2. ANTREAN KARTU KONFIRMASI (Bisa diedit sebelum Simpan / Buang)
           ==================================================================== */}
        {drafts.length > 0 && (
          <section className="space-y-4" aria-labelledby="confirm-heading">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2
                  id="confirm-heading"
                  className="text-base font-bold text-ink flex items-center gap-2"
                >
                  <span>Periksa & Konfirmasi Struk</span>
                  <span className="px-2 py-0.5 rounded-full bg-stamp text-white text-xs font-mono">
                    {drafts.length}
                  </span>
                </h2>
                <p className="text-xs text-ink-muted">
                  Periksa hasil bacaan sebelum disimpan ke Buku Kas.
                </p>
              </div>

              {drafts.length > 1 && (
                <div className="flex flex-wrap items-center gap-2">
                  {drafts.some((d) => d.duplikat?.terdeteksi) && (
                    <button
                      type="button"
                      onClick={discardDuplicateDrafts}
                      disabled={savingDraftId !== null}
                      className="min-h-[40px] px-3 py-2 rounded-xl border border-stamp-amber/50 bg-stamp-amberLight text-stamp-amber text-xs font-semibold flex items-center gap-1.5 active:scale-95 transition-all duration-150 hover:opacity-90 disabled:opacity-60"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>
                        Buang Duplikat (
                        {drafts.filter((d) => d.duplikat?.terdeteksi).length})
                      </span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={discardAllDrafts}
                    disabled={savingDraftId !== null}
                    className="min-h-[40px] px-3 py-2 rounded-xl border border-paper-border bg-paper-card hover:bg-stamp-redLight text-ink-muted hover:text-stamp-red text-xs font-semibold flex items-center gap-1.5 active:scale-95 transition-all duration-150 disabled:opacity-60"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Buang Semua</span>
                  </button>

                  <button
                    type="button"
                    onClick={saveAllDrafts}
                    disabled={savingDraftId !== null}
                    className="min-h-[42px] px-4 py-2 rounded-xl bg-stamp hover:bg-stamp-hover text-white text-xs sm:text-sm font-semibold flex items-center gap-1.5 shadow-sm hover:shadow active:scale-[0.98] transition-all duration-150 disabled:opacity-60"
                  >
                    <Check className="w-4 h-4" />
                    <span>
                      {savingDraftId === "all"
                        ? "Menyimpan..."
                        : `Simpan Semua (${drafts.length})`}
                    </span>
                  </button>
                </div>
              )}
            </div>

            <div className="space-y-4">
              {drafts.map((draft) => (
                <article
                  key={draft.draftId}
                  className={`bg-paper-card rounded-2xl border-2 p-4 sm:p-5 shadow-sm space-y-4 animate-fade-in-up transition-all duration-200 hover:shadow-md ${
                    draft.duplikat?.terdeteksi || draft.perlu_diperiksa
                      ? "border-stamp-amber"
                      : "border-stamp"
                  }`}
                >
                  {/* Header Kartu Konfirmasi: Preview + Badge Sumber Waktu */}
                  <div className="flex items-start justify-between gap-3 pb-3 border-b border-dashed border-paper-border">
                    <div className="flex items-center gap-3 min-w-0">
                      {draft.previewUrl ? (
                        <img
                          src={draft.previewUrl}
                          alt={draft.fileName}
                          className="w-12 h-14 object-cover rounded-lg border border-paper-border shrink-0 bg-paper-subtle"
                        />
                      ) : (
                        <div className="w-12 h-14 rounded-lg border border-paper-border bg-paper-subtle flex items-center justify-center text-ink-muted shrink-0">
                          <ReceiptText className="w-5 h-5" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-ink truncate">
                          {draft.fileName}
                        </div>
                        {draft.sizeInfo && (
                          <div className="text-[11px] font-mono text-ink-muted">
                            {draft.sizeInfo}
                          </div>
                        )}
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-paper-subtle border border-paper-border text-[11px] font-medium text-ink">
                            <Clock className="w-3 h-3 text-stamp" />
                            Sumber Waktu:{" "}
                            <strong>
                              {TIME_SOURCE_LABELS[draft.sumber_waktu]}
                            </strong>
                          </span>

                          {isIncomeTransaction(draft) && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 text-[11px] font-bold">
                              Uang Masuk (+)
                            </span>
                          )}

                          {draft.kategori_diingat && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-stamp-light text-stamp text-[11px] font-semibold">
                              Kategori Diingat Otomatis
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => discardDraft(draft.draftId)}
                      className="text-xs font-semibold text-stamp-red hover:bg-stamp-redLight px-2.5 py-1.5 rounded-lg inline-flex items-center gap-1 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Buang
                    </button>
                  </div>

                  {/* Peringatan Perlu Diperiksa */}
                  {draft.perlu_diperiksa && (
                    <div className="p-3 rounded-xl bg-stamp-amberLight border border-stamp-amber/40 text-xs text-ink flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-stamp-amber shrink-0 mt-0.5" />
                      <div>
                        <strong className="text-stamp-amber block">
                          Perlu Diperiksa
                        </strong>
                        <span>
                          {draft.alasan_periksa ||
                            "Sebagian data kurang jelas. Pastikan nama merchant dan angka total sudah tepat."}
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Peringatan Duplikat */}
                  {draft.duplikat?.terdeteksi && (
                    <div className="p-3 rounded-xl bg-stamp-redLight border border-stamp-red/40 text-xs text-stamp-red flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <div>
                        <strong className="block">
                          Peringatan Transaksi Duplikat
                        </strong>
                        <span>{draft.duplikat.alasan}</span>
                      </div>
                    </div>
                  )}

                  {/* Form Edit Kartu Konfirmasi */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-semibold text-ink-muted mb-1">
                        Nama Merchant / Toko / Penerima / Pengirim
                      </label>
                      <input
                        type="text"
                        value={draft.merchant}
                        onChange={(e) =>
                          updateDraft(draft.draftId, {
                            merchant: e.target.value,
                          })
                        }
                        placeholder="Contoh: Indomaret / Transfer BCA - Budi"
                        className="w-full min-h-[46px] px-3.5 py-2 rounded-xl bg-paper-subtle border border-paper-border text-sm font-semibold text-ink focus:outline-none focus:ring-2 focus:ring-stamp focus:bg-white"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-ink-muted mb-1">
                        Total Rupiah ({formatRupiah(draft.total)})
                      </label>
                      <input
                        type="number"
                        inputMode="numeric"
                        min={0}
                        value={draft.total || ""}
                        onChange={(e) => {
                          const val = parseInt(e.target.value || "0", 10);
                          updateDraft(draft.draftId, {
                            total: Number.isFinite(val) ? Math.max(0, val) : 0,
                          });
                        }}
                        placeholder="25000"
                        className="w-full min-h-[46px] px-3.5 py-2 rounded-xl bg-paper-subtle border border-paper-border text-base font-mono font-bold text-ink tabular-nums focus:outline-none focus:ring-2 focus:ring-stamp focus:bg-white"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-ink-muted mb-1">
                        Tanggal & Jam (WIB)
                      </label>
                      <input
                        type="datetime-local"
                        value={draft.dateTimeLocal}
                        onChange={(e) =>
                          updateDraft(draft.draftId, {
                            dateTimeLocal: e.target.value,
                          })
                        }
                        className="w-full min-h-[46px] px-3.5 py-2 rounded-xl bg-paper-subtle border border-paper-border text-sm font-mono text-ink focus:outline-none focus:ring-2 focus:ring-stamp focus:bg-white"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-ink-muted mb-1">
                        Kategori (Diingat per Merchant)
                      </label>
                      <select
                        value={draft.kategori}
                        onChange={(e) =>
                          updateDraft(draft.draftId, {
                            kategori: e.target.value as Category,
                          })
                        }
                        className="w-full min-h-[46px] px-3 py-2 rounded-xl bg-paper-subtle border border-paper-border text-sm font-semibold text-ink focus:outline-none focus:ring-2 focus:ring-stamp focus:bg-white"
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
                        Jenis Transaksi
                      </label>
                      <select
                        value={draft.jenis}
                        onChange={(e) =>
                          updateDraft(draft.draftId, {
                            jenis: e.target.value as TransactionType,
                          })
                        }
                        className="w-full min-h-[46px] px-3 py-2 rounded-xl bg-paper-subtle border border-paper-border text-sm font-semibold text-ink focus:outline-none focus:ring-2 focus:ring-stamp focus:bg-white"
                      >
                        {TRANSACTION_TYPES.map((t) => (
                          <option key={t} value={t}>
                            {TRANSACTION_TYPE_LABELS[t]}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-xs font-semibold text-ink-muted mb-1">
                        Catatan (Opsional)
                      </label>
                      <input
                        type="text"
                        value={draft.catatan}
                        onChange={(e) =>
                          updateDraft(draft.draftId, {
                            catatan: e.target.value,
                          })
                        }
                        placeholder="Catatan tambahan / rincian singkat..."
                        className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-paper-subtle border border-paper-border text-sm text-ink focus:outline-none focus:ring-2 focus:ring-stamp focus:bg-white"
                      />
                    </div>
                  </div>

                  {/* Rincian Item Struk (Opsional) */}
                  <div className="pt-2 border-t border-dashed border-paper-border">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs font-semibold text-ink-muted">
                        Rincian Item ({draft.item.length})
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          updateDraft(draft.draftId, {
                            item: [...draft.item, { nama: "", harga: 0 }],
                          })
                        }
                        className="text-xs font-semibold text-stamp hover:underline inline-flex items-center gap-1"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Tambah Item
                      </button>
                    </div>

                    {draft.item.length > 0 && (
                      <div className="space-y-2">
                        {draft.item.map((it, idx) => (
                          <div key={idx} className="flex items-center gap-2">
                            <input
                              type="text"
                              value={it.nama}
                              onChange={(e) => {
                                const next = [...draft.item];
                                next[idx] = {
                                  ...next[idx],
                                  nama: e.target.value,
                                };
                                updateDraft(draft.draftId, { item: next });
                              }}
                              placeholder="Nama item"
                              className="flex-1 min-h-[38px] px-2.5 py-1 rounded-lg bg-paper-subtle border border-paper-border text-xs text-ink"
                            />
                            <input
                              type="number"
                              inputMode="numeric"
                              value={it.harga || ""}
                              onChange={(e) => {
                                const next = [...draft.item];
                                next[idx] = {
                                  ...next[idx],
                                  harga: Math.max(
                                    0,
                                    parseInt(e.target.value || "0", 10) || 0
                                  ),
                                };
                                updateDraft(draft.draftId, { item: next });
                              }}
                              placeholder="Harga"
                              className="w-28 min-h-[38px] px-2.5 py-1 rounded-lg bg-paper-subtle border border-paper-border text-xs font-mono text-right text-ink"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const next = draft.item.filter(
                                  (_, i) => i !== idx
                                );
                                updateDraft(draft.draftId, { item: next });
                              }}
                              aria-label="Hapus item"
                              className="w-8 h-8 rounded-lg text-ink-muted hover:text-stamp-red flex items-center justify-center"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Tombol Simpan / Buang */}
                  <div className="flex gap-2.5 pt-2">
                    <button
                      type="button"
                      onClick={() => discardDraft(draft.draftId)}
                      className="flex-1 min-h-[48px] rounded-xl border border-paper-border bg-paper-subtle hover:bg-paper active:scale-[0.98] text-ink font-semibold text-sm transition-all duration-150"
                    >
                      Buang
                    </button>
                    <button
                      type="button"
                      onClick={() => saveDraft(draft)}
                      disabled={savingDraftId !== null}
                      className="flex-[2] min-h-[48px] rounded-xl bg-stamp hover:bg-stamp-hover active:scale-[0.98] text-white font-semibold text-sm flex items-center justify-center gap-2 shadow-sm hover:shadow transition-all duration-150 disabled:opacity-60"
                    >
                      <Check className="w-4 h-4" />
                      <span>
                        {savingDraftId === draft.draftId
                          ? "Menyimpan..."
                          : "Simpan Transaksi"}
                      </span>
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}

        {/* ====================================================================
            3. SALDO KAS RIIL & RINGKASAN PENGELUARAN
           ==================================================================== */}
        <section aria-label="Ringkasan saldo & pengeluaran" className="space-y-3">
          {/* Hero Card: Saldo Kas Riil yang Masih Ada */}
          <div className="rounded-2xl p-5 bg-gradient-to-br from-stamp to-[#084A37] text-white shadow-sm border border-stamp/40 relative overflow-hidden">
            <div className="flex items-start justify-between gap-3 relative z-10">
              <div>
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/15 border border-white/20 text-emerald-100 text-xs font-semibold">
                  <Wallet className="w-3.5 h-3.5" />
                  <span>Sisa Uang Riil (Saldo Kas)</span>
                </div>
                <div className="mt-2 flex items-center gap-2.5">
                  <div className="text-2xl sm:text-3xl font-mono font-bold text-white tracking-tight">
                    {isBalanceHidden ? "Rp ••••••••" : formatRupiah(summary.realBalance)}
                  </div>
                  <button
                    type="button"
                    onClick={toggleHideBalance}
                    title={isBalanceHidden ? "Tampilkan nominal" : "Sensor nominal (Privasi)"}
                    aria-label={isBalanceHidden ? "Tampilkan nominal" : "Sensor nominal"}
                    className="w-8 h-8 rounded-lg bg-white/15 hover:bg-white/25 active:scale-90 text-emerald-100 hover:text-white flex items-center justify-center transition-all duration-150 border border-white/20"
                  >
                    {isBalanceHidden ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setInitialBalanceInput(
                    summary.initialBalance > 0
                      ? new Intl.NumberFormat("id-ID").format(summary.initialBalance)
                      : ""
                  );
                  setInitialBalanceModalOpen(true);
                }}
                className="px-3 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 active:scale-95 text-xs font-semibold text-white flex items-center gap-1.5 transition-all duration-150 border border-white/20 shrink-0"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>Atur Saldo Awal</span>
              </button>
            </div>

            <div className="mt-4 pt-3.5 border-t border-white/20 grid grid-cols-2 gap-3 sm:gap-6 text-xs relative z-10">
              <div>
                <div className="text-emerald-100/80 text-[11px] font-medium">Total Pemasukan</div>
                <div className="font-mono font-bold text-emerald-200 mt-0.5 text-xs sm:text-sm truncate">
                  {isBalanceHidden ? "+Rp ••••••••" : `+${formatRupiah(summary.allTimeIncome)}`}
                </div>
              </div>
              <div>
                <div className="text-emerald-100/80 text-[11px] font-medium">Total Pengeluaran</div>
                <div className="font-mono font-bold text-rose-200 mt-0.5 text-xs sm:text-sm truncate">
                  {isBalanceHidden ? "-Rp ••••••••" : `-${formatRupiah(summary.allTimeExpense)}`}
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
            <div className="bg-paper-card border border-paper-border rounded-2xl p-3.5 sm:p-4 hover:border-stamp/40 hover:shadow-sm transition-all duration-200">
              <div className="text-[11px] font-semibold text-ink-muted">
                Keluar Hari Ini
              </div>
              <div className="mt-1 text-sm sm:text-lg font-mono font-bold text-ink tabular-nums truncate">
                {formatRupiah(summary.todayTotal)}
              </div>
              {summary.todayIncome > 0 && (
                <div className="mt-0.5 text-[11px] font-mono font-semibold text-emerald-700 truncate">
                  +{formatRupiah(summary.todayIncome)} masuk
                </div>
              )}
            </div>

            <div className="bg-paper-card border border-paper-border rounded-2xl p-3.5 sm:p-4 hover:border-stamp/40 hover:shadow-sm transition-all duration-200">
              <div className="text-[11px] font-semibold text-ink-muted">
                Keluar Minggu Ini
              </div>
              <div className="mt-1 text-sm sm:text-lg font-mono font-bold text-ink tabular-nums truncate">
                {formatRupiah(summary.weekTotal)}
              </div>
              {summary.weekIncome > 0 && (
                <div className="mt-0.5 text-[11px] font-mono font-semibold text-emerald-700 truncate">
                  +{formatRupiah(summary.weekIncome)} masuk
                </div>
              )}
            </div>

            <div className="bg-paper-card border border-paper-border rounded-2xl p-3.5 sm:p-4 hover:border-stamp/40 hover:shadow-sm transition-all duration-200">
              <div className="text-[11px] font-semibold text-ink-muted">
                Keluar Bulan Ini
              </div>
              <div className="mt-1 text-sm sm:text-lg font-mono font-bold text-stamp tabular-nums truncate">
                {formatRupiah(summary.monthTotal)}
              </div>
              {summary.monthIncome > 0 && (
                <div className="mt-0.5 text-[11px] font-mono font-semibold text-emerald-700 truncate">
                  +{formatRupiah(summary.monthIncome)} masuk
                </div>
              )}
            </div>
          </div>

          <div className="bg-paper-card border border-paper-border rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs hover:border-stamp/30 hover:shadow-sm transition-all duration-200">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span className="text-ink-muted">
                Uang Masuk Bulan Ini:{" "}
                <strong className="font-mono text-emerald-700">
                  +{formatRupiah(summary.monthIncome)}
                </strong>
              </span>
              <span className="text-ink-muted">
                Pengeluaran Bulan Ini:{" "}
                <strong className="font-mono text-stamp-red">
                  -{formatRupiah(summary.monthTotal)}
                </strong>
              </span>
            </div>
            <span className="text-ink-muted">
              Selisih Bersih:{" "}
              <strong
                className={`font-mono ${
                  summary.monthNet >= 0 ? "text-emerald-700" : "text-ink"
                }`}
              >
                {summary.monthNet >= 0
                  ? `+${formatRupiah(summary.monthNet)}`
                  : `-${formatRupiah(Math.abs(summary.monthNet))}`}
              </strong>
            </span>
          </div>
        </section>

        {/* ====================================================================
            4. FILTER, TAB DAFTAR TRANSAKSI & GRAFIK RECHARTS
           ==================================================================== */}
        <section className="space-y-4" aria-labelledby="rekap-heading">
          <div className="bg-paper-card border border-paper-border rounded-2xl p-4 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ListFilter className="w-4 h-4 text-stamp" />
                <h2 id="rekap-heading" className="text-sm font-bold text-ink">
                  Filter & Rekap Buku Kas
                </h2>
                {loadingTx && transactions.length > 0 && (
                  <div
                    className="w-3.5 h-3.5 rounded-full border-2 border-stamp border-t-transparent animate-spin shrink-0"
                    title="Menyinkronkan data..."
                  />
                )}
              </div>

              {/* Switcher Tab: Daftar Transaksi vs Grafik */}
              <div className="inline-flex rounded-xl bg-paper-subtle p-1 border border-paper-border">
                <button
                  type="button"
                  onClick={() => setActiveTab("list")}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold active:scale-95 transition-all duration-150 ${
                    activeTab === "list"
                      ? "bg-white text-ink shadow-sm"
                      : "text-ink-muted hover:text-ink"
                  }`}
                >
                  Daftar ({summary.filteredCount})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("charts")}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1 active:scale-95 transition-all duration-150 ${
                    activeTab === "charts"
                      ? "bg-white text-ink shadow-sm"
                      : "text-ink-muted hover:text-ink"
                  }`}
                >
                  <BarChart3 className="w-3.5 h-3.5" />
                  Grafik
                </button>
              </div>
            </div>

            {/* Pilihan Cepat Rentang Tanggal */}
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ["this_month", "Bulan Ini"],
                  ["last_month", "Bulan Lalu"],
                  ["this_week", "Minggu Ini"],
                  ["today", "Hari Ini"],
                  ["all", "Semua"],
                  ["custom", "Rentang Kustom"],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => handlePresetChange(key)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border active:scale-95 transition-all duration-150 ${
                    datePreset === key
                      ? "bg-stamp text-white border-stamp shadow-sm"
                      : "bg-paper-subtle text-ink-muted border-paper-border hover:text-ink hover:bg-paper"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {datePreset === "custom" && (
              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <div>
                  <label className="block text-[11px] font-semibold text-ink-muted mb-1">
                    Dari Tanggal
                  </label>
                  <input
                    type="date"
                    value={filterFrom}
                    onChange={(e) => setFilterFrom(e.target.value)}
                    className="w-full min-h-[40px] px-2.5 py-1.5 rounded-xl bg-paper-subtle border border-paper-border text-xs font-mono text-ink"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-ink-muted mb-1">
                    Sampai Tanggal
                  </label>
                  <input
                    type="date"
                    value={filterTo}
                    onChange={(e) => setFilterTo(e.target.value)}
                    className="w-full min-h-[40px] px-2.5 py-1.5 rounded-xl bg-paper-subtle border border-paper-border text-xs font-mono text-ink"
                  />
                </div>
              </div>
            )}

            {/* Pencarian Merchant + Filter Kategori & Jenis */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="relative sm:col-span-1">
                <Search className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari merchant / catatan..."
                  className="w-full min-h-[42px] pl-9 pr-3 py-2 rounded-xl bg-paper-subtle border border-paper-border text-xs sm:text-sm text-ink placeholder:text-ink-faint focus:outline-none focus:ring-2 focus:ring-stamp focus:bg-white"
                />
              </div>

              <div>
                <select
                  aria-label="Filter Kategori"
                  value={filterCategory}
                  onChange={(e) => setFilterCategory(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-paper-subtle border border-paper-border text-xs sm:text-sm font-medium text-ink focus:outline-none focus:ring-2 focus:ring-stamp"
                >
                  <option value="Semua">Semua Kategori</option>
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <select
                  aria-label="Filter Jenis Transaksi"
                  value={filterType}
                  onChange={(e) => setFilterType(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-paper-subtle border border-paper-border text-xs sm:text-sm font-medium text-ink focus:outline-none focus:ring-2 focus:ring-stamp"
                >
                  <option value="Semua">Semua Jenis Bukti</option>
                  {TRANSACTION_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {TRANSACTION_TYPE_LABELS[t]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="pt-2 border-t border-paper-border flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
              <span>
                Menampilkan <strong>{summary.filteredCount}</strong> transaksi
              </span>
              <div className="flex flex-wrap items-center gap-3 font-mono font-bold tabular-nums">
                {summary.filteredIncome > 0 && (
                  <span className="text-emerald-700">
                    Masuk: +{formatRupiah(summary.filteredIncome)}
                  </span>
                )}
                <span className="text-ink">
                  Keluar: {formatRupiah(summary.filteredTotal)}
                </span>
              </div>
            </div>
          </div>

          {/* Konten Tab: Grafik atau Daftar Transaksi */}
          <div className={activeTab === "charts" ? "block" : "hidden"}>
            <ChartsPanel transactions={transactions} />
          </div>

          <div className={activeTab === "list" ? "block" : "hidden"}>
            {loadingTx && transactions.length === 0 ? (
              <div className="bg-paper-card border border-paper-border rounded-2xl p-8 text-center text-sm text-ink-muted flex items-center justify-center gap-2.5 animate-pulse-subtle">
                <div className="w-4 h-4 rounded-full border-2 border-stamp border-t-transparent animate-spin" />
                <span>Memuat catatan transaksi...</span>
              </div>
            ) : transactions.length === 0 ? (
              <div className="bg-paper-card border border-paper-border rounded-2xl p-8 text-center space-y-3">
                <p className="text-sm font-semibold text-ink">
                  Belum ada transaksi pada rentang filter ini
                </p>
                <p className="text-xs text-ink-muted max-w-sm mx-auto">
                  Ambil foto struk belanja atau pilih screenshot bukti transfer di
                  atas untuk mulai mencatat pengeluaran atau uang masuk otomatis.
                </p>
              </div>
            ) : (
              <div
                className={`space-y-2.5 transition-opacity duration-150 ${
                  loadingTx ? "opacity-60" : "opacity-100"
                }`}
              >
                {transactions.map((tx) => {
                  const isInc = isIncomeTransaction(tx);
                  return (
                    <article
                      key={tx.id}
                      className="bg-paper-card border border-paper-border rounded-2xl p-4 hover:border-stamp/60 hover:shadow-sm transition-all duration-200"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5 mb-1">
                            <span
                              className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${
                                isInc
                                  ? "bg-emerald-100 text-emerald-800"
                                  : "bg-stamp-light text-stamp"
                              }`}
                            >
                              {tx.kategori}
                            </span>
                            <span className="px-2 py-0.5 rounded-md bg-paper-subtle text-ink-muted text-[11px] font-medium">
                              {TRANSACTION_TYPE_LABELS[tx.jenis] || tx.jenis}
                            </span>
                            {tx.sumber_waktu !== "struk" && (
                              <span className="px-2 py-0.5 rounded-md bg-paper-subtle text-ink-muted text-[11px]">
                                {TIME_SOURCE_LABELS[tx.sumber_waktu] ||
                                  tx.sumber_waktu}
                              </span>
                            )}
                          </div>

                          <h3 className="text-sm sm:text-base font-bold text-ink truncate">
                            {tx.merchant}
                          </h3>

                          <div className="text-xs font-mono text-ink-muted mt-0.5">
                            {formatDateTimeId(tx.tanggal_jam)} WIB
                          </div>

                          {tx.catatan && (
                            <p className="text-xs text-ink-muted mt-1.5 line-clamp-2">
                              {tx.catatan}
                            </p>
                          )}

                          {tx.item && tx.item.length > 0 && (
                            <div className="mt-2 pt-2 border-t border-dashed border-paper-border space-y-1">
                              {tx.item.slice(0, 4).map((it, idx) => (
                                <div
                                  key={idx}
                                  className="flex justify-between text-[11px] text-ink-muted font-mono tabular-nums"
                                >
                                  <span className="truncate pr-2">{it.nama}</span>
                                  <span>{formatRupiah(it.harga)}</span>
                                </div>
                              ))}
                              {tx.item.length > 4 && (
                                <div className="text-[11px] text-ink-muted italic">
                                  +{tx.item.length - 4} item lainnya
                                </div>
                              )}
                            </div>
                          )}
                        </div>

                        <div className="text-right shrink-0 flex flex-col items-end justify-between gap-3">
                          <div
                            className={`text-base sm:text-lg font-mono font-bold tabular-nums ${
                              isInc ? "text-emerald-700" : "text-ink"
                            }`}
                          >
                            {isInc
                              ? `+${formatRupiah(tx.total)}`
                              : formatRupiah(tx.total)}
                          </div>

                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setEditingTx(tx)}
                              aria-label={`Edit transaksi ${tx.merchant}`}
                              className="min-h-[36px] px-2.5 py-1.5 rounded-lg border border-paper-border bg-paper-subtle hover:bg-paper active:scale-95 text-ink text-xs font-semibold inline-flex items-center gap-1 transition-all duration-150"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              <span>Edit</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteTransaction(tx)}
                              aria-label={`Hapus transaksi ${tx.merchant}`}
                              className="min-h-[36px] px-2.5 py-1.5 rounded-lg border border-paper-border bg-paper-subtle hover:bg-stamp-redLight hover:border-stamp-red/30 active:scale-95 text-ink-muted hover:text-stamp-red text-xs font-semibold inline-flex items-center transition-all duration-150"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      </main>

      {/* Modal Unduh Excel */}
      <ExcelExportModal
        open={excelModalOpen}
        onClose={() => setExcelModalOpen(false)}
      />

      {/* Modal Edit Transaksi */}
      {editingTx && (
        <EditTransactionModal
          key={editingTx.id}
          transaction={editingTx}
          onClose={() => setEditingTx(null)}
          onSaved={fetchTransactions}
        />
      )}

      {/* Modal Atur Saldo Awal */}
      {initialBalanceModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-ink/60 backdrop-blur-sm animate-fade-in"
        >
          <div className="w-full max-w-sm rounded-2xl bg-paper-card border border-paper-border shadow-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-ink font-bold text-base">
                <Wallet className="w-5 h-5 text-stamp" />
                <h3>Atur Saldo Awal Kas</h3>
              </div>
              <button
                type="button"
                onClick={() => setInitialBalanceModalOpen(false)}
                className="w-8 h-8 rounded-lg hover:bg-paper-subtle text-ink-muted flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-ink-muted leading-relaxed">
              Masukkan modal atau saldo awal rekening/dompet Anda sebelum pencatatan dimulai. Sisa uang riil akan otomatis dihitung dari:{" "}
              <strong>Saldo Awal + Total Masuk - Total Keluar</strong>.
            </p>

            <form onSubmit={handleSaveInitialBalance} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-ink-muted mb-1.5">
                  Nominal Saldo Awal (Rp)
                </label>
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-bold text-ink-muted">
                    Rp
                  </span>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={initialBalanceInput}
                    onChange={(e) => {
                      const num = e.target.value.replace(/[^0-9]/g, "");
                      setInitialBalanceInput(
                        num ? new Intl.NumberFormat("id-ID").format(Number(num)) : ""
                      );
                    }}
                    placeholder="Contoh: 5.000.000"
                    className="w-full min-h-[46px] pl-11 pr-3.5 py-2 rounded-xl bg-paper-subtle border border-paper-border text-base font-mono font-bold text-ink focus:outline-none focus:ring-2 focus:ring-stamp focus:bg-white"
                  />
                </div>
              </div>

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setInitialBalanceModalOpen(false)}
                  className="flex-1 min-h-[42px] px-3 rounded-xl border border-paper-border bg-paper-subtle text-xs font-semibold text-ink-muted hover:text-ink"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingBalance}
                  className="flex-1 min-h-[42px] px-3 rounded-xl bg-stamp hover:bg-stamp-hover text-white text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-60"
                >
                  <Check className="w-4 h-4" />
                  <span>{savingBalance ? "Menyimpan..." : "Simpan"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
