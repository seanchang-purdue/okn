import type { CalloutBlockData, StatInsightBlock, TextInsightBlock } from "../../types/insight";
import { formatValue, MISSING, statText } from "../../utils/answerText";
import type { NumberSource } from "../contracts";
import { measureName, prose, safeText } from "./content";

// The websocket keeps these extra fields on leaf data. The shared block
// types describe only the fields the old renderer consumed.
interface Binding {
  cell?: string;
  value?: unknown;
  artifact_handle?: string;
}

interface WithBindings {
  citationBindings?: Record<string, Binding>;
}

interface Citation {
  source: NumberSource;
  raw: string;
}

function sourceDetails(data: object) {
  const fields = data as Partial<NumberSource>;
  const cities = Array.isArray(fields.cities) ? fields.cities.map(safeText).filter(Boolean) : [];
  const rows = fields.rows;
  return {
    dataset: safeText(fields.dataset) || null,
    cities: cities.length ? cities : null,
    period: safeText(fields.period) || null,
    filter: safeText(fields.filter) || null,
    groupedBy: safeText(fields.groupedBy) || null,
    rows: typeof rows === "number" && Number.isSafeInteger(rows) && rows >= 0 ? rows : null,
  };
}

function column(cell: unknown): string {
  return typeof cell === "string" ? safeText(cell.match(/(?:^|,)\s*col=(.+)$/)?.[1]) : "";
}

function display(value: unknown) {
  if (typeof value !== "number" && typeof value !== "string") return "";
  const shown = safeText(formatValue(value));
  return shown === MISSING ? "" : shown;
}

export function noteText(data: CalloutBlockData & WithBindings) {
  // Notes have no interactive chips. Resolve the same placeholders as plain text.
  return safeText(
    prose(data.markdown, false).replace(
      /\{\{(\w+)\}\}/g,
      (token, name) => display(data.citationBindings?.[token]?.value) || name
    )
  );
}

function bindingsFor({ data }: TextInsightBlock, known: Map<string, Citation>) {
  const { citationBindings } = data as WithBindings;
  const citations: Citation[] = [];
  for (const [key, binding] of Object.entries(citationBindings ?? {})) {
    const id = key.match(/^\{\{(\w+)\}\}$/)?.[1] ?? key;
    const value = display(binding?.value);
    if (!/^\w+$/.test(id) || !value) continue;
    const source = {
      id,
      value,
      measure: measureName(column(binding.cell) || id),
      ...sourceDetails({ ...data, ...binding }),
    };
    // A single cell can appear in the summary and several body blocks.
    const identity = JSON.stringify([binding.artifact_handle, binding.cell, binding.value, source]);
    const citation = known.get(identity) ?? { source, raw: String(binding.value) };
    known.set(identity, citation);
    citations.push(citation);
  }
  return citations;
}

function statSource({ data, id }: StatInsightBlock) {
  const { valueRef } = data as typeof data & { valueRef?: Binding };
  const value = display(data.value);
  if (!value) return null;
  const label = safeText(data.label).replace(/\[{2,}/g, "[") || "Value";
  const source: NumberSource = {
    id,
    value,
    measure: measureName(column(valueRef?.cell) || label),
    ...sourceDetails(data),
  };
  return { source, raw: String(data.value), label, shown: statText(data.value, safeText(data.unit)) };
}

// Match an entire written number, never the 2 in 2021, -2 or 2.5. A single
// pass also keeps digits in the ids we insert out of later substitutions.
function mentions(stats: Citation[]) {
  const number = /-?\d+(?:,\d{3})*(?:\.\d+)?(?:[eE][+-]?\d+)?/;
  // A string stat can be a date, for example. Match it before its day and year.
  const strings = stats
    .flatMap(({ source, raw }) => [source.value, raw])
    .filter((value) => !Number.isFinite(Number(numberKey(value))))
    .sort((a, b) => b.length - a.length)
    .map((value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const literals = [...new Set(strings), number.source].join("|");
  return new RegExp(String.raw`(\{\{(\w+)\}\}|(?<!\w)(?:${literals})(?!\w))(%?)`, "g");
}

function numberKey(value: string) {
  return value.replaceAll(",", "").replace(/%$/, "");
}

function lookup(citations: Iterable<Citation>) {
  const index = new Map<string, NumberSource | null>();
  for (const { source, raw } of citations) {
    // Keep the precise value as well as the rounded one. Rounding arbitrary
    // prose first could attach a source to a different number.
    for (const key of [`{{${source.id}}}`, numberKey(raw), numberKey(source.value)]) {
      if (!index.has(key)) index.set(key, source);
      else if (index.get(key) !== source) index.set(key, null);
    }
  }
  return index;
}

export function answerText(
  texts: TextInsightBlock[],
  stats: StatInsightBlock[],
  // A block whose text the caller already has, for example without its table.
  written = new Map<TextInsightBlock, string>()
) {
  const sources: Record<string, NumberSource> = {};
  const used = new Map<NumberSource, Map<string, string>>();
  const mentioned = new Set<string>();

  function chip(source: NumberSource, value: string) {
    const displays = used.get(source) ?? new Map<string, string>();
    const previous = displays.get(value);
    if (previous) return `[[${previous}]]`;
    const base = safeText(source.id).replace(/\W/g, "_") || "value";
    let id = base;
    for (let i = 2; id in sources; i++) id = `${base}_${i}`;
    displays.set(value, id);
    used.set(source, displays);
    sources[id] = { ...source, id, value };
    return `[[${id}]]`;
  }

  const facts = stats.map(statSource).filter((stat) => stat !== null);
  const byStat = lookup(facts);
  const pattern = mentions(facts);
  const known = new Map<string, Citation>();
  const blocks = texts.map((block) => ({ block, bindings: bindingsFor(block, known) }));
  const all = lookup(known.values());
  const paragraphs: string[] = [];
  for (const { block, bindings } of blocks) {
    const text = written.get(block) ?? prose(block.data.markdown);
    if (!text) continue;
    // The separate summary stream has no bindings of its own in the store.
    // Use body bindings there only when they identify a single source.
    const local = block.summary && !bindings.length ? all : lookup(bindings);
    const paragraph = text.replace(
      pattern,
      (_, literal: string, token: string | undefined, percent: string) => {
        const key = numberKey(literal);
        const bound = local.get(key) ?? byStat.get(key);
        if (!bound) return (token ?? literal) + percent;
        if (token && !Number.isFinite(Number(numberKey(bound.value)))) {
          return bound.value.replace(/\[{2,}/g, "[") + percent;
        }
        mentioned.add(numberKey(bound.value));
        return chip(bound, bound.value + (bound.value.endsWith("%") ? "" : percent));
      }
    );
    // A bracket already enclosing the number must not become part of its id.
    paragraphs.push(paragraph.replace(/\[{3,}/g, "[[").replace(/\]{3,}/g, "]]"));
  }
  for (const { source, label, shown } of facts) {
    if (!mentioned.has(numberKey(source.value))) paragraphs.push(`${label}: ${chip(source, shown)}.`);
  }
  return { text: paragraphs.join("\n\n"), sources };
}
