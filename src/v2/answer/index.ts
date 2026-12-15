import type { Message } from "../../types/chat";
import type {
  CalloutBlockData,
  InsightBlock,
  MapActionBlockData,
  StatInsightBlock,
  TextInsightBlock,
} from "../../types/insight";
import type { Figure, MapScope, Note, NumberSource, PartialReason } from "../contracts";
import { answerText, noteText } from "./citations";
import { prose, safeParams, safeText, takeTable } from "./content";
import { chartFigure, chooseFigure, comparisonFigure, tableFigure } from "./figures";

export { measureName } from "./content";
export { figureOpens } from "./figures";

export interface AnswerParts {
  text: string;
  sources: Record<string, NumberSource>;
  notes: Note[];
  figure: Figure | null;
  map: MapScope | null;
  followUps: string[];
}

function* leaves(blocks: InsightBlock[]): Generator<InsightBlock> {
  for (const block of blocks) {
    if (!block?.data) continue;
    if (block.type === "section" || block.type === "row") {
      if (Array.isArray(block.data.children)) yield* leaves(block.data.children);
    } else {
      yield block;
    }
  }
}

function noteFrom(data: CalloutBlockData): Note | null {
  const text = noteText(data);
  const heading = safeText(data.title);
  if (!heading && !text) return null;
  const first = text.match(/^.*?[.!?](?=\s|$)/)?.[0] ?? text.split("\n")[0];
  return {
    tone: data.tone === "warning" ? "warn" : "info",
    title: heading || first,
    text: heading ? text : safeText(text.slice(first.length)),
  };
}

function mapFrom({ action, params, description }: MapActionBlockData): MapScope | null {
  if (!["flyTo", "highlight", "filter", "toggleLayer"].includes(action) || !params || !safeParams(params))
    return null;
  const label = safeText(description);
  return { label: label || "Map updated", action: { action, params, description: label || null } };
}

function hasBindings(block: TextInsightBlock) {
  const { citationBindings } = block.data as { citationBindings?: object };
  return !!citationBindings && Object.keys(citationBindings).length > 0;
}

function questions(suggestions: { query: string }[]) {
  return [...new Set(suggestions.map((item) => safeText(item?.query)).filter(Boolean))].slice(0, 3);
}

export function answerFromBlocks(blocks: InsightBlock[], question: string): AnswerParts {
  const summaries: TextInsightBlock[] = [];
  const body: TextInsightBlock[] = [];
  const stats: StatInsightBlock[] = [];
  const notes: Note[] = [];
  const suggestions: { query: string }[] = [];
  let chart: Figure | null = null;
  let table: Figure | null = null;
  let map: MapScope | null = null;
  for (const block of leaves(blocks)) {
    switch (block.type) {
      case "text":
        (block.summary ? summaries : body).push(block);
        break;
      case "stat":
        stats.push(block);
        break;
      case "callout": {
        const note = noteFrom(block.data);
        if (note) notes.push(note);
        break;
      }
      case "chart":
        chart ??= chartFigure(block.data);
        break;
      case "table":
        table ??= tableFigure(block.data);
        break;
      case "comparison":
        table ??= comparisonFigure(block.data);
        break;
      case "map-action":
        map ??= mapFrom(block.data);
        break;
      case "follow-up":
        if (Array.isArray(block.data.suggestions)) suggestions.push(...block.data.suggestions);
        break;
    }
  }
  const texts = [...summaries, ...body];
  // The legacy route sends no figure block: it writes a table as markdown in its
  // text. An answer with no typed figure draws the first such table as its
  // figure. Text with citation bindings or stat blocks stays whole, because
  // its numbers become chips in the text.
  if (!chart && !table && !stats.length && !texts.some(hasBindings)) {
    for (const [index, block] of texts.entries()) {
      const { rest, table: written } = takeTable(block.data.markdown);
      if (!written) continue;
      texts[index] = { ...block, data: { ...block.data, markdown: rest } };
      table = { kind: "table", title: "", ...written };
      break;
    }
  }
  return {
    ...answerText(texts, stats),
    notes,
    figure: chooseFigure(question, chart, table),
    map,
    followUps: questions(suggestions),
  };
}

export function answerFromLegacy(message: Message): AnswerParts {
  const { rest, table } = takeTable(message.content);
  return {
    text: prose(rest),
    sources: {},
    notes: [],
    // The legacy route gives its table no caption.
    figure: table && { kind: "table", title: "", ...table },
    map: null,
    followUps: questions(message.quickActions ?? []),
  };
}

export function partialReason(code: string | undefined, degradedReason?: string): PartialReason {
  for (const reason of [degradedReason, code]) {
    switch (reason?.toLowerCase()) {
      case "validation_failed":
      case "validation_exhausted":
      case "synthesis_digits":
      case "check_failed":
        return "check_failed";
      case "sql_execution_failed":
      case "query_failed":
        return "query_failed";
      case "wall_clock":
      case "timeout":
        return "timeout";
      case "connection_lost":
        return "connection_lost";
    }
  }
  return "server_error";
}
