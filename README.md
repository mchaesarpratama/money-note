# Nota Kas Pribadi — Catatan Keuangan Otomatis dari Foto Struk & Bukti Transfer

Aplikasi web pribadi (**PWA mobile-first**) untuk mencatat pengeluaran secara otomatis dari foto struk belanja maupun screenshot bukti transfer bank/e-wallet/QRIS. Dibangun dengan **Next.js (App Router) + TypeScript + Tailwind CSS**, **Turso (libSQL) + Drizzle ORM**, **Google Gemini Flash API**, autentikasi sesi terenkripsi **jose**, visualisasi **Recharts**, dan ekspor **Excel (.xlsx)** dengan rumus hidup (`SUMIFS`).

---

## Fitur Utama

1. **Ekstraksi AI Otomatis (`lib/extractor.ts`)**
   - Upload satu atau banyak foto sekaligus dari **Kamera HP**, **Galeri**, **Drag & Drop**, atau **Paste (Ctrl+V)**.
   - Gambar dikompresi otomatis di sisi client (browser HP) sebelum diunggah agar cepat dan hemat kuota, sambil tetap membaca metadata waktu **EXIF** dan hash **SHA-256** asli.
   - Validasi skema ketat dengan **Zod** dan **retry otomatis 1 kali** jika field wajib kosong atau format kurang lengkap.
   - Urutan prioritas waktu transaksi: **Waktu di Struk** (`Waktu Struk`) $\rightarrow$ **Metadata EXIF Foto** (`EXIF Foto`) $\rightarrow$ **Waktu Upload** (`Waktu Upload`).
2. **Pencegahan Duplikat & Memori Kategori per Merchant**
   - Gambar asli **tidak disimpan** di server maupun database (hanya hasil ekstraksi dan hash SHA-256).
   - Memberikan peringatan otomatis jika gambar dengan hash SHA-256 yang sama pernah diunggah, atau jika kombinasi `(merchant, total, tanggal_jam)` sudah tercatat.
   - Mengingat pilihan kategori untuk setiap merchant (`merchant_rules`). Saat Anda mengubah kategori untuk suatu toko/merchant, transaksi berikutnya dari merchant tersebut otomatis memakai kategori pilihan Anda.
3. **Rekap, Filter Lengkap & Grafik Analitik**
   - Ringkasan pengeluaran **Hari Ini**, **Minggu Ini**, dan **Bulan Ini** dalam format `id-ID` (`Rp 25.000`, `17 Okt 2026, 14.30` WIB).
   - Filter rentang tanggal (Bulan Ini, Bulan Lalu, Minggu Ini, Hari Ini, Semua, Kustom), filter kategori, filter jenis (`Struk Belanja` / `Bukti Transfer`), pencarian nama merchant/catatan, serta fitur **Edit** dan **Hapus**.
   - Grafik pengeluaran per kategori dan grafik tren harian menggunakan **Recharts**.
4. **Ekspor Excel `.xlsx` dengan Rumus `SUMIFS` (`lib/excel.ts`)**
   - Menghasilkan file `keuangan_YYYY-MM-DD_sampai_YYYY-MM-DD.xlsx` dengan 3 sheet:
     1. **`Transaksi`**: Tanggal (format Date Excel asli `dd mmm yyyy`), Jam, Merchant, Kategori, Jenis, Total (`Rp #,##0`), Catatan, Sumber Waktu.
     2. **`Ringkasan Bulanan`**: Matriks total per bulan dan per kategori menggunakan rumus Excel **`SUMIFS`** yang merujuk langsung ke sheet `Transaksi` (bukan angka statis).
     3. **`Per Kategori`**: Jumlah transaksi (`COUNTIFS`), total pengeluaran (`SUMIFS`), dan persentase per kategori.
   - Header tebal & dibekukan (*freeze panes*), *auto-filter* aktif, dan lebar kolom rapi.

---

## Cara Menjalankan di Komputer Lokal (`localhost`)

### 1. Instal Dependensi

```bash
npm install
```

### 2. Siapkan File Environment (`.env.local`)

Salin `.env.example` menjadi `.env.local`:

```bash
cp .env.example .env.local
```

Isi variabel di `.env.local`:

```env
# API Key Google Gemini (Dapatkan gratis di https://aistudio.google.com/app/apikey)
GEMINI_API_KEY="AIzaSy..."
GEMINI_MODEL="gemini-2.5-flash"

# Untuk pengembangan lokal, gunakan file SQLite lokal:
TURSO_DATABASE_URL="file:./local.db"
TURSO_AUTH_TOKEN=""

# Password login aplikasi (satu pengguna)
APP_PASSWORD="password123"

# Secret minimal 32 karakter untuk menandatangani cookie sesi JWT (jose)
SESSION_SECRET="dev-session-secret-key-minimum-32-chars-nota-kas-2026"
```

### 3. Inisialisasi Database Lokal & Jalankan Server

```bash
npm run db:init
npm run dev
```

