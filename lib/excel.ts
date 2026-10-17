import ExcelJS from "exceljs";
import {
  CATEGORIES,
  EXPENSE_CATEGORIES,
  TIME_SOURCE_LABELS,
  TRANSACTION_TYPE_LABELS,
  type Category,
  type TimeSource,
  type TransactionType,
} from "./constants";
import { formatTimeId, getJakartaDateKey } from "./format";
import type { TransactionRow } from "./db/schema";

const RUPIAH_NUMFMT = '"Rp "#,##0;("Rp "#,##0);"Rp "0';
const DATE_NUMFMT = "dd mmm yyyy";
const PERCENT_NUMFMT = "0.0%";

const MONTH_NAMES_ID = [
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember",
];

function getExcelColumnLetter(colNumber: number): string {
  let temp = colNumber;
  let letter = "";
  while (temp > 0) {
    const mod = (temp - 1) % 26;
    letter = String.fromCharCode(65 + mod) + letter;
    temp = Math.floor((temp - mod) / 26);
  }
  return letter;
}

/**
 * Mengubah UTC ISO string menjadi Date UTC murni (00:00:00Z) berdasarkan tanggal kalender Asia/Jakarta
 * agar di Excel tersimpan sebagai serial tanggal murni tanpa pergeseran jam.
 */
function toExcelCalendarDate(utcIso: string): Date {
  const dateKey = getJakartaDateKey(utcIso); // YYYY-MM-DD
  const [y, m, d] = dateKey.split("-").map((n) => parseInt(n, 10));
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1));
}

/**
 * Menghasilkan daftar bulan (YYYY-MM) berurutan dari rentang tanggal dan transaksi.
 */
function collectMonthKeys(
  rows: TransactionRow[],
  fromDateKey: string,
  toDateKey: string
): string[] {
  const monthSet = new Set<string>();

  const startYm = fromDateKey.slice(0, 7);
  const endYm = toDateKey.slice(0, 7);

  if (/^\d{4}-\d{2}$/.test(startYm) && /^\d{4}-\d{2}$/.test(endYm)) {
    const [sy, sm] = startYm.split("-").map(Number);
    const [ey, em] = endYm.split("-").map(Number);
    let curY = sy;
    let curM = sm;
    let guard = 0;
    while ((curY < ey || (curY === ey && curM <= em)) && guard < 120) {
      monthSet.add(`${curY}-${String(curM).padStart(2, "0")}`);
      curM += 1;
      if (curM > 12) {
        curM = 1;
        curY += 1;
      }
      guard += 1;
    }
  }

  for (const row of rows) {
    const ym = getJakartaDateKey(row.transactionAt).slice(0, 7);
    if (/^\d{4}-\d{2}$/.test(ym)) {
      monthSet.add(ym);
    }
  }

  if (monthSet.size === 0) {
    const nowYm = getJakartaDateKey(new Date()).slice(0, 7);
    monthSet.add(nowYm);
  }

  return Array.from(monthSet).sort();
}

function styleHeaderRow(row: ExcelJS.Row, colCount: number) {
  row.height = 26;
  for (let c = 1; c <= colCount; c++) {
    const cell = row.getCell(c);
    cell.font = {
      name: "Calibri",
      size: 11,
      bold: true,
      color: { argb: "FFFFFFFF" },
    };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF0D6E52" },
    };
    cell.alignment = {
      vertical: "middle",
      horizontal: c === 1 ? "left" : "center",
      wrapText: false,
    };
    cell.border = {
      top: { style: "thin", color: { argb: "FF09543E" } },
      bottom: { style: "medium", color: { argb: "FF09543E" } },
      left: { style: "thin", color: { argb: "FF09543E" } },
      right: { style: "thin", color: { argb: "FF09543E" } },
    };
  }
}

function styleDataCell(
  cell: ExcelJS.Cell,
  options?: { align?: "left" | "center" | "right"; bold?: boolean; shaded?: boolean }
) {
  cell.font = {
    name: "Calibri",
    size: 11,
    bold: options?.bold ?? false,
    color: { argb: "FF111C18" },
  };
  if (options?.shaded) {
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FFEEF1EC" },
    };
  }
  cell.alignment = {
    vertical: "middle",
    horizontal: options?.align ?? "left",
  };
  cell.border = {
    top: { style: "thin", color: { argb: "FFD8E0D9" } },
    bottom: { style: "thin", color: { argb: "FFD8E0D9" } },
    left: { style: "thin", color: { argb: "FFD8E0D9" } },
    right: { style: "thin", color: { argb: "FFD8E0D9" } },
  };
}

