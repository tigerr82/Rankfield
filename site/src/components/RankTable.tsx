import { useCallback, useMemo, useRef, useState, type RefObject } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import type { HistoryPoint, MetricSpec, FactorSpec } from "../data/types";
import type { RankedRow } from "../lib/scoring";
import { useApp } from "../state/AppState";
import { activeColumns, periodHeader, type Column, type HeaderDates, type PeriodView } from "./columns";
import { RowExpansion } from "./RowExpansion";

const MIN_W = 32;
const ROW_H = 34;
/** Below this, rendering every row outright is cheaper than virtualising it. */
const VIRTUALIZE_ABOVE = 60;

interface Props {
  rows: RankedRow[];
  metrics: MetricSpec[];
  factors: FactorSpec[];
  history: Record<string, HistoryPoint[]>;
  scrollRef: RefObject<HTMLElement | null>;
  /** Namespaces the expansion state so the portfolio and main tables can both
   *  be open without fighting each other. */
  tag: string;
  className?: string;
  emptyState?: React.ReactNode;
  /** Tag tickers with their segment (the portfolio, when it spans segments). */
  showSegment?: boolean;
  /** A fixed set of columns for a secondary table: it ignores the user's column
   *  choices and widths, and its headers neither sort nor resize, so it can sit
   *  beside the main table without touching its state. */
  columns?: Column[];
  /** Average one-month change by sector, for the Sector avg column. */
  sectorAvg?: Map<string, number>;
  /** A comparison longer than one month, for the change columns. */
  period?: PeriodView;
}

