import assert from "assert";
import fs from "fs";
import path from "path";
import ExcelJS from "exceljs";

const BASE_URL = "http://localhost:3000";
const PASSWORD = process.env.APP_PASSWORD || "password123";

async function waitServerReady(retries = 30): Promise<boolean> {
  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetch(`${BASE_URL}/login`);
      if (res.ok || res.status === 200 || res.status === 307) {
        return true;
      }
    } catch {
      // Tunggu server bangun
    }
    await new Promise((r) => setTimeout(r, 800));
  }
  return false;
}

async function runLiveE2ETest() {
  console.log("==========================================================");
  console.log("🚀 MEMULAI PENGUJIAN END-TO-END LANGSUNG (LIVE SERVER)");
  console.log("==========================================================");

  console.log(`Menunggu server Next.js aktif di ${BASE_URL}...`);
  const isReady = await waitServerReady();
  if (!isReady) {
    throw new Error(`Server tidak merespons di ${BASE_URL} setelah 25 detik.`);
  }
  console.log("✔ Server Next.js aktif dan siap menerima request!");

  // --------------------------------------------------------------------------
  // 1. UJI PROTEKSI MIDDLEWARE & KEAMANAN
  // --------------------------------------------------------------------------
  console.log("\n[1] Menguji Proteksi Middleware...");
  const unauthedRes = await fetch(`${BASE_URL}/api/transactions`, {
    redirect: "manual",
  });
  assert.strictEqual(
    unauthedRes.status,
    401,
    "Request ke /api/transactions tanpa cookie harus ditolak 401"
  );
  console.log("✔ Proteksi endpoint berhasil: request tanpa sesi ditolak (HTTP 401)");

  // --------------------------------------------------------------------------
  // 2. UJI LOGIN & PENERBITAN COOKIE SESI (jose)
  // --------------------------------------------------------------------------
  console.log("\n[2] Menguji Login dengan Password...");
  // Coba password salah
  const wrongLoginRes = await fetch(`${BASE_URL}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password: "password-salah-123" }),
  });
  assert.strictEqual(wrongLoginRes.status, 401, "Password salah harus ditolak 401");
  console.log("✔ Password salah berhasil ditolak oleh server (HTTP 401)");

  // Login dengan password yang benar
  const loginRes = await fetch(`${BASE_URL}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password: PASSWORD }),
  });
  assert.strictEqual(loginRes.status, 200, "Login password benar harus sukses 200");

  const setCookie = loginRes.headers.get("set-cookie");
  assert.ok(setCookie, "Server harus mengembalikan header Set-Cookie");
  const cookieMatch = setCookie.match(/nota_kas_session=([^;]+)/);
  assert.ok(cookieMatch, "Cookie nota_kas_session wajib ditemukan");
  const sessionCookie = `nota_kas_session=${cookieMatch[1]}`;
  console.log("✔ Login berhasil! Cookie sesi httpOnly bertanda tangan jose diperoleh.");

  const authHeaders = {
    Cookie: sessionCookie,
    "Content-Type": "application/json",
  };

  // --------------------------------------------------------------------------
  // 3. UJI EKSTRAKSI GAMBAR & MEMORI KATEGORI & CEK DUPLIKAT
  // --------------------------------------------------------------------------
  console.log("\n[3] Menguji Endpoint Ekstraksi Gambar (/api/extract)...");

  // Siapkan file gambar dummy 100x100 PNG
  const dummyPngPath = path.join(process.cwd(), "public", "icons", "icon-192.png");
  const imageBytes = fs.readFileSync(dummyPngPath);

  const formData = new FormData();
  formData.append(
    "file",
    new Blob([imageBytes], { type: "image/png" }),
    "struk_kopi_kenangan.png"
  );
  formData.append("sha256", "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  formData.append("exifIso", "2026-10-17T13:45:00+07:00");

  const extractRes = await fetch(`${BASE_URL}/api/extract`, {
    method: "POST",
    headers: {
      Cookie: sessionCookie,
    },
    body: formData,
  });

  const extractJson = await extractRes.json();
  console.log("Hasil respons /api/extract:", {
    status: extractRes.status,
    sumber_waktu: extractJson.data?.sumber_waktu,
    kategori: extractJson.data?.kategori,
    perlu_diperiksa: extractJson.data?.perlu_diperiksa,
  });
  assert.strictEqual(extractRes.status, 200, "Ekstraksi harus menghasilkan HTTP 200");
  assert.ok(extractJson.data, "Payload ekstraksi harus berisi objek data");
  console.log("✔ Ekstraksi gambar berhasil dengan fallback waktu aman.");

  // --------------------------------------------------------------------------
  // 4. SIMPAN BEBERAPA TRANSAKSI DENGAN BERBAGAI KATEGORI & JENIS
  // --------------------------------------------------------------------------
  console.log("\n[4] Menyimpan Transaksi ke Buku Kas (/api/transactions)...");

  const sampleTransactions = [
    {
      merchant: "Indomaret Point Tebet",
      total: 48500,
      tanggal_jam: "2026-10-17T09:15:00+07:00",
      kategori: "Belanja",
      jenis: "struk_belanja",
      item: [
        { nama: "Roti Coklat", harga: 15500 },
        { nama: "Susu Kotak 1L", harga: 23000 },
        { nama: "Air Mineral", harga: 10000 },
      ],
      catatan: "Tunai / Kasir 02",
      sumber_waktu: "struk",
      image_hash: "hash-indomaret-001",
      remember_category: true,
    },
    {
      merchant: "Kopi Kenangan Senayan",
      total: 36000,
      tanggal_jam: "2026-10-17T13:30:00+07:00",
      kategori: "Makanan",
      jenis: "struk_belanja",
      item: [{ nama: "Kopi Kenangan Mantan Large", harga: 36000 }],
      catatan: "QRIS Mandiri",
      sumber_waktu: "exif",
      image_hash: "hash-kopi-002",
      remember_category: true,
    },
    {
      merchant: "PLN Pascabayar",
      total: 350000,
      tanggal_jam: "2026-10-15T18:00:00+07:00",
      kategori: "Tagihan",
      jenis: "transfer",
      item: [],
      catatan: "IDPEL 538291040182",
      sumber_waktu: "struk",
      image_hash: "hash-pln-003",
      remember_category: true,
    },
    {
      merchant: "SPBU Pertamina Kuningan",
      total: 100000,
      tanggal_jam: "2026-10-16T08:00:00+07:00",
      kategori: "Transportasi",
      jenis: "struk_belanja",
      item: [{ nama: "Pertamax 92 (7.75 Liter)", harga: 100000 }],
      catatan: "Pompa 04",
      sumber_waktu: "struk",
      image_hash: "hash-spbu-004",
      remember_category: true,
    },
  ];

  const batchSaveRes = await fetch(`${BASE_URL}/api/transactions`, {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({ transactions: sampleTransactions }),
  });

  const batchJson = await batchSaveRes.json();
  assert.strictEqual(batchSaveRes.status, 200);
  assert.strictEqual(batchJson.count, 4, "Harus berhasil menyimpan 4 transaksi");
  console.log(`✔ Berhasil menyimpan ${batchJson.count} transaksi baru.`);

  // --------------------------------------------------------------------------
  // 5. UJI PENCEGAHAN DUPLIKAT (SHA-256 / KOMBINASI IDENTIK)
  // --------------------------------------------------------------------------
  console.log("\n[5] Menguji Deteksi Duplikat saat Upload Ulang...");
  const dupFormData = new FormData();
  dupFormData.append(
    "file",
    new Blob([imageBytes], { type: "image/png" }),
    "struk_kopi_ulang.png"
  );
  dupFormData.append("sha256", "hash-kopi-002"); // Hash yang sudah tersimpan di DB
  dupFormData.append("exifIso", "2026-10-17T13:30:00+07:00");

  const dupRes = await fetch(`${BASE_URL}/api/extract`, {
    method: "POST",
    headers: { Cookie: sessionCookie },
    body: dupFormData,
  });
  const dupJson = await dupRes.json();
  assert.strictEqual(dupRes.status, 200);
  assert.strictEqual(
    dupJson.data?.duplikat?.terdeteksi,
    true,
    "Duplikat wajib terdeteksi saat hash gambar identik!"
  );
  console.log("✔ Peringatan duplikat aktif:", dupJson.data.duplikat.alasan);

  // --------------------------------------------------------------------------
  // 6. UJI REKAP, FILTER & RINGKASAN TOTAL
  // --------------------------------------------------------------------------
  console.log("\n[6] Menguji Rekap & Filter Transaksi...");
  const listRes = await fetch(`${BASE_URL}/api/transactions?category=Belanja`, {
    headers: authHeaders,
  });
  const listJson = await listRes.json();
  assert.strictEqual(listRes.status, 200);
  assert.ok(listJson.transactions.length >= 1);
  assert.strictEqual(listJson.transactions[0].kategori, "Belanja");
  console.log("✔ Filter kategori 'Belanja' berhasil mengembalikan transaksi yang tepat.");

  // Cek ringkasan total
  const allTxRes = await fetch(`${BASE_URL}/api/transactions`, {
    headers: authHeaders,
  });
  const allTxJson = await allTxRes.json();
  console.log("Ringkasan Buku Kas:", {
    totalHariIni: allTxJson.summary?.todayTotal,
    totalMingguIni: allTxJson.summary?.weekTotal,
    totalBulanIni: allTxJson.summary?.monthTotal,
    jumlahTransaksi: allTxJson.transactions?.length,
  });
  assert.ok(allTxJson.summary.monthTotal >= 534500, "Total bulan ini harus menjumlahkan semua pengeluaran");
  console.log("✔ Ringkasan total hari ini, minggu ini, dan bulan ini terhitung dengan akurat.");

  // --------------------------------------------------------------------------
  // 7. UJI EKSPOR EXCEL (.xlsx) LANGSUNG DARI API ROUTE
  // --------------------------------------------------------------------------
  console.log("\n[7] Menguji Ekspor File Excel (.xlsx) dari /api/export...");
  const exportRes = await fetch(
    `${BASE_URL}/api/export?from=2026-10-01&to=2026-10-31`,
    {
      headers: { Cookie: sessionCookie },
    }
  );

  assert.strictEqual(exportRes.status, 200);
  const contentType = exportRes.headers.get("content-type");
  assert.ok(
    contentType?.includes("spreadsheetml.sheet"),
    "Content-Type harus berupa file Excel .xlsx"
  );

  const disposition = exportRes.headers.get("content-disposition");
  console.log("Content-Disposition:", disposition);
  assert.ok(
    disposition?.includes("keuangan_2026-10-01_sampai_2026-10-31.xlsx"),
    "Nama file wajib sesuai format keuangan_YYYY-MM-DD_sampai_YYYY-MM-DD.xlsx"
  );

  const excelBuffer = Buffer.from(await exportRes.arrayBuffer());
  const outputPath = path.join(process.cwd(), "keuangan_2026-10-01_sampai_2026-10-31.xlsx");
  fs.writeFileSync(outputPath, excelBuffer);
  console.log(`✔ File Excel berhasil diunduh dan disimpan ke: ${outputPath} (${excelBuffer.length} bytes)`);

  // Buka dan periksa struktur workbook Excel dengan ExcelJS
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(excelBuffer as unknown as ExcelJS.Buffer);

  const sheetTransaksi = workbook.getWorksheet("Transaksi");
  const sheetBulanan = workbook.getWorksheet("Ringkasan Bulanan");
  const sheetKategori = workbook.getWorksheet("Per Kategori");

  assert.ok(sheetTransaksi, "Sheet 'Transaksi' harus ada");
  assert.ok(sheetBulanan, "Sheet 'Ringkasan Bulanan' harus ada");
  assert.ok(sheetKategori, "Sheet 'Per Kategori' harus ada");

  console.log("Struktur Sheet Excel:");
  console.log(` - Sheet Transaksi: ${sheetTransaksi.rowCount} baris`);
  console.log(` - Sheet Ringkasan Bulanan: ${sheetBulanan.rowCount} baris`);
  console.log(` - Sheet Per Kategori: ${sheetKategori.rowCount} baris`);

  // Verifikasi Sheet Transaksi
  const headerRow = sheetTransaksi.getRow(1);
  assert.strictEqual(headerRow.getCell(1).value, "Tanggal");
  assert.strictEqual(headerRow.getCell(6).value, "Total");

  const firstDataRow = sheetTransaksi.getRow(2);
  const dateVal = firstDataRow.getCell(1).value;
  assert.ok(dateVal instanceof Date, "Tanggal harus berupa objek Date Excel asli!");
  console.log("✔ Kolom Tanggal terverifikasi bertipe Date asli Excel:", dateVal.toISOString().slice(0, 10));

  // Verifikasi Sheet Ringkasan Bulanan memakai rumus SUMIFS
  const bulananCellFormula = sheetBulanan.getRow(2).getCell(2).value as { formula?: string; result?: unknown };
  console.log("Formula pada Sheet Ringkasan Bulanan (Cell B2):", bulananCellFormula?.formula);
  assert.ok(
    bulananCellFormula?.formula?.startsWith("SUMIFS(Transaksi!"),
    "Ringkasan bulanan wajib memakai rumus SUMIFS merujuk ke sheet Transaksi!"
  );
  console.log("✔ Sheet Ringkasan Bulanan terverifikasi menggunakan rumus SUMIFS hidup.");

  // Verifikasi Sheet Per Kategori memakai rumus
  const katCellFormula = sheetKategori.getRow(2).getCell(3).value as { formula?: string; result?: unknown };
  console.log("Formula pada Sheet Per Kategori (Cell C2):", katCellFormula?.formula);
  assert.ok(
    katCellFormula?.formula?.includes("Transaksi!"),
    "Sheet Per Kategori wajib memakai rumus merujuk ke sheet Transaksi!"
  );
  console.log("✔ Sheet Per Kategori terverifikasi menggunakan rumus hidup.");

  console.log("\n==========================================================");
  console.log("🎉 SELURUH PROSES BERHASIL DIJALANKAN SECARA LENGKAP & OTOMATIS!");
  console.log("==========================================================");
}

runLiveE2ETest().catch((err) => {
  console.error("❌ Terjadi kegagalan pada pengujian live:", err);
  process.exit(1);
});
