import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Period, PeriodKey } from "../lib/periods";
import { useApp } from "../state/AppState";

/** The columns the period governs; they sit side by side in the table. */
const COVERED = ["price_change_pct", "sector_avg", "rank_change"];

/**
 * Sits in the main table's heading bar, directly above the columns it sets. One list rather
 * than a button per period, so it stays the same size as the history grows.
 */
export function PeriodSelector({ periods }: { periods: Period[] }) {
  const { period, setPeriod } = useApp();
  const ref = useRef<HTMLSpanElement | null>(null);
  const [span, setSpan] = useState<{ left: number; width: number } | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const escape = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  // Runs after every render: mode, hidden columns and dragged widths all move the columns.
  useLayoutEffect(() => {
    const el = ref.current;
    const bar = el?.parentElement;
    const table = bar?.nextElementSibling?.querySelector("table");
    if (!el || !bar || !table) return;
    const place = () => {
      const cells = COVERED.map((key) => table.querySelector(`th[data-col="${key}"]`)).filter(
        (c): c is Element => c !== null,
      );
      const title = bar.firstElementChild!.getBoundingClientRect();
      const origin = bar.getBoundingClientRect().left;
      let next: { left: number; width: number } | null = null;
      // On a phone the columns scroll sideways under the bar, so the list simply follows the title.
      if (cells.length && window.innerWidth >= 768) {
        const left = cells[0].getBoundingClientRect().left;
        const right = cells[cells.length - 1].getBoundingClientRect().right;
        if (left > title.right + 12) next = { left: Math.round(left - origin), width: Math.round(right - left) };
      }
      setSpan((prev) => (prev?.left === next?.left && prev?.width === next?.width ? prev : next));
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(table);
    return () => observer.disconnect();
  });

  if (periods.length < 2) return null;
  const current = periods.find((p) => p.key === period) ?? periods[0];
  return (
    <span ref={ref} className={`periodpick${span ? " above" : ""}`} style={span ?? undefined}>
      <span>Period</span>
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Period: ${current.label}`}
        onClick={() => setOpen((v) => !v)}
        title="Sets the period of the price change, sector average and rank change columns below"
      >
        {current.label}
        <span className="chev" aria-hidden="true" />
      </button>
      {open && (
        <span className="periodmenu" role="menu">
          {periods.map((p) => (
            <button
              key={p.key}
              type="button"
              role="menuitemradio"
              aria-checked={p.key === current.key}
              onClick={() => {
                setPeriod(p.key as PeriodKey);
                setOpen(false);
              }}
            >
              {p.label}
              {p.key === current.key && <span aria-hidden="true">✓</span>}
            </button>
          ))}
        </span>
      )}
    </span>
  );
}
