"use client";

import { Fragment, useState, type ComponentProps } from "react";
import type { Figure, FigureSeries } from "../contracts";
import { Icon } from "../Icon";
import { Prose } from "./Prose";

type FigureViewProps = Omit<ComponentProps<typeof Prose>, "text"> & {
  figure: Figure;
};

const colors = ["var(--c1)", "var(--c2)", "var(--c3)", "var(--c4)"];
const dashes = ["", "6 3", "2 3", "8 3 2 3"];
const numbers = new Intl.NumberFormat("en-US");
const compact = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});

function verticalScale(series: FigureSeries[], top: number, bottom: number) {
  let max = 1;
  for (const { values } of series) {
    for (const value of values) {
      if (value != null && Number.isFinite(value)) max = Math.max(max, value);
    }
  }
  // Aim for three intervals, with tick labels rounded to a multiple of 1, 2 or 5.
  const magnitude = 10 ** Math.floor(Math.log10(max / 3));
  const ratio = max / 3 / magnitude;
  const step =
    (ratio >= 5 ? 10 : ratio >= 2 ? 5 : ratio >= 1 ? 2 : 1) * magnitude;
  const ticks = Array.from(
    { length: Math.floor(max / step + 0.001) + 1 },
    (_, i) => Number((i * step).toFixed(6))
  );
  const limit = Math.max(max, ...ticks);
  return {
    ticks,
    y: (value: number) => top + (bottom - top) * (1 - value / limit),
  };
}

function Grid({
  ticks,
  y,
  right,
}: ReturnType<typeof verticalScale> & { right: number }) {
  return ticks.map((tick) => (
    <Fragment key={tick}>
      <line className="grid" x1={34} x2={right} y1={y(tick)} y2={y(tick)} />
      <text className="by" x={29} y={y(tick) + 3}>
        {compact.format(tick)}
      </text>
    </Fragment>
  ));
}

function Bars({
  labels,
  series,
  title,
  highlight,
}: Extract<Figure, { kind: "bars" }>) {
  const scale = verticalScale(series, 14, 130);
  const band = (396 - 34) / Math.max(1, labels.length);
  const width = (band * 0.76) / Math.max(1, series.length);
  const shown = labels.map((label) =>
    labels.length > 12 && /^\d{4}$/.test(label) ? "'" + label.slice(2) : label
  );
  const ticks = new Map(
    axisTicks(
      shown,
      labels.map((_, i) => 34 + i * band + band / 2)
    ).map((tick) => [tick.index, tick])
  );
  const grouped = series.length > 1;
  const peak = highlight == null ? null : series[0]?.values[highlight];
  return (
    <>
      <svg className="bars" viewBox="0 0 400 150" role="img" aria-label={title}>
        <Grid {...scale} right={396} />
        {labels.map((label, i) => (
          <Fragment key={i}>
            {series.map(({ name, values }, j) => {
              const value = values[i];
              if (value == null || !Number.isFinite(value)) return null;
              const x = 34 + i * band + band * 0.12 + j * width;
              const y = scale.y(value);
              const marked = !grouped && i === highlight;
              return (
                <Fragment key={j}>
                  <rect
                    x={x.toFixed(1)}
                    y={y.toFixed(1)}
                    width={Math.max(1, width - (grouped ? 1 : 0)).toFixed(1)}
                    height={Math.max(0, 130 - y).toFixed(1)}
                    rx="1.5"
                    style={{ fill: marked ? colors[1] : colors[j % 4] }}
                  >
                    <title>{`${label}${grouped ? " " + name : ""}: ${numbers.format(value)}`}</title>
                  </rect>
                  {((!grouped && labels.length <= 8) || marked) && (
                    <text
                      className="bv"
                      x={(x + width / 2).toFixed(1)}
                      y={(y - 4).toFixed(1)}
                    >
                      {numbers.format(value)}
                    </text>
                  )}
                </Fragment>
              );
            })}
            {ticks.has(i) && (
              <text className="bx" x={ticks.get(i)!.x.toFixed(1)} y={144}>
                {shown[i]}
              </text>
            )}
          </Fragment>
        ))}
      </svg>
      {grouped ? (
        <div className="keys">
          {series.map(({ name }, j) => (
            <span className="key" key={j}>
              <i style={{ background: colors[j % 4] }} />
              {name}
            </span>
          ))}
        </div>
      ) : (
        highlight != null &&
        labels[highlight] != null &&
        peak != null &&
        Number.isFinite(peak) && (
          <div className="keys">
            <span className="key">
              <i style={{ background: colors[1] }} />
              Peak: {labels[highlight]}, {numbers.format(peak)}
            </span>
          </div>
        )
      )}
    </>
  );
}

// The 10px axis font is about this wide for each character, in the units of
// the 400-wide picture.
const CHAR = 6;
const LABEL_GAP = 6;

interface Tick {
  x: number;
  label: string;
  index: number;
}

/** Keep each label inside the picture. Drop one that would then touch the
 *  label before it. */
function fitTicks(ticks: Tick[]): Tick[] {
  const fitted: Tick[] = [];
  let edge = -Infinity;
  for (const tick of ticks) {
    const half = (tick.label.length * CHAR) / 2;
    const x = Math.min(Math.max(tick.x, half), 400 - half);
    if (x - half < edge) continue;
    fitted.push({ ...tick, x });
    edge = x + half + LABEL_GAP;
  }
  return fitted;
}

/** The labels to draw under an axis with evenly spaced positions: as many as
 *  fit without touching, at a regular step from the first. */
