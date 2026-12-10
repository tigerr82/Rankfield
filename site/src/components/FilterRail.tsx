import type { FactorSpec } from "../data/types";
import { CHG_ANY, useApp, type Ranges } from "../state/AppState";
import { COLUMNS } from "./columns";
import { shortMonth, type Period } from "../lib/periods";

interface Props {
  sectorCounts: [string, number][];
  factors: FactorSpec[];
  /** Set when the change columns compare over more than one month. */
  period?: Period;
}

/**
 * A persistent rail rather than filters scattered per column, so every active
 * constraint is visible in one place. In Basic mode it holds exactly two
 * controls: sector and the overall score.
 */
/** The four factor-score columns, which the Columns list can hide or restore in one click. */
const FACTOR_COLUMNS = ["quality", "growth", "valuation", "health"];

export function FilterRail({ sectorCounts, factors, period }: Props) {
  const { mode, sectors, toggleSector, ranges, setRange, chgMin, setChgMin, clearFilters,
          hiddenColumns, toggleColumn, resetWidths } = useApp();
  const pro = mode === "pro";

  return (
    <aside className="rail">
      <div className="grp">
        <h3>Sector</h3>
        {sectorCounts.map(([sector, count]) => (
          <label className="chk" key={sector}>
            <input
              type="checkbox"
              checked={sectors.includes(sector)}
              onChange={() => toggleSector(sector)}
            />
            <span>{sector}</span>
            <span className="ct">{count}</span>
          </label>
        ))}
        {!sectorCounts.length && <p className="railhelp">No sectors in this view.</p>}
      </div>

      <div className="grp">
        <h3>Show only scores above</h3>
        <p className="railhelp">
          Scores run 0–100, where 100 is the best in the stock&apos;s own sector. Drag right to
          demand a higher score — fewer stocks match.
        </p>
        <RangeSlider label="Rankfield Score" value={ranges.composite} onChange={(v) => setRange("composite", v)} />
        {pro &&
          factors.map((factor) => (
            <RangeSlider
              key={factor.key}
              label={factor.label}
              value={ranges[factor.key as keyof Ranges]}
              onChange={(v) => setRange(factor.key as keyof Ranges, v)}
            />
          ))}
      </div>

      {pro && (
        <div className="grp">
          <h3>Show only price moves above</h3>
          <p className="railhelp">
            Price change since {period ? `the end of ${shortMonth(period.base)}` : "the prior scoring date"}. Drag
            right to hide decliners and weak movers.
          </p>
          <div className="rng">
            <div className="lbl">
              <span>{period ? `Change since ${shortMonth(period.base)}` : "1-month change"} ≥</span>
              <span className={`val${chgMin > CHG_ANY ? " act" : ""}`}>
                {chgMin <= CHG_ANY ? "Any" : `${chgMin > 0 ? "+" : ""}${chgMin}%`}
              </span>
            </div>
            <input
              type="range"
              min={CHG_ANY}
              max={30}
              step={1}
              value={chgMin}
              onChange={(e) => setChgMin(Number(e.target.value))}
              aria-label="Minimum price change"
            />
            <div className="scale">
              <span>Any</span>
              <span>+30%</span>
            </div>
          </div>
        </div>
      )}

      {pro && (
        <div className="grp">
          <h3>Columns</h3>
          <p className="railhelp">Hide what you are not using. Remembered on this device.</p>
          {COLUMNS.filter((c) => !c.locked && (mode === "pro" || !c.pro)).map((c) => (
            <label className="chk" key={c.key} title={c.title}>
              <input
                type="checkbox"
                checked={!hiddenColumns.includes(c.key)}
                onChange={() => toggleColumn(c.key)}
              />
              <span>{c.header}</span>
            </label>
          ))}
          <button
            type="button"
            className="linkbtn"
            style={{ marginTop: 8, display: "block" }}
            title="Hides Qual, Grow, Value and Hlth together, or brings them back"
            onClick={() => {
              const hidden = FACTOR_COLUMNS.every((k) => hiddenColumns.includes(k));
              for (const k of FACTOR_COLUMNS) if (hidden === hiddenColumns.includes(k)) toggleColumn(k);
            }}
          >
            {FACTOR_COLUMNS.every((k) => hiddenColumns.includes(k)) ? "Show factor scores" : "Hide factor scores"}
          </button>
          <button type="button" className="linkbtn" style={{ marginTop: 8 }} onClick={resetWidths}>
            Reset column widths
          </button>
        </div>
      )}

      <div className="grp">
        <button type="button" className="linkbtn" onClick={clearFilters}>
          Clear all filters
        </button>
      </div>
    </aside>
  );
}

function RangeSlider({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
}) {
  return (
    <div className="rng">
      <div className="lbl">
        <span>{label} ≥</span>
        <span className={`val${value > 0 ? " act" : ""}`}>{value === 0 ? "Any" : value}</span>
      </div>
      <input
        type="range"
        min={0}
        max={90}
        step={5}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-label={`Minimum ${label}`}
      />
      <div className="scale">
        <span>Any</span>
        <span>90</span>
      </div>
    </div>
  );
}
