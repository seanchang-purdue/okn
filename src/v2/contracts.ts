// The shapes every part of the redesigned interface shares.
//
// The reference is the approved prototype of 2026-12-14: a full-screen Mapbox
// map, floating controls and an ask box over it, and the Insights panel with
// chat threads on the right. Chat only: there is no report view. The shape of
// an answer follows the question (a sentence for a count, a table for a ranked
// list, a chart only for a trend or when the question asks for one).
//
// Rule 1 of the redesign: the interface shows no query text. Nothing in these
// shapes may hold SQL.

import type { MapActionBlockData } from "../types/insight";

/** How deep the assistant goes. Full is the analyst agent, which checks every
 *  number. Quick is the legacy engine, which runs no check. */
export type Depth = "full" | "quick";

/** running: the engine works. done: a complete answer. partial: the engine
 *  failed after it started; the message says so. stopped: the reader stopped it. */
export type MessageState = "running" | "done" | "partial" | "stopped";

/** Why an answer is partial. */
export type PartialReason =
  | "check_failed" // the check rejected the numbers
  | "query_failed" // a query failed on the server
  | "timeout" // the engine ran out of time
  | "connection_lost" // the socket closed during the answer
  | "server_error"; // any other error frame

export type StepState = "running" | "done" | "failed";

/** One line of what the engine did, in plain words. Never query text. */
export interface Step {
  id: string;
  label: string;
  state: StepState;
  /** Seconds this step took so far. */
  secs: number;
  note?: string;
}

/** Where one number of an answer came from. A field is null when the server
 *  does not send it yet; the source sheet then says "Not sent by the server yet". */
export interface NumberSource {
  /** The key of the number inside its message, for example "fatal_count". */
  id: string;
  /** The number as the answer shows it, for example "4,512" or "23.49%". */
  value: string;
  /** A readable name of what was measured, for example "Fatal incidents". */
  measure: string;
  /** For example "Incident records". */
  dataset: string | null;
  cities: string[] | null;
  /** For example "2021" or "2010–2025". */
  period: string | null;
  /** For example "Fatal only" or "None". */
  filter: string | null;
  groupedBy: string | null;
  /** The number of rows the query returned. */
  rows: number | null;
}

export interface FigureSeries {
  name: string;
  values: Array<number | null>;
}

/** The one figure an answer may carry. */
export type Figure =
  | {
      kind: "table";
      title: string;
      columns: string[];
      rows: Array<Array<string | number | null>>;
    }
  | {
      kind: "bars";
      title: string;
      labels: string[];
      series: FigureSeries[];
      /** The index of the bar to mark, for example the peak year. */
      highlight?: number;
    }
  | { kind: "lines"; title: string; labels: string[]; series: FigureSeries[] };

/** A caveat shown with an answer. */
export interface Note {
  tone: "warn" | "info";
  title: string;
  text: string;
}

/** What an answer asks the map to show. */
export interface MapScope {
  /** For example "Chicago · 2021". */
  label: string;
  action: MapActionBlockData;
}

export interface UserMessage {
  id: string;
  role: "user";
  text: string;
  at: number;
}

/** A line from the interface itself, for example "Memory cleared". */
export interface NoteMessage {
  id: string;
  role: "note";
  text: string;
  at: number;
}

export interface AssistantMessage {
  id: string;
  role: "asst";
  /** The question this message answers. */
  question: string;
  depth: Depth;
  state: MessageState;
  at: number;
  steps: Step[];
  /** Seconds from the question to the end of the answer. */
  secs: number;
  /** The answer in plain prose. A number that has a source is written as
   *  [[id]], where id is a key of `sources`. Markdown is limited to **bold**
   *  and paragraphs. */
  text: string;
  sources: Record<string, NumberSource>;
  /** True when the Full engine checked the numbers and the check passed. */
  checked: boolean;
  notes: Note[];
  figure: Figure | null;
  /** The reader sees the figure now. */
  figureOpen: boolean;
  /** The figure opened by itself because it is the answer (see figureOpens). */
  figureAuto: boolean;
  map: MapScope | null;
  /** Questions offered after the answer. */
  followUps: string[];
  /** Set when state is "partial". */
  reason?: PartialReason;
  /** The reader opened the step list. */
  stepsOpen: boolean;
}

export type ThreadMessage = UserMessage | NoteMessage | AssistantMessage;

/** One remembered number of a thread. */
export interface MemoryFact {
  /** The measure, for example "Fatal incidents". */
  label: string;
  /** The cities, or "" when the server did not send them. */
  where: string;
  /** The period, or "" when the server did not send it. */
  when: string;
  value: string;
  messageId: string;
  sourceId: string;
}

/** What a thread remembers: the facts of its answers since `memoryFrom`. */
export interface MemoryLedger {
  /** The scope in focus, for example "Chicago · 2021", or null. */
  scope: string | null;
  facts: MemoryFact[];
  /** Caveat titles, each said once. */
  caveats: string[];
}

export interface Thread {
  id: string;
  /** The server's conversation for this thread. Clearing the memory gives the
   *  thread a new one. 32 lowercase hex characters. */
  conversationId: string;
  /** "New thread" until the first question; then a short form of it. */
  title: string;
  messages: ThreadMessage[];
  /** The index in `messages` where the current memory starts. */
  memoryFrom: number;
  ledger: MemoryLedger;
  createdAt: number;
  updatedAt: number;
}

export interface ThreadsState {
  threads: Thread[];
  /** Always the id of a thread in `threads`. */
  activeId: string;
  depth: Depth;
  panelOpen: boolean;
  /** The width of the Insights panel in px, 360 to 720. */
  panelWidth: number;
}

/** Storage key of the threads in localStorage. */
export const THREADS_STORAGE_KEY = "okn-threads-v1";
export const PANEL_MIN_WIDTH = 360;
export const PANEL_MAX_WIDTH = 720;
export const PANEL_DEFAULT_WIDTH = 460;
export const NEW_THREAD_TITLE = "New thread";

/** What the engine adapter gives the interface. The lead builds the adapter;
 *  every component calls only this. */
export interface EngineActions {
  /** Send a question in the active thread at the current depth. */
  ask(question: string, options?: { depth?: Depth; followUp?: boolean }): void;
  /** Stop the running answer, if any. */
  stop(): void;
  /** Ask the question of a partial or stopped message again. */
  retry(messageId: string, depth?: Depth): void;
  /** Show an answer's scope on the map. */
  showOnMap(messageId: string): void;
}

export type ConnectionState = "connecting" | "connected" | "offline";

/** The coverage of one city, for the start screen. */
export interface CityCoverage {
  id: string;
  name: string;
  firstYear: number;
  lastYear: number;
  incidents: number;
  /** For example "No fatal flag, sex or age", or null. */
  missing: string | null;
}
