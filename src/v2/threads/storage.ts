import {
  NEW_THREAD_TITLE,
  PANEL_DEFAULT_WIDTH,
  PANEL_MAX_WIDTH,
  PANEL_MIN_WIDTH,
  type AssistantMessage,
  type Figure,
  type MapScope,
  type MemoryLedger,
  type Note,
  type NumberSource,
  type PartialReason,
  type Step,
  type Thread,
  type ThreadMessage,
  type ThreadsState,
} from "../contracts";
import { emptyLedger, rememberAll, titleFrom } from "./memory";

// No server conversation exists during SSR. Allocate one on the client before use.
export const unassigned = "0".repeat(32);

export function emptyThread(
  id: string,
  conversationId: string,
  now: number
): Thread {
  return {
    id,
    conversationId,
    title: NEW_THREAD_TITLE,
    messages: [],
    memoryFrom: 0,
    ledger: emptyLedger(),
    createdAt: now,
    updatedAt: now,
  };
}

export function panelWidth(px: number): number {
  return Number.isNaN(px)
    ? PANEL_DEFAULT_WIDTH
    : Math.max(PANEL_MIN_WIDTH, Math.min(px, PANEL_MAX_WIDTH));
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function strings(value: unknown): value is string[] {
  return (
    Array.isArray(value) && value.every((item) => typeof item === "string")
  );
}

function nullableString(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function nonnegative(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function timestamp(value: unknown): value is number {
  return nonnegative(value) && Number.isInteger(value) && value <= 8.64e15;
}

function steps(value: unknown): value is Step[] {
  return (
    Array.isArray(value) &&
    value.every(
      (s) =>
        record(s) &&
        typeof s.id === "string" &&
        typeof s.label === "string" &&
        (s.state === "running" || s.state === "done" || s.state === "failed") &&
        nonnegative(s.secs) &&
        (s.note === undefined || typeof s.note === "string")
    )
  );
}

function sources(value: unknown): value is Record<string, NumberSource> {
  return (
    record(value) &&
    Object.entries(value).every(
      ([id, s]) =>
        record(s) &&
        s.id === id &&
        typeof s.measure === "string" &&
        typeof s.value === "string" &&
        nullableString(s.dataset) &&
        (s.cities === null || strings(s.cities)) &&
        nullableString(s.period) &&
        nullableString(s.filter) &&
        nullableString(s.groupedBy) &&
        (s.rows === null ||
          (nonnegative(s.rows) && Number.isSafeInteger(s.rows)))
    )
  );
}

function notes(value: unknown): value is Note[] {
  return (
    Array.isArray(value) &&
    value.every(
      (n) =>
        record(n) &&
        (n.tone === "info" || n.tone === "warn") &&
        typeof n.title === "string" &&
        typeof n.text === "string"
    )
  );
}

function figure(value: unknown): value is Figure | null {
  if (value === null) return true;
  if (!record(value) || typeof value.title !== "string") return false;
  if (value.kind === "table") {
    return (
      strings(value.columns) &&
      Array.isArray(value.rows) &&
      value.rows.every(
        (row) =>
          Array.isArray(row) &&
          row.every((cell) => nullableString(cell) || Number.isFinite(cell))
      )
    );
  }
  return (
    (value.kind === "bars" || value.kind === "lines") &&
    (value.highlight === undefined ||
      (value.kind === "bars" && Number.isSafeInteger(value.highlight))) &&
    strings(value.labels) &&
    Array.isArray(value.series) &&
    value.series.every(
      (series) =>
        record(series) &&
        typeof series.name === "string" &&
        Array.isArray(series.values) &&
        series.values.every((cell) => cell === null || Number.isFinite(cell))
    )
  );
}

function mapScope(value: unknown): value is MapScope | null {
  if (value === null) return true;
  if (
    !record(value) ||
    typeof value.label !== "string" ||
    !record(value.action)
  )
    return false;
  const { action, params, description } = value.action;
  return (
    (action === "flyTo" ||
      action === "highlight" ||
      action === "filter" ||
      action === "toggleLayer") &&
    record(params) &&
    (description === undefined || nullableString(description))
  );
}

function partialReason(value: unknown): value is PartialReason {
  return (
    value === "check_failed" ||
    value === "query_failed" ||
    value === "timeout" ||
    value === "connection_lost" ||
    value === "server_error"
  );
}

function readMessage(raw: unknown): ThreadMessage | null {
  if (!record(raw)) return null;
  const { id, role, text, at } = raw;
  if (
    typeof id !== "string" ||
    !id ||
    typeof text !== "string" ||
    !timestamp(at)
  )
    return null;
  if (role === "note" || role === "user") return { id, role, text, at };

  const {
    question,
    depth,
    state,
    secs,
    checked,
    figureOpen,
    figureAuto,
    stepsOpen,
    followUps,
    reason,
  } = raw;
  if (
    role !== "asst" ||
    typeof question !== "string" ||
    (depth !== "full" && depth !== "quick") ||
    (state !== "done" && state !== "partial" && state !== "stopped") ||
    !nonnegative(secs) ||
    typeof checked !== "boolean" ||
    typeof figureOpen !== "boolean" ||
    typeof figureAuto !== "boolean" ||
    typeof stepsOpen !== "boolean" ||
    !strings(followUps) ||
    !steps(raw.steps) ||
    !notes(raw.notes) ||
    !sources(raw.sources) ||
    !figure(raw.figure) ||
    !mapScope(raw.map)
  )
    return null;

  return {
    id,
    role,
    text,
    at,
    question,
    depth,
    state,
    secs,
    checked,
    figureOpen,
    figureAuto,
    stepsOpen,
    followUps,
    steps: raw.steps,
    notes: raw.notes,
    sources: raw.sources,
    figure: raw.figure,
    map: raw.map,
    ...(state === "partial" && partialReason(reason) ? { reason } : {}),
  };
}

function validLedger(value: unknown): value is MemoryLedger {
  return (
    record(value) &&
    nullableString(value.scope) &&
    strings(value.caveats) &&
    Array.isArray(value.facts) &&
    value.facts.every(
      (f) =>
        record(f) &&
        typeof f.label === "string" &&
        typeof f.where === "string" &&
        typeof f.when === "string" &&
        typeof f.value === "string" &&
        typeof f.messageId === "string" &&
        typeof f.sourceId === "string"
    )
  );
}

function readThread(
  raw: Record<string, unknown>,
  id: string,
  messageIds: Set<string>
): Thread | null {
  if (!Array.isArray(raw.messages)) return null;
  const messages: ThreadMessage[] = [];
  let memoryFrom = 0;
  const boundary = nonnegative(raw.memoryFrom) ? Math.trunc(raw.memoryFrom) : 0;
  raw.messages.forEach((value, index) => {
    const message = readMessage(value);
    if (!message || messageIds.has(message.id)) return;
    messageIds.add(message.id);
    messages.push(message);
    if (index < boundary) memoryFrom++;
  });

  // Rebuild only when data was lost. Otherwise preserve the reader's saved memory.
  const ledger =
    validLedger(raw.ledger) &&
    messages.length === raw.messages.length &&
    memoryFrom === raw.memoryFrom
      ? raw.ledger
      : rememberAll(
          emptyLedger(),
          messages
            .slice(memoryFrom)
            .filter(
              (m): m is AssistantMessage =>
                m.role === "asst" && m.state === "done"
            )
        );

  const createdAt = timestamp(raw.createdAt) ? raw.createdAt : 0;
  const firstQuestion = messages.find((m) => m.role === "user");
  return {
    id,
    conversationId:
      typeof raw.conversationId === "string" &&
      /^[a-f0-9]{32}$/.test(raw.conversationId)
        ? raw.conversationId
        : unassigned,
    title:
      typeof raw.title === "string" && raw.title.trim()
        ? raw.title
        : titleFrom(firstQuestion?.text ?? ""),
    messages,
    memoryFrom,
    ledger,
    createdAt,
    updatedAt: timestamp(raw.updatedAt)
      ? Math.max(createdAt, raw.updatedAt)
      : createdAt,
  };
}

export function parseThreads(raw: string | null): ThreadsState {
  let saved: unknown;
  try {
    saved = raw === null ? null : JSON.parse(raw);
  } catch {
    saved = null;
  }
  const data = record(saved) ? saved : {};
  const threads: Thread[] = [];
  const threadIds = new Set<string>();
  const conversationIds = new Set<string>();
  const messageIds = new Set<string>();
  if (Array.isArray(data.threads)) {
    for (const entry of data.threads) {
      if (
        !record(entry) ||
        typeof entry.id !== "string" ||
        !entry.id ||
        threadIds.has(entry.id)
      )
        continue;
      const thread = readThread(entry, entry.id, messageIds);
      if (!thread) continue;
      // Two chats must never send questions to the same server conversation.
      if (conversationIds.has(thread.conversationId))
        thread.conversationId = unassigned;
      conversationIds.add(thread.conversationId);
      threads.push(thread);
      threadIds.add(thread.id);
    }
  }
  if (!threads.length) threads.push(emptyThread("t0", unassigned, 0));
  return {
    threads,
    activeId:
      typeof data.activeId === "string" && threadIds.has(data.activeId)
        ? data.activeId
        : threads[0].id,
    depth: data.depth === "quick" ? "quick" : "full",
    panelOpen: typeof data.panelOpen === "boolean" ? data.panelOpen : true,
    panelWidth:
      typeof data.panelWidth === "number"
        ? panelWidth(data.panelWidth)
        : PANEL_DEFAULT_WIDTH,
  };
}

export function serializeThreads(state: ThreadsState): string {
  const threads = state.threads.map((thread) => {
    let memoryFrom = thread.memoryFrom;
    const messages = thread.messages.filter((message, index) => {
      if (message.role !== "asst" || message.state !== "running") return true;
      // Clearing memory can happen while a previous answer is still running.
      if (index < thread.memoryFrom) memoryFrom--;
      return false;
    });
    return { ...thread, messages, memoryFrom };
  });
  return JSON.stringify({ ...state, threads });
}