export function RankTable({ rows, metrics, factors, history, scrollRef, tag, className, emptyState, showSegment, columns: fixedColumns, sectorAvg, period }: Props) {
  const { mode, hiddenColumns, widths, setWidths, sortKey, sortDir, setSort, holdings, toggleHolding } = useApp();
  const [open, setOpen] = useState<string | null>(null);
  const columns = useMemo(
    () => fixedColumns ?? activeColumns(mode, hiddenColumns),
    [fixedColumns, mode, hiddenColumns],
  );
  const fixed = fixedColumns !== undefined;
  // The price dates actually behind these rows. Taken as the most common value
  // rather than the first row's, so one stock that did not trade on the scoring
  // date cannot relabel the whole column.
  const headerDates = useMemo<HeaderDates>(
    () => ({
      price: mostCommon(rows.map((r) => r.price_at_scoring_asof)),
      prior: mostCommon(rows.map((r) => r.prior_price_date)),
    }),
    [rows],
  );
  const heldSet = useMemo(() => new Set(holdings), [holdings]);

  const ctx = useMemo(
    () => ({
      isHeld: (t: string) => heldSet.has(t),
      toggleHolding,
      history,
      totalRows: rows.length,
      showSegment,
      sectorAvg,
      period,
    }),
    [heldSet, toggleHolding, history, rows.length, showSegment, sectorAvg, period],
  );

  // Flatten rows and any open expansion into one item list so the virtualizer
  // measures the expansion like any other item.
  const items = useMemo(() => {
    const out: { kind: "row" | "exp"; row: RankedRow }[] = [];
    for (const row of rows) {
      out.push({ kind: "row", row });
      if (open === `${tag}:${row.ticker}`) out.push({ kind: "exp", row });
    }
    return out;
  }, [rows, open, tag]);

  const virtualize = items.length > VIRTUALIZE_ABOVE;
  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (i) => (items[i]?.kind === "exp" ? 300 : ROW_H),
    overscan: 12,
    enabled: virtualize,
  });

  const virtualItems = virtualize ? virtualizer.getVirtualItems() : [];
  const paddingTop = virtualize && virtualItems.length ? virtualItems[0].start : 0;
  const paddingBottom =
    virtualize && virtualItems.length
      ? virtualizer.getTotalSize() - virtualItems[virtualItems.length - 1].end
      : 0;
  const visible = virtualize ? virtualItems.map((v) => ({ index: v.index, ...items[v.index] })) : items.map((it, index) => ({ index, ...it }));

  const toggleRow = useCallback((ticker: string) => {
    setOpen((prev) => (prev === `${tag}:${ticker}` ? null : `${tag}:${ticker}`));
  }, [tag]);

  return (
    <div className={`twrap ${className ?? ""}`}>
      <table>
        <colgroup>
          {columns.map((c) => (
            <col key={c.key} style={{ width: `${(!fixed && widths[c.key]) || c.width}px` }} />
          ))}
        </colgroup>
        <thead>
          <tr>
            {columns.map((c, i) => {
              const over = period ? periodHeader(c.key, period) : null;
              return (
              <HeaderCell
                key={c.key}
                column={over ? { ...c, header: over.header, title: over.title } : c}
                isLast={fixed || i === columns.length - 1}
                sub={over ? over.sub : c.subheader?.(headerDates) ?? null}
                sorted={!fixed && sortKey === c.key ? sortDir : 0}
                onSort={() => !fixed && !c.nosort && setSort(c.key)}
                columns={columns}
                widths={widths}
                setWidths={setWidths}
              />
              );
            })}
          </tr>
        </thead>
        <tbody>
          {paddingTop > 0 && (
            <tr className="spacer" aria-hidden="true">
              <td colSpan={columns.length} style={{ height: paddingTop }} />
            </tr>
          )}
          {visible.map((item) =>
            item.kind === "row" ? (
              <tr
                key={`r-${item.row.ticker}`}
                data-index={item.index}
                ref={virtualize ? virtualizer.measureElement : undefined}
                className={open === `${tag}:${item.row.ticker}` ? "open" : ""}
                onClick={() => toggleRow(item.row.ticker)}
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    toggleRow(item.row.ticker);
                  }
                }}
                aria-expanded={open === `${tag}:${item.row.ticker}`}
              >
                {columns.map((c) => (
                  <td key={c.key} data-col={c.key} className={`al-${c.align}${c.cls ? ` ${c.cls}` : ""}`}>
                    {c.render(item.row, ctx)}
                  </td>
                ))}
              </tr>
            ) : (
              <tr
                key={`e-${item.row.ticker}`}
                data-index={item.index}
                ref={virtualize ? virtualizer.measureElement : undefined}
                className="exp"
              >
                <td colSpan={columns.length}>
                  <RowExpansion row={item.row} metrics={metrics} factors={factors} history={history[item.row.ticker] ?? []} />
                </td>
              </tr>
            ),
          )}
          {paddingBottom > 0 && (
            <tr className="spacer" aria-hidden="true">
              <td colSpan={columns.length} style={{ height: paddingBottom }} />
            </tr>
          )}
          {!rows.length && (
            <tr className="spacer">
              <td colSpan={columns.length}>{emptyState ?? <DefaultEmpty />}</td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

function DefaultEmpty() {
  return (
    <div className="emptyq">
      <strong>No stocks match the current filters.</strong>
      Widen a range in the filter rail, or clear all filters to see the full table.
    </div>
  );
}

function mostCommon(values: (string | null | undefined)[]): string | null {
  const counts = new Map<string, number>();
  for (const v of values) if (v) counts.set(v, (counts.get(v) ?? 0) + 1);
  let best: string | null = null;
  let bestCount = 0;
  for (const [v, n] of counts) if (n > bestCount) [best, bestCount] = [v, n];
  return best;
}

interface HeaderProps {
  column: Column;
  sub: string | null;
  isLast: boolean;
  sorted: number;
  onSort: () => void;
  columns: Column[];
  widths: Record<string, number>;
  setWidths: (widths: Record<string, number>) => void;
}

function HeaderCell({ column, sub, isLast, sorted, onSort, columns, widths, setWidths }: HeaderProps) {
  const dragging = useRef<{ startX: number; startW: number; nextKey: string | null; nextW: number } | null>(null);

  const onPointerDown = (e: React.PointerEvent<HTMLSpanElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    const idx = columns.findIndex((c) => c.key === column.key);
    const next = idx >= 0 && idx < columns.length - 1 ? columns[idx + 1] : null;
    dragging.current = {
      startX: e.clientX,
      startW: widths[column.key] ?? column.width,
      nextKey: next?.key ?? null,
      nextW: next ? widths[next.key] ?? next.width : 0,
    };
    handle.classList.add("act");
    document.body.classList.add("resizing");
  };

  const onPointerMove = (e: React.PointerEvent<HTMLSpanElement>) => {
    const drag = dragging.current;
    if (!drag) return;
    // Clamp so neither this column nor its neighbour drops below the minimum,
    // and keep the pair's total constant so the table does not reflow.
    let dx = Math.round(e.clientX - drag.startX);
    dx = Math.max(dx, MIN_W - drag.startW);
    if (drag.nextKey) dx = Math.min(dx, drag.nextW - MIN_W);
    const next = { ...widths, [column.key]: drag.startW + dx };
    if (drag.nextKey) next[drag.nextKey] = drag.nextW - dx;
    setWidths(next);
  };

  const endDrag = (e: React.PointerEvent<HTMLSpanElement>) => {
    dragging.current = null;
    e.currentTarget.classList.remove("act");
    document.body.classList.remove("resizing");
  };

  return (
    <th
      className={`${column.sticky ? "stick " : ""}al-${column.align}${sorted ? " srt" : ""}`}
      style={{ cursor: column.nosort ? "default" : "pointer" }}
      onClick={onSort}
      title={column.title}
      data-col={column.key}
      scope="col"
      aria-sort={sorted ? (sorted < 0 ? "descending" : "ascending") : "none"}
    >
      {column.header}
      {sorted !== 0 && <span className="ar">{sorted < 0 ? "▼" : "▲"}</span>}
      {sub && <span className="thsub">{sub}</span>}
      {!isLast && (
        <span
          className="rz"
          role="separator"
          aria-label={`Resize ${column.title}`}
          title="Drag to resize · double-click to reset all widths"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => {
            e.stopPropagation();
            setWidths({});
          }}
        />
      )}
    </th>
  );
}
