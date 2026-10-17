import { NextResponse, type NextRequest } from "next/server";
import { desc } from "drizzle-orm";
import { isRequestAuthenticated } from "@/lib/auth";
import { ensureDbReady } from "@/lib/db";
import { transactions } from "@/lib/db/schema";
import { generateFinanceExcelBuffer } from "@/lib/excel";
import { getJakartaDateKey } from "@/lib/format";

export async function GET(req: NextRequest) {
  if (!(await isRequestAuthenticated(req))) {
    return NextResponse.json({ error: "Akses ditolak." }, { status: 401 });
  }

  const { searchParams } = req.nextUrl;
  const todayKey = getJakartaDateKey(new Date());
  const defaultFromKey = `${todayKey.slice(0, 7)}-01`;

  const fromParam = searchParams.get("from")?.trim() || defaultFromKey;
  const toParam = searchParams.get("to")?.trim() || todayKey;

  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(fromParam) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(toParam)
  ) {
    return NextResponse.json(
      { error: "Format rentang tanggal harus YYYY-MM-DD." },
      { status: 400 }
    );
  }

  const [startDate, endDate] =
    fromParam <= toParam ? [fromParam, toParam] : [toParam, fromParam];

  const db = await ensureDbReady();
  const allRows = await db
    .select()
    .from(transactions)
    .orderBy(desc(transactions.transactionAt));

  const filteredRows = allRows.filter((row) => {
    const dateKey = getJakartaDateKey(row.transactionAt);
    return dateKey >= startDate && dateKey <= endDate;
  });

  const buffer = await generateFinanceExcelBuffer({
    transactions: filteredRows,
    fromDate: startDate,
    toDate: endDate,
  });

  const fileName = `keuangan_${startDate}_sampai_${endDate}.xlsx`;

  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${fileName}"`,
      "Cache-Control": "no-store",
    },
  });
}