function axisTicks(labels: string[], xs: number[]): Tick[] {
  const widest = Math.max(0, ...labels.map((label) => label.length)) * CHAR;
  const slot = xs.length > 1 ? xs[1] - xs[0] : 400;
  const step = Math.max(1, Math.ceil((widest + LABEL_GAP) / slot));
  return fitTicks(
    labels
      .map((label, index) => ({ x: xs[index], label, index }))
      .filter((tick) => tick.index % step === 0)
  );
}

function horizontalScale(labels: string[]) {
  // Year labels preserve the distance between observations, even across gaps.
  const years =
    labels.length > 0 && labels.every((label) => /^\d{4}$/.test(label));
  const positions = labels.map((label, index) =>
    years ? Number(label) : index
  );
  const first = years ? Math.min(...positions) : 0;
  const last = years ? Math.max(...positions) : labels.length - 1;
  const x = (value: number) =>
    34 + ((392 - 34) * (value - first)) / Math.max(1, last - first);
  const places = positions.map(x);
  if (!years) return { ticks: axisTicks(labels, places), positions: places };
  const ticks: Tick[] = [];
  for (let year = Math.ceil(first / 5) * 5; year <= last; year += 5) {
    ticks.push({ x: x(year), label: String(year), index: ticks.length });
  }
  return { ticks: fitTicks(ticks), positions: places };
}

function Lines({ labels, series, title }: Extract<Figure, { kind: "lines" }>) {
  const scale = verticalScale(series, 10, 150);
  const { ticks, positions } = horizontalScale(labels);
  return (
    <>
      <svg className="bars" viewBox="0 0 400 170" role="img" aria-label={title}>
        <Grid {...scale} right={392} />
        {ticks.map((tick, i) => (
          <text className="bx" x={tick.x} y={164} key={i}>
            {tick.label}
          </text>
        ))}
        {series.map(({ values }, j) => {
          // A missing observation must not appear as a zero or connect two runs.
          type Point = [string, string];
          const runs: Point[][] = [];
          let run: Point[] | undefined;
          positions.forEach((x, i) => {
            const value = values[i];
            if (value == null || !Number.isFinite(value)) {
              run = undefined;
              return;
            }
            if (!run) {
              run = [];
              runs.push(run);
            }
            run.push([x.toFixed(1), scale.y(value).toFixed(1)]);
          });
          return runs.map((points, i) =>
            points.length === 1 ? (
              <circle
                key={i}
                cx={points[0][0]}
                cy={points[0][1]}
                r={2}
                style={{ fill: colors[j % 4] }}
              />
            ) : (
              <polyline
                key={i}
                points={points.join(" ")}
                style={{ fill: "none", stroke: colors[j % 4], strokeWidth: 2 }}
                strokeDasharray={dashes[j % 4]}
              />
            )
          );
        })}
      </svg>
      <div className="keys">
        {series.map(({ name }, j) => (
          <span className="key" key={j}>
            <svg width="22" height="6">
              <line
                x1="0"
                y1="3"
                x2="22"
                y2="3"
                style={{ stroke: colors[j % 4], strokeWidth: 2 }}
                strokeDasharray={dashes[j % 4]}
              />
            </svg>
            {name}
          </span>
        ))}
      </div>
    </>
  );
}

/** A table longer than this opens on its first rows, with a button for the rest. */
export const ROW_LIMIT = 10;

export function shownRows<Row>(rows: Row[], expanded: boolean): Row[] {
  return expanded || rows.length <= ROW_LIMIT ? rows : rows.slice(0, ROW_LIMIT);
}

function Table({
  figure,
  ...prose
}: Omit<FigureViewProps, "figure"> & {
  figure: Extract<Figure, { kind: "table" }>;
}) {
  const { columns, rows } = figure;
  const [expanded, setExpanded] = useState(false);
  // Tract codes and years identify a row even when they look like measures.
  const alignment = columns.map((column, k) => {
    if (/^(tract|year)$/i.test(column)) return "";
    const numeric = rows.some((row) => {
      const value = row[k];
      return (
        typeof value === "number" ||
        (typeof value === "string" &&
          /^(?:\[\[.+\]\]|[+−-]?[\d,]+(?:\.\d+)?%?)$/.test(value))
      );
    });
    return numeric ? "r" : "";
  });
  return (
    <div className="tbl">
      <table>
        <thead>
          <tr>
            {columns.map((column, k) => (
              <th className={alignment[k]} key={k}>
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {shownRows(rows, expanded).map((row, i) => (
            <tr key={i}>
              {row.map((value, k) => (
                <td key={k} className={alignment[k]}>
                  <Prose {...prose} text={String(value ?? "")} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length > ROW_LIMIT && (
        <button
          type="button"
          className="tbl-more"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded
            ? `Show the first ${ROW_LIMIT} rows only`
            : `Show all ${numbers.format(rows.length)} rows`}
          <Icon name={expanded ? "up" : "down"} size={14} />
        </button>
      )}
    </div>
  );
}

export function FigureView({ figure, ...prose }: FigureViewProps) {
  if (figure.kind === "table" && prose.message.state === "partial") {
    if (!figure.rows.length) return null;
    return (
      <details className="rows">
        <summary>
          <span className="pill warn">
            <Icon name="alert" size={12} />
            Unverified
          </span>{" "}
          Show the {figure.rows.length} rows
          {figure.title && ` of ${figure.title}`}
        </summary>
        <Table figure={figure} {...prose} />
      </details>
    );
  }
  return (
    <figure className="fig">
      {figure.title && <figcaption>{figure.title}</figcaption>}
      {figure.kind === "table" ? (
        <Table figure={figure} {...prose} />
      ) : figure.kind === "lines" ? (
        <Lines {...figure} />
      ) : (
        <Bars {...figure} />
      )}
    </figure>
  );
}
