"use client";

import { useMemo } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  CATEGORIES,
  CATEGORY_COLORS,
  isIncomeTransaction,
  type Category,
} from "@/lib/constants";
import { formatDateId, formatRupiah, getJakartaDateKey } from "@/lib/format";
import type { SavedTransactionItem } from "./EditTransactionModal";

interface ChartsPanelProps {
  transactions: SavedTransactionItem[];
}

export function ChartsPanel({ transactions }: ChartsPanelProps) {
  const { categoryData, dailyData, grandTotal, incomeTotal, incomeCount } =
    useMemo(() => {
      const catTotals = new Map<Category, { total: number; count: number }>();
      for (const c of CATEGORIES) {
        catTotals.set(c, { total: 0, count: 0 });
      }

      const dailyMap = new Map<string, number>();
      let sum = 0;
      let incSum = 0;
      let incCount = 0;

      for (const tx of transactions) {
        if (isIncomeTransaction(tx)) {
          incSum += tx.total;
          incCount += 1;
          continue;
        }
        sum += tx.total;
        const curCat = catTotals.get(tx.kategori) ?? { total: 0, count: 0 };
        curCat.total += tx.total;
        curCat.count += 1;
        catTotals.set(tx.kategori, curCat);

        const dateKey = getJakartaDateKey(tx.tanggal_jam);
        dailyMap.set(dateKey, (dailyMap.get(dateKey) ?? 0) + tx.total);
      }

      const catArray = Array.from(catTotals.entries())
        .map(([kategori, val]) => ({
          kategori,
          total: val.total,
          count: val.count,
          persen: sum > 0 ? Math.round((val.total / sum) * 1000) / 10 : 0,
          fill: CATEGORY_COLORS[kategori] || "#0D6E52",
        }))
        .filter((item) => item.total > 0)
        .sort((a, b) => b.total - a.total);

      const dailyArray = Array.from(dailyMap.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .slice(-14) // Tampilkan maks 14 hari aktif terakhir agar rapi di layar HP
        .map(([dateKey, total]) => ({
          dateKey,
          label: formatDateId(`${dateKey}T12:00:00+07:00`).replace(
            /\s\d{4}$/,
            ""
          ),
          total,
        }));

      return {
        categoryData: catArray,
        dailyData: dailyArray,
        grandTotal: sum,
        incomeTotal: incSum,
        incomeCount: incCount,
      };
    }, [transactions]);

  if (transactions.length === 0) {
    return (
      <div className="bg-paper-card border border-paper-border rounded-2xl p-8 text-center">
        <p className="text-sm font-medium text-ink-muted">
          Belum ada data transaksi pada filter ini untuk ditampilkan ke grafik.
        </p>
      </div>
    );
  }

  const netCashflow = incomeTotal - grandTotal;

  return (
    <div className="space-y-4 animate-fade-in">
      {/* Ringkasan Arus Kas (Uang Masuk vs Pengeluaran) */}
      <section className="bg-paper-card border border-paper-border rounded-2xl p-4 sm:p-5 grid grid-cols-3 gap-2.5">
        <div>
          <div className="text-[11px] font-semibold text-ink-muted">
            Uang Masuk ({incomeCount}x)
          </div>
          <div className="mt-1 text-xs sm:text-base font-mono font-bold text-emerald-700 tabular-nums">
            +{formatRupiah(incomeTotal)}
          </div>
        </div>
        <div>
          <div className="text-[11px] font-semibold text-ink-muted">
            Pengeluaran
          </div>
          <div className="mt-1 text-xs sm:text-base font-mono font-bold text-stamp-red tabular-nums">
            -{formatRupiah(grandTotal)}
          </div>
        </div>
        <div>
          <div className="text-[11px] font-semibold text-ink-muted">
            Selisih Bersih
          </div>
          <div
            className={`mt-1 text-xs sm:text-base font-mono font-bold tabular-nums ${
              netCashflow >= 0 ? "text-emerald-700" : "text-ink"
            }`}
          >
            {netCashflow >= 0
              ? `+${formatRupiah(netCashflow)}`
              : `-${formatRupiah(Math.abs(netCashflow))}`}
          </div>
        </div>
      </section>

      {/* Grafik 1: Pengeluaran per Kategori */}
      <section className="bg-paper-card border border-paper-border rounded-2xl p-4 sm:p-5">
        <div className="flex items-baseline justify-between mb-4">
          <div>
            <h3 className="text-base font-bold text-ink">
              Pengeluaran per Kategori
            </h3>
            <p className="text-xs text-ink-muted">
              Proporsi dari total pengeluaran {formatRupiah(grandTotal)}
            </p>
          </div>
        </div>

        <div className="h-60 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={categoryData}
              layout="vertical"
              margin={{ top: 4, right: 16, left: 8, bottom: 4 }}
            >
              <CartesianGrid
                strokeDasharray="3 3"
                horizontal={false}
                stroke="#D8E0D9"
              />
              <XAxis
                type="number"
                tickFormatter={(v) =>
                  v >= 1_000_000
                    ? `${(v / 1_000_000).toFixed(1)}jt`
                    : v >= 1_000
                      ? `${Math.round(v / 1_000)}rb`
                      : String(v)
                }
                tick={{ fontSize: 11, fill: "#4A5953" }}
              />
              <YAxis
                type="category"
                dataKey="kategori"
                width={94}
                tick={{ fontSize: 12, fill: "#111C18", fontWeight: 600 }}
              />
              <Tooltip
                formatter={(value: unknown) => [
                  formatRupiah(Number(value) || 0),
                  "Total",
                ]}
                contentStyle={{
                  backgroundColor: "#FFFFFF",
                  borderColor: "#D8E0D9",
                  borderRadius: "12px",
                  fontSize: "12px",
                }}
              />
              <Bar dataKey="total" radius={[0, 6, 6, 0]} barSize={22}>
                {categoryData.map((entry) => (
                  <Cell key={entry.kategori} fill={entry.fill} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>

        <div className="mt-4 pt-3 border-t border-paper-border space-y-2">
          {categoryData.map((cat) => (
            <div
              key={cat.kategori}
              className="flex items-center justify-between text-xs py-1"
            >
              <div className="flex items-center gap-2">
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: cat.fill }}
                />
                <span className="font-semibold text-ink">{cat.kategori}</span>
                <span className="text-ink-muted">({cat.count}x)</span>
              </div>
              <div className="flex items-center gap-3 font-mono tabular-nums">
                <span className="text-ink-muted">{cat.persen.toFixed(1)}%</span>
                <span className="font-semibold text-ink">
                  {formatRupiah(cat.total)}
                </span>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Grafik 2: Tren Harian */}
      <section className="bg-paper-card border border-paper-border rounded-2xl p-4 sm:p-5">
        <div className="mb-4">
          <h3 className="text-base font-bold text-ink">
            Tren Pengeluaran Harian
          </h3>
          <p className="text-xs text-ink-muted">
            Total pengeluaran per tanggal transaksi (WIB)
          </p>
        </div>

        <div className="h-60 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={dailyData}
              margin={{ top: 8, right: 8, left: 0, bottom: 4 }}
            >
              <CartesianGrid
                strokeDasharray="3 3"
                vertical={false}
                stroke="#D8E0D9"
              />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 11, fill: "#4A5953" }}
              />
              <YAxis
                width={56}
                tickFormatter={(v) =>
                  v >= 1_000_000
                    ? `${(v / 1_000_000).toFixed(1)}jt`
                    : v >= 1_000
                      ? `${Math.round(v / 1_000)}rb`
                      : String(v)
                }
                tick={{ fontSize: 11, fill: "#4A5953" }}
              />
              <Tooltip
                formatter={(value: unknown) => [
                  formatRupiah(Number(value) || 0),
                  "Pengeluaran",
                ]}
                contentStyle={{
                  backgroundColor: "#FFFFFF",
                  borderColor: "#D8E0D9",
                  borderRadius: "12px",
                  fontSize: "12px",
                }}
              />
              <Bar
                dataKey="total"
                fill="#0D6E52"
                radius={[6, 6, 0, 0]}
                maxBarSize={36}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>
    </div>
  );
}
