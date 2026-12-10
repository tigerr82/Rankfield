import { describe, expect, it } from "vitest";
import type { HistoryPoint, StockRow } from "../data/types";
import { availablePeriods, methodologyChange, periodChange } from "./periods";

const keys = (months: string[]) => availablePeriods(months).map((p) => p.key);

const range = (first: string, last: string): string[] => {
  const out: string[] = [];
  let [y, m] = first.split("-").map(Number);
  while (`${y}-${String(m).padStart(2, "0")}` <= last) {
    out.push(`${y}-${String(m).padStart(2, "0")}`);
    if (++m > 12) { m = 1; y += 1; }
  }
  return out;
};

const point = (month: string, rank: number, price_adj: number | null, weights_version = "2.4"): HistoryPoint =>
  ({ month, composite: 70, rank, price: 999, price_adj, factors: null, sector: null,
     weights_version, backtested: false }) as HistoryPoint;

describe("periods offered", () => {
  it("shows one button per base month: since August hides while it equals three months", () => {
    expect(keys(range("2026-08", "2026-11"))).toEqual(["1m", "3m"]);
    expect(keys(range("2026-08", "2026-12"))).toEqual(["1m", "3m", "start"]);
  });

  it("adds periods as the history reaches them", () => {
    // In the first run of a year, year-to-date is the same as one month.
    expect(keys(range("2026-08", "2027-01"))).toEqual(["1m", "3m", "start"]);
    expect(keys(range("2026-08", "2027-02"))).toEqual(["1m", "3m", "6m", "ytd"]);
    // In March year-to-date equals three months, so only one of the two shows.
    expect(keys(range("2026-08", "2027-03"))).toEqual(["1m", "3m", "6m", "start"]);
    expect(keys(range("2026-08", "2027-04"))).toEqual(["1m", "3m", "6m", "ytd", "start"]);
  });
});

describe("change over a period", () => {
  const period = availablePeriods(range("2026-08", "2026-11"))[1];
  const row = { rank: 10 } as StockRow;

  it("uses adjusted prices and counts places climbed as positive", () => {
    const change = periodChange(row, [point("2026-08", 25, 50), point("2026-11", 10, 60)], period);
    expect(change.price).toBeCloseTo(20);
    expect(change.rank).toBe(15);
  });

  it("is empty when the company was not ranked then, or the price cannot be linked", () => {
    expect(periodChange(row, [point("2026-11", 10, 60)], period)).toMatchObject({ price: null, rank: null });
    const broken = periodChange(row, [point("2026-08", 12, null), point("2026-11", 10, 60)], period);
    expect(broken).toMatchObject({ price: null, rank: 2 });
  });

  it("reports a methodology change inside the window", () => {
    const history = { A: [point("2026-08", 1, 1, "2.4"), point("2026-11", 1, 1, "2.5")] };
    expect(methodologyChange(history, period)).toEqual(["2.4", "2.5"]);
  });
});