Buka **`http://localhost:3000`** di browser, lalu masuk menggunakan password dari `APP_PASSWORD` (default lokal: `password123`).

> **Tips Pengujian Cepat Tanpa Foto:** Klik tombol **"Muat Contoh Struk"** di area upload untuk mencoba alur Kartu Konfirmasi $\rightarrow$ Simpan $\rightarrow$ Grafik $\rightarrow$ Unduh Excel secara instan.

---

## Panduan Deploy ke Turso & Vercel (Langkah demi Langkah)

### Langkah 1: Dapatkan Google Gemini API Key (Gratis)
1. Buka [Google AI Studio](https://aistudio.google.com/app/apikey) dan login dengan akun Google Anda.
2. Klik **"Create API Key"**.
3. Salin API key tersebut untuk diisi ke `GEMINI_API_KEY`.

### Langkah 2: Buat Database Cloud Gratis di Turso (libSQL)
1. Daftar atau masuk di [https://turso.tech](https://turso.tech) (tersedia *free tier* tanpa kartu kredit).
2. Buat database baru (misalnya bernama `nota-kas-db`) dan pilih lokasi server terdekat (misal `sin` - Singapore).
3. Di halaman database Turso:
   - Salin **Database URL** (format: `libsql://nota-kas-db-username.turso.io`) $\rightarrow$ ini adalah `TURSO_DATABASE_URL`.
   - Klik **"Create Token"** (Read & Write) $\rightarrow$ salin token tersebut untuk `TURSO_AUTH_TOKEN`.
4. *(Opsional)* Aplikasi ini sudah dilengkapi inisialisasi tabel otomatis (`CREATE TABLE IF NOT EXISTS`) saat pertama kali diakses. Namun jika Anda ingin mendorong skema lewat CLI dari komputer lokal:
   ```bash
   TURSO_DATABASE_URL="libsql://..." TURSO_AUTH_TOKEN="eyJ..." npm run db:push
   ```

### Langkah 3: Deploy ke Vercel (Free Tier)
1. Push kode repositori ini ke akun GitHub / GitLab / Bitbucket Anda.
2. Buka [https://vercel.com/new](https://vercel.com/new) dan pilih repositori proyek ini.
3. Pada bagian **Environment Variables**, tambahkan 5 variabel berikut:
   | Nama Variabel | Nilai |
   | :--- | :--- |
   | `GEMINI_API_KEY` | API Key dari Google AI Studio |
   | `TURSO_DATABASE_URL` | `libsql://nama-db-anda.turso.io` |
   | `TURSO_AUTH_TOKEN` | Token autentikasi database dari Turso |
   | `APP_PASSWORD` | Password rahasia pilihan Anda untuk login di HP |
   | `SESSION_SECRET` | String acak minimal 32 karakter (contoh hasil `openssl rand -base64 32`) |
4. Klik **Deploy** dan tunggu hingga proses build selesai (~1 menit).

### Langkah 4: Pasang sebagai Aplikasi (PWA) di HP
- **Di Android (Chrome):**
  1. Buka URL Vercel aplikasi Anda dan login.
  2. Ketuk ikon menu titik tiga ($\vdots$) di pojok kanan atas Chrome.
  3. Pilih **"Tambahkan ke layar utama" (Add to Home screen)** atau **"Instal aplikasi"**.
- **Di iPhone / iOS (Safari):**
  1. Buka URL Vercel aplikasi Anda di Safari.
  2. Ketuk tombol **Bagikan (Share)** di bagian bawah layar.
  3. Pilih **"Tambah ke Layar Utama" (Add to Home Screen)** lalu ketuk **Tambah**.
- Aplikasi kini muncul di layar utama HP Anda dan berjalan layar penuh (*standalone*) layaknya aplikasi native.

---

## Struktur Proyek Utama

- `lib/extractor.ts` — Modul ekstraksi gambar ke JSON dengan `ReceiptExtractorProvider` interface, implementasi `GeminiFlashExtractor`, validasi Zod, retry 1x otomatis, serta resolusi waktu (`struk` $\rightarrow$ `exif` $\rightarrow$ `upload`).
- `lib/excel.ts` — Generator file `.xlsx` dengan 3 sheet (`Transaksi`, `Ringkasan Bulanan` dengan rumus `SUMIFS`, `Per Kategori`).
- `lib/db/schema.ts` & `lib/db/index.ts` — Skema Drizzle ORM untuk Turso/libSQL (`transactions` dan `merchant_rules`).
- `lib/auth.ts` & `middleware.ts` — Autentikasi sesi `httpOnly` cookie bertanda tangan JWT (`jose`) dan proteksi middleware menyeluruh.
- `lib/rate-limit.ts` — Rate limiter untuk endpoint login dan ekstraksi gambar.
- `lib/client-image.ts` — Kompresi gambar di browser menggunakan `<canvas>`, pembacaan EXIF di client, dan hashing SHA-256.