export async function generateFinanceExcelBuffer(params: {
  transactions: TransactionRow[];
  fromDate: string; // YYYY-MM-DD
  toDate: string; // YYYY-MM-DD
}): Promise<Buffer> {
  const { transactions, fromDate, toDate } = params;

  // Urutkan transaksi dari tanggal terlama ke terbaru untuk buku kas Excel
  const sorted = [...transactions].sort((a, b) =>
    a.transactionAt.localeCompare(b.transactionAt)
  );

  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Nota Kas Pribadi";
  workbook.created = new Date();
  workbook.modified = new Date();
  workbook.calcProperties.fullCalcOnLoad = true;

  // ==========================================================================
  // SHEET 1: Transaksi
  // Kolom: Tanggal, Jam, Merchant, Kategori, Jenis, Total, Catatan, Sumber Waktu
  // ==========================================================================
  const wsTransaksi = workbook.addWorksheet("Transaksi", {
    views: [{ state: "frozen", ySplit: 1 }],
  });

  wsTransaksi.columns = [
    { header: "Tanggal", key: "tanggal", width: 15 },
    { header: "Jam", key: "jam", width: 10 },
    { header: "Merchant", key: "merchant", width: 28 },
    { header: "Kategori", key: "kategori", width: 18 },
    { header: "Jenis", key: "jenis", width: 16 },
    { header: "Total", key: "total", width: 18 },
    { header: "Catatan", key: "catatan", width: 34 },
    { header: "Sumber Waktu", key: "sumber_waktu", width: 16 },
  ];

  styleHeaderRow(wsTransaksi.getRow(1), 8);

  if (sorted.length === 0) {
    // Tambahkan 1 baris kosong berformat agar range rumus SUMIFS ($A$2:$A$2) selalu valid
    const emptyRow = wsTransaksi.addRow([
      null,
      "",
      "",
      "",
      "",
      0,
      "Tidak ada transaksi pada periode ini",
      "",
    ]);
    emptyRow.height = 22;
    for (let c = 1; c <= 8; c++) {
      styleDataCell(emptyRow.getCell(c), {
        align: c === 6 ? "right" : c <= 2 ? "center" : "left",
      });
    }
    emptyRow.getCell(1).numFmt = DATE_NUMFMT;
    emptyRow.getCell(6).numFmt = RUPIAH_NUMFMT;
  } else {
    sorted.forEach((tx, idx) => {
      const excelDate = toExcelCalendarDate(tx.transactionAt);
      const jamStr = formatTimeId(tx.transactionAt).replace(".", ":");
      const jenisLabel =
        TRANSACTION_TYPE_LABELS[tx.type as TransactionType] ?? tx.type;
      const sumberLabel =
        TIME_SOURCE_LABELS[tx.timeSource as TimeSource] ?? tx.timeSource;

      // Gabungkan ringkasan item ke catatan jika catatan kosong dan ada item
      let catatanText = tx.notes || "";
      if (!catatanText && tx.itemsJson && tx.itemsJson !== "[]") {
        try {
          const parsedItems = JSON.parse(tx.itemsJson) as Array<{
            nama: string;
            harga: number;
          }>;
          if (Array.isArray(parsedItems) && parsedItems.length > 0) {
            catatanText = parsedItems.map((i) => i.nama).join(", ");
          }
        } catch {
          // Abaikan
        }
      }

      const row = wsTransaksi.addRow([
        excelDate,
        jamStr,
        tx.merchant,
        tx.category,
        jenisLabel,
        tx.total,
        catatanText,
        sumberLabel,
      ]);
      row.height = 22;

      const shaded = idx % 2 === 1;
      styleDataCell(row.getCell(1), { align: "center", shaded });
      row.getCell(1).numFmt = DATE_NUMFMT;

      styleDataCell(row.getCell(2), { align: "center", shaded });
      row.getCell(2).numFmt = "@";

      styleDataCell(row.getCell(3), { align: "left", shaded });
      styleDataCell(row.getCell(4), { align: "center", shaded });
      styleDataCell(row.getCell(5), { align: "center", shaded });

      styleDataCell(row.getCell(6), { align: "right", shaded });
      row.getCell(6).numFmt = RUPIAH_NUMFMT;

      styleDataCell(row.getCell(7), { align: "left", shaded });
      styleDataCell(row.getCell(8), { align: "center", shaded });
    });
  }

  const lastTxRow = Math.max(2, sorted.length + 1);
  wsTransaksi.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: lastTxRow, column: 8 },
  };

  // ==========================================================================
  // SHEET 2: Ringkasan Bulanan
  // Total per bulan dan per kategori dengan rumus SUMIFS merujuk sheet Transaksi
  // ==========================================================================
  const wsBulanan = workbook.addWorksheet("Ringkasan Bulanan", {
    views: [{ state: "frozen", ySplit: 1, xSplit: 1 }],
  });

  const bulananColumns: Partial<ExcelJS.Column>[] = [
    { header: "Bulan", key: "bulan", width: 20 },
    ...EXPENSE_CATEGORIES.map((cat) => ({
      header: cat,
      key: `cat_${cat}`,
      width: 17,
    })),
    { header: "Total Pengeluaran", key: "total_pengeluaran", width: 20 },
    { header: "Pemasukan", key: "pemasukan", width: 18 },
    { header: "Selisih Bersih", key: "selisih_bersih", width: 20 },
  ];
  wsBulanan.columns = bulananColumns;
  const totalBulananCols = bulananColumns.length; // 1 + 9 + 3 = 13 (Kolom M)
  styleHeaderRow(wsBulanan.getRow(1), totalBulananCols);

  const monthKeys = collectMonthKeys(sorted, fromDate, toDate);

  const expenseColCount = EXPENSE_CATEGORIES.length; // 9
  const firstCatCol = getExcelColumnLetter(2); // B
  const lastCatCol = getExcelColumnLetter(1 + expenseColCount); // J
  const totalExpenseColNumber = 2 + expenseColCount; // K (11)
  const totalExpenseColLetter = getExcelColumnLetter(totalExpenseColNumber);
  const incomeColNumber = totalExpenseColNumber + 1; // L (12)
  const incomeColLetter = getExcelColumnLetter(incomeColNumber);
  const netColNumber = incomeColNumber + 1; // M (13)
  const netColLetter = getExcelColumnLetter(netColNumber);

  monthKeys.forEach((ym, idx) => {
    const [year, month] = ym.split("-").map(Number);
    const nextYear = month === 12 ? year + 1 : year;
    const nextMonth = month === 12 ? 1 : month + 1;
    const monthLabel = `${MONTH_NAMES_ID[(month || 1) - 1]} ${year}`;

    const rowNumber = idx + 2;
    const row = wsBulanan.getRow(rowNumber);
    row.height = 22;

    const cellBulan = row.getCell(1);
    cellBulan.value = monthLabel;
    styleDataCell(cellBulan, { align: "left", bold: true });

    let monthExpenseSum = 0;

    EXPENSE_CATEGORIES.forEach((cat, catIdx) => {
      const colNumber = catIdx + 2; // Kolom B (2) s/d J (10)
      const colLetter = getExcelColumnLetter(colNumber);

      // Hitung nilai pre-calculated agar previewer HP langsung menampilkan angka
      const precalc = sorted
        .filter(
          (tx) =>
            tx.category === cat &&
            getJakartaDateKey(tx.transactionAt).slice(0, 7) === ym
        )
        .reduce((acc, tx) => acc + tx.total, 0);

      monthExpenseSum += precalc;

      const formula = `SUMIFS(Transaksi!$F$2:$F$${lastTxRow},Transaksi!$D$2:$D$${lastTxRow},${colLetter}$1,Transaksi!$A$2:$A$${lastTxRow},">="&DATE(${year},${month},1),Transaksi!$A$2:$A$${lastTxRow},"<"&DATE(${nextYear},${nextMonth},1))`;

      const cell = row.getCell(colNumber);
      cell.value = { formula, result: precalc };
      styleDataCell(cell, { align: "right" });
      cell.numFmt = RUPIAH_NUMFMT;
    });

    // Kolom Total Pengeluaran
    const cellMonthExpense = row.getCell(totalExpenseColNumber);
    cellMonthExpense.value = {
      formula: `SUM(${firstCatCol}${rowNumber}:${lastCatCol}${rowNumber})`,
      result: monthExpenseSum,
    };
    styleDataCell(cellMonthExpense, {
      align: "right",
      bold: true,
      shaded: true,
    });
    cellMonthExpense.numFmt = RUPIAH_NUMFMT;

    // Kolom Pemasukan (SUMIFS Kategori = "Pemasukan")
    const monthIncomeSum = sorted
      .filter(
        (tx) =>
          tx.category === "Pemasukan" &&
          getJakartaDateKey(tx.transactionAt).slice(0, 7) === ym
      )
      .reduce((acc, tx) => acc + tx.total, 0);

    const incomeFormula = `SUMIFS(Transaksi!$F$2:$F$${lastTxRow},Transaksi!$D$2:$D$${lastTxRow},${incomeColLetter}$1,Transaksi!$A$2:$A$${lastTxRow},">="&DATE(${year},${month},1),Transaksi!$A$2:$A$${lastTxRow},"<"&DATE(${nextYear},${nextMonth},1))`;
    const cellMonthIncome = row.getCell(incomeColNumber);
    cellMonthIncome.value = {
      formula: incomeFormula,
      result: monthIncomeSum,
    };
    styleDataCell(cellMonthIncome, { align: "right", bold: true });
    cellMonthIncome.numFmt = RUPIAH_NUMFMT;

    // Kolom Selisih Bersih (Pemasukan - Total Pengeluaran)
    const monthNet = monthIncomeSum - monthExpenseSum;
    const cellMonthNet = row.getCell(netColNumber);
    cellMonthNet.value = {
      formula: `${incomeColLetter}${rowNumber}-${totalExpenseColLetter}${rowNumber}`,
      result: monthNet,
    };
    styleDataCell(cellMonthNet, { align: "right", bold: true, shaded: true });
    cellMonthNet.numFmt = RUPIAH_NUMFMT;
  });

  // Baris Total Keseluruhan di bagian bawah Sheet Ringkasan Bulanan
  const lastMonthRow = monthKeys.length + 1;
  const grandTotalRowNum = lastMonthRow + 1;
  const grandRow = wsBulanan.getRow(grandTotalRowNum);
  grandRow.height = 24;

  const cellGrandLabel = grandRow.getCell(1);
  cellGrandLabel.value = "Total Keseluruhan";
  styleDataCell(cellGrandLabel, { align: "left", bold: true, shaded: true });

  let overallExpenseTotal = 0;
  EXPENSE_CATEGORIES.forEach((cat, catIdx) => {
    const colNumber = catIdx + 2;
    const colLetter = getExcelColumnLetter(colNumber);
    const catSum = sorted
      .filter((tx) => tx.category === cat)
      .reduce((acc, tx) => acc + tx.total, 0);
    overallExpenseTotal += catSum;

    const cell = grandRow.getCell(colNumber);
    cell.value = {
      formula: `SUM(${colLetter}2:${colLetter}${lastMonthRow})`,
      result: catSum,
    };
    styleDataCell(cell, { align: "right", bold: true, shaded: true });
    cell.numFmt = RUPIAH_NUMFMT;
  });

  const overallIncomeTotal = sorted
    .filter((tx) => tx.category === "Pemasukan")
    .reduce((acc, tx) => acc + tx.total, 0);

  const cellOverallExpense = grandRow.getCell(totalExpenseColNumber);
  cellOverallExpense.value = {
    formula: `SUM(${totalExpenseColLetter}2:${totalExpenseColLetter}${lastMonthRow})`,
    result: overallExpenseTotal,
  };
  styleDataCell(cellOverallExpense, { align: "right", bold: true, shaded: true });
  cellOverallExpense.numFmt = RUPIAH_NUMFMT;

  const cellOverallIncome = grandRow.getCell(incomeColNumber);
  cellOverallIncome.value = {
    formula: `SUM(${incomeColLetter}2:${incomeColLetter}${lastMonthRow})`,
    result: overallIncomeTotal,
  };
  styleDataCell(cellOverallIncome, { align: "right", bold: true, shaded: true });
  cellOverallIncome.numFmt = RUPIAH_NUMFMT;

  const cellOverallNet = grandRow.getCell(netColNumber);
  cellOverallNet.value = {
    formula: `SUM(${netColLetter}2:${netColLetter}${lastMonthRow})`,
    result: overallIncomeTotal - overallExpenseTotal,
  };
  styleDataCell(cellOverallNet, { align: "right", bold: true, shaded: true });
  cellOverallNet.numFmt = RUPIAH_NUMFMT;

  wsBulanan.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: lastMonthRow, column: totalBulananCols },
  };

  // ==========================================================================
  // SHEET 3: Per Kategori
  // Total dan persentase per kategori dengan rumus merujuk sheet Transaksi
  // ==========================================================================
  const wsKategori = workbook.addWorksheet("Per Kategori", {
    views: [{ state: "frozen", ySplit: 1 }],
  });

  wsKategori.columns = [
    { header: "Kategori", key: "kategori", width: 22 },
    { header: "Jumlah Transaksi", key: "jumlah", width: 18 },
    { header: "Total", key: "total", width: 22 },
    { header: "Persentase", key: "persentase", width: 16 },
  ];

  styleHeaderRow(wsKategori.getRow(1), 4);

  const totalKategoriRowNum = CATEGORIES.length + 2; // Baris 11
  const grandTotalAmount = sorted.reduce((acc, tx) => acc + tx.total, 0);

  CATEGORIES.forEach((cat: Category, idx: number) => {
    const r = idx + 2; // Baris 2 s/d 10
    const row = wsKategori.getRow(r);
    row.height = 22;

    const catTxCount = sorted.filter((tx) => tx.category === cat).length;
    const catTotal = sorted
      .filter((tx) => tx.category === cat)
      .reduce((acc, tx) => acc + tx.total, 0);
    const catPct = grandTotalAmount > 0 ? catTotal / grandTotalAmount : 0;

    const c1 = row.getCell(1);
    c1.value = cat;
    styleDataCell(c1, { align: "left", bold: true });

    const c2 = row.getCell(2);
    c2.value = {
      formula: `COUNTIFS(Transaksi!$D$2:$D$${lastTxRow},A${r})`,
      result: catTxCount,
    };
    styleDataCell(c2, { align: "center" });
    c2.numFmt = "#,##0";

    const c3 = row.getCell(3);
    c3.value = {
      formula: `SUMIFS(Transaksi!$F$2:$F$${lastTxRow},Transaksi!$D$2:$D$${lastTxRow},A${r})`,
      result: catTotal,
    };
    styleDataCell(c3, { align: "right" });
    c3.numFmt = RUPIAH_NUMFMT;

    const c4 = row.getCell(4);
    c4.value = {
      formula: `IF($C$${totalKategoriRowNum}>0,C${r}/$C$${totalKategoriRowNum},0)`,
      result: catPct,
    };
    styleDataCell(c4, { align: "right" });
    c4.numFmt = PERCENT_NUMFMT;
  });

  // Baris Total di Sheet Per Kategori
  const lastCatRowNum = CATEGORIES.length + 1; // Baris 10
  const rowTotalKat = wsKategori.getRow(totalKategoriRowNum);
  rowTotalKat.height = 24;

  const tk1 = rowTotalKat.getCell(1);
  tk1.value = "Total";
  styleDataCell(tk1, { align: "left", bold: true, shaded: true });

  const tk2 = rowTotalKat.getCell(2);
  tk2.value = {
    formula: `SUM(B2:B${lastCatRowNum})`,
    result: sorted.length,
  };
  styleDataCell(tk2, { align: "center", bold: true, shaded: true });
  tk2.numFmt = "#,##0";

  const tk3 = rowTotalKat.getCell(3);
  tk3.value = {
    formula: `SUM(C2:C${lastCatRowNum})`,
    result: grandTotalAmount,
  };
  styleDataCell(tk3, { align: "right", bold: true, shaded: true });
  tk3.numFmt = RUPIAH_NUMFMT;

  const tk4 = rowTotalKat.getCell(4);
  tk4.value = {
    formula: `SUM(D2:D${lastCatRowNum})`,
    result: grandTotalAmount > 0 ? 1 : 0,
  };
  styleDataCell(tk4, { align: "right", bold: true, shaded: true });
  tk4.numFmt = PERCENT_NUMFMT;

  wsKategori.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: lastCatRowNum, column: 4 },
  };

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}
