import type { HistoryPoint, StockRow } from "../data/types";
import { comparablePrice } from "./comparablePrice";
import { monthShort } from "./format";

export type PeriodKey = "1m" | "3m" | "6m" | "ytd" | "1y" | "start";

export interface Period {
  key: PeriodKey;
  /** The button on the toolbar. */
  label: string;
  /** The price column's header. */
  header: string;
  /** The month compared against, and the newest month on file ("2026-08"). */
  base: string;
  latest: string;
}

export interface PeriodChange {
  /** Price change in percent, on adjusted prices. */
  price: number | null;
  /** Places gained since the base month (positive = climbed). */
  rank: number | null;
  from: number | null;
  to: number | null;
}

function monthsBack(month: string, n: number): string {
  const index = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 - n;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}

export const shortMonth = (month: string): string => monthShort(`${month}-01`);

/**
 * The periods that can be offered: only those whose base month is on file, and one per base
 * month - two buttons showing the same figures would only confuse. The order is the priority.
 */
export function availablePeriods(months: string[]): Period[] {
  const sorted = [...months].sort();
  const latest = sorted.at(-1);
  const first = sorted[0];
  if (!latest || !first) return [];
  const since = `Since ${shortMonth(first)}`;
  const candidates: Omit<Period, "latest">[] = [
    { key: "1m", label: "1 month", header: "1-Mo %", base: monthsBack(latest, 1) },
    { key: "3m", label: "3 months", header: "3-Mo %", base: monthsBack(latest, 3) },
    { key: "6m", label: "6 months", header: "6-Mo %", base: monthsBack(latest, 6) },
    { key: "ytd", label: "YTD", header: "YTD %", base: `${Number(latest.slice(0, 4)) - 1}-12` },
    { key: "1y", label: "1 year", header: "1-Yr %", base: monthsBack(latest, 12) },
    { key: "start", label: `${since} ${first.slice(0, 4)}`, header: since, base: first },
  ];
  const taken = new Set<string>();
  const out: Period[] = [];
  for (const c of candidates) {
    if (!sorted.includes(c.base) || taken.has(c.base)) continue;
    taken.add(c.base);
    out.push({ ...c, latest });
  }
  return out;
}

/** One company's change over a period longer than a month, from the monthly records. */
export function periodChange(row: StockRow, points: HistoryPoint[], period: Period): PeriodChange {
  const base = points.find((p) => p.month === period.base);
  const latest = points.find((p) => p.month === period.latest);
  const from = base ? comparablePrice(base) : null;
  const to = latest ? comparablePrice(latest) : null;
  return {
    price: from && to != null ? (to / from - 1) * 100 : null,
    rank: base?.rank != null && row.rank != null ? base.rank - row.rank : null,
    from,
    to,
  };
}

/** The methodology versions at the two ends of a period, when they differ. */
export function methodologyChange(
  history: Record<string, HistoryPoint[]>,
  period: Period,
): [string, string] | null {
  let from: string | undefined;
  let to: string | undefined;
  for (const points of Object.values(history)) {
    from ??= points.find((p) => p.month === period.base)?.weights_version;
    to ??= points.find((p) => p.month === period.latest)?.weights_version;
    if (from && to) break;
  }
  return from && to && from !== to ? [from, to] : null;
}
