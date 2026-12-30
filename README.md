# Nota Kas Pribadi

Aplikasi web PWA (*mobile-first*) untuk mencatat pemasukan dan pengeluaran dari foto struk belanja atau *screenshot* bukti transfer bank, e-wallet, dan QRIS.

**Tech stack:** Next.js 15 (App Router), TypeScript, Tailwind CSS, Turso (libSQL), Drizzle ORM, Google Gemini Flash API, Zod, Recharts, ExcelJS, dan jose (JWT).

## Tampilan

![Dasbor Utama](docs/screenshots/dashboard-desktop.png)

| Konfirmasi Ekstraksi Struk | Grafik Pengeluaran |
| :---: | :---: |
| ![Konfirmasi Struk](docs/screenshots/ai-receipt-extract.png) | ![Grafik Analitik](docs/screenshots/analytics-charts.png) |

<details>
<summary>Tampilan Mobile PWA</summary>
<br />
<p align="center">
  <img src="docs/screenshots/dashboard-mobile.png" alt="Tampilan Mobile" width="320" />
</p>
</details>

*(Semua transaksi pada gambar di atas adalah data contoh.)*

## Fitur

- **Ekstraksi Struk & Bukti Transfer:** Upload dari kamera HP, galeri, drag & drop, atau paste (`Ctrl+V`). Gambar dikompresi di browser sebelum dikirim ke Gemini Flash API, lalu divalidasi dengan Zod.
- **Deteksi Duplikat & Memori Kategori:** Foto asli tidak disimpan di server (hanya teks hasil ekstraksi dan hash SHA-256). Sistem menandai struk duplikat dan mengingat kategori per merchant (`merchant_rules`).
- **Saldo & Privasi:** Kartu saldo dengan pengaturan saldo awal, tombol sensor nominal (ikon mata), filter rentang tanggal/kategori/jenis transaksi, serta grafik proporsi pengeluaran (Recharts).
- **Ekspor Excel (`.xlsx`):** Menghasilkan 3 sheet (`Transaksi`, `Ringkasan Bulanan`, `Per Kategori`) lengkap dengan rumus dinamis `SUMIFS` dan `COUNTIFS`.
- **Single-User Sync:** Memakai satu password utama (`APP_PASSWORD`) dan sesi cookie JWT terenkripsi sehingga data otomatis sinkron di HP maupun laptop.

## Menjalankan Lokal

1. Instal dependensi:
   ```bash
   npm install
   ```

2. Salin `.env.example` menjadi `.env.local` lalu sesuaikan isinya:
   ```env
   GEMINI_API_KEY="AIzaSy..."
   GEMINI_MODEL="gemini-2.5-flash"
   TURSO_DATABASE_URL="file:./local.db"
   TURSO_AUTH_TOKEN=""
   APP_PASSWORD="password123"
   SESSION_SECRET="dev-session-secret-key-minimum-32-chars-nota-kas-2026"
   ```

3. Inisialisasi database lokal dan jalankan server:
   ```bash
   npm run db:init
   npm run dev
   ```

Buka `http://localhost:3000` dan login memakai `APP_PASSWORD`. Tersedia tombol **Muat Contoh Struk** untuk mencoba alur aplikasi tanpa perlu mengunggah foto asli.

## Deploy (Turso + Vercel)

1. Buat API key di [Google AI Studio](https://aistudio.google.com/app/apikey).
2. Buat database libSQL di [turso.tech](https://turso.tech), lalu salin `TURSO_DATABASE_URL` dan `TURSO_AUTH_TOKEN`.
3. Deploy repo ini ke [Vercel](https://vercel.com/new) dengan 5 environment variable (`GEMINI_API_KEY`, `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, `APP_PASSWORD`, `SESSION_SECRET`).
4. Untuk memasang sebagai PWA di HP, buka URL aplikasi di Chrome/Safari lalu pilih **Tambahkan ke layar utama**.
