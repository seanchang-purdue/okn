import type { ChartBlockData, ComparisonBlockData, TableBlockData } from "../../types/insight";
import { columnLabel, formatValue } from "../../utils/answerText";
import type { Figure, FigureSeries } from "../contracts";
import { safeText } from "./content";

const ASKS_FIG =
  /\b(chart|plot|graph|draw|visuali[sz]e|trend|over time|by (month|year|city)|per (month|year)|each (month|year)|monthly|yearly|year by year|break ?down)\b/i;

export function figureOpens(question: string, figure: Figure | null): boolean {
  return !!figure && (figure.kind === "table" || ASKS_FIG.test(question));
}

export function chooseFigure(question: string, chart: Figure | null, table: Figure | null) {
  // A pie or scatter chart becomes a table, but it still came from the chart block.
  return ASKS_FIG.test(question) ? (chart ?? table) : (table ?? chart);
}

function heading(column: string) {
  return safeText(columnLabel(safeText(column))) || "Value";
}

function cell(value: unknown) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "boolean") return formatValue(value);
  return safeText(value) || null;
}

export function tableFigure(data: TableBlockData): Figure | null {
  if (!data.columns?.length || !data.rows?.length) return null;
  return {
    kind: "table",
    title: safeText(data.caption),
    columns: data.columns.map(heading),
    rows: data.rows.map((row) => data.columns.map((_, index) => cell(row[index]))),
  };
}

export function comparisonFigure(data: ComparisonBlockData): Figure | null {
  if (!data.items?.length) return null;
  const metrics = [...new Set(data.items.flatMap((item) => Object.keys(item.metrics)))];
  return tableFigure({
    caption: "Comparison",
    columns: ["Label", ...metrics],
    rows: data.items.map((item) => [item.label, ...metrics.map((key) => item.metrics[key])]),
  });
}

function numeric(value: unknown): number | null {
  if (typeof value === "string") {
    const text = value.replace(/[$,%\s]/g, "");
    if (!text) return null;
    value = Number(text);
  }
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function peak(values: FigureSeries["values"]) {
  let high = -Infinity;
  let peakIndex: number | undefined;
  values.forEach((value, index) => {
    if (value !== null && value > high) {
      peakIndex = index;
      high = value;
    }
  });
  return peakIndex;
}

export function chartFigure({ spec, data, caption }: ChartBlockData): Figure | null {
  if (!spec || !data?.columns?.length || !data.rows?.length) return null;
  const title = safeText(spec.title) || safeText(caption);
  if (spec.kind === "pie" || spec.kind === "scatter") {
    return tableFigure({ ...data, caption: title });
  }

  const { columns, rows } = data;
  const x = columns.indexOf(spec.xCol ?? columns[0]);
  const group = spec.seriesCol ? columns.indexOf(spec.seriesCol) : -1;
  const ys = spec.yCols?.length
    ? spec.yCols.map((key) => columns.indexOf(key)).filter((i) => i >= 0)
    : columns.map((_, i) => i).filter((i) => i !== x && i !== group);
  if (x < 0 || !ys.length) return null;

  const labels: string[] = [];
  const series: FigureSeries[] = [];
  const label = (row: unknown[]) => formatValue(cell(row[x]), { compact: true });
  if (group >= 0) {
    // Long-form rows can be sparse. Align each series to the same x labels.
    const groups = new Map<string, Map<string, number | null>>();
    const axis = new Set<string>();
    for (const row of rows) {
      const key = label(row);
      axis.add(key);
      const name = formatValue(cell(row[group]));
      const values = groups.get(name) ?? new Map();
      values.set(key, numeric(row[ys[0]]));
      groups.set(name, values);
    }
    for (const key of axis) labels.push(key);
    for (const [name, values] of groups) {
      series.push({ name, values: labels.map((key) => values.get(key) ?? null) });
    }
  } else {
    for (const row of rows) labels.push(label(row));
    for (const y of ys) {
      series.push({ name: heading(columns[y]), values: rows.map((row) => numeric(row[y])) });
    }
  }
  if (spec.kind !== "bar") return { kind: "lines", title, labels, series };
  const highlight = series.length === 1 ? peak(series[0].values) : undefined;
  return { kind: "bars", title, labels, series, ...(highlight === undefined ? {} : { highlight }) };
}
