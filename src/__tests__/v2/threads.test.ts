import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  NEW_THREAD_TITLE,
  PANEL_DEFAULT_WIDTH,
  PANEL_MAX_WIDTH,
  PANEL_MIN_WIDTH,
  THREADS_STORAGE_KEY,
  type AssistantMessage,
  type MemoryLedger,
  type NumberSource,
  type ThreadsState,
} from "../../v2/contracts";
import {
  addQuestion,
  clearMemory,
  deleteThread,
  estimateTokens,
  finishAssistant,
  newConversationId,
  newThread,
  parseThreads,
  patchAssistant,
  remember,
  runningMessage,
  serializeThreads,
  setDepth,
  setPanelOpen,
  setPanelWidth,
  switchThread,
  threadsStore,
  titleFrom,
  toggleFigure,
  toggleSteps,
} from "../../v2/threads/store";

const empty: MemoryLedger = { scope: null, facts: [], caveats: [] };
const source: NumberSource = {
  id: "count",
  value: "4,512",
  measure: "Incidents",
  dataset: "Incident records",
  cities: ["Chicago"],
  period: "2021",
  filter: null,
  groupedBy: null,
  rows: 2,
};
const answer: Partial<AssistantMessage> = {
  text: "There were [[count]] incidents.",
  sources: { count: source },
  checked: true,
  secs: 4,
  steps: [
    { id: "check", label: "Check", state: "done", secs: 1, note: "Passed" },
  ],
  notes: [
    { tone: "warn", title: "Incomplete year", text: "Missing a month." },
    { tone: "info", title: "About the data", text: "City totals." },
  ],
  map: {
    label: "Chicago · 2021",
    action: { action: "filter", params: { year: 2021 } },
  },
  figure: {
    kind: "bars",
    title: "Counts",
    labels: ["2021"],
    series: [{ name: "Incidents", values: [4512] }],
    highlight: 0,
  },
  figureAuto: true,
  figureOpen: true,
  followUps: ["Top 5 tracts"],
};
const first = () => threadsStore.get().threads[0];
const question =
  "How many shootings were recorded in Chicago in 2021, and what share were fatal?";

beforeEach(() => {
  threadsStore.set(parseThreads(null));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("starts with the same empty thread on both sides, restores once, and saves each change", async () => {
  const initial = threadsStore.get();
  expect(initial).toEqual({
    threads: [
      {
        id: "t0",
        title: NEW_THREAD_TITLE,
        conversationId: expect.stringMatching(/^[a-f0-9]{32}$/),
        messages: [],
        memoryFrom: 0,
        ledger: empty,
        createdAt: 0,
        updatedAt: 0,
      },
    ],
    activeId: "t0",
    depth: "full",
    panelOpen: true,
    panelWidth: PANEL_DEFAULT_WIDTH,
  });

  const { threadId, assistantId } = addQuestion(question, "full");
  patchAssistant(threadId, assistantId, answer);
  finishAssistant(threadId, assistantId, "done");
  setDepth("quick");
  setPanelOpen(false);
  setPanelWidth(520);
  const saved = threadsStore.get();
  const getItem = vi.fn(() => serializeThreads(saved));
  const setItem = vi.fn();
  vi.stubGlobal("localStorage", { getItem, setItem });
  vi.resetModules();
  const browser = await import("../../v2/threads/store");
  expect(browser.threadsStore.get()).toEqual(initial);
  expect(getItem).not.toHaveBeenCalled();
  expect(setItem).not.toHaveBeenCalled();
  browser.hydrateThreads();
  expect(getItem).toHaveBeenCalledWith(THREADS_STORAGE_KEY);
  expect(browser.threadsStore.get()).toEqual(saved);
  setItem.mockClear();
  const next = browser.addQuestion("More?", "quick");
  browser.hydrateThreads();
  expect(browser.runningMessage(browser.threadsStore.get())?.message.id).toBe(
    next.assistantId
  );
  expect(setItem).toHaveBeenCalledTimes(1);
  expect(setItem).toHaveBeenCalledWith(
    THREADS_STORAGE_KEY,
    serializeThreads(browser.threadsStore.get())
  );
  expect(parseThreads(setItem.mock.calls[0][1]).threads[0].messages).toEqual([
    ...first().messages,
    expect.objectContaining({ role: "user", text: "More?" }),
  ]);
  browser.finishAssistant(next.threadId, next.assistantId, "stopped");
  expect(setItem).toHaveBeenCalledTimes(2);
  expect(parseThreads(setItem.mock.calls[1][1])).toEqual(
    browser.threadsStore.get()
  );
});

it("keeps working when reads are blocked or writes exceed quota", async () => {
  const denied = vi.fn(() => {
    throw new Error("blocked");
  });
  vi.stubGlobal("localStorage", { getItem: denied, setItem: denied });
  vi.resetModules();
  const browser = await import("../../v2/threads/store");
  browser.hydrateThreads();
  const fresh = browser.threadsStore.get().threads[0];
  expect(fresh.conversationId).not.toBe(first().conversationId);
  browser.addQuestion("Still here?", "quick");
  expect(denied).toHaveBeenCalledTimes(2);
  expect(browser.threadsStore.get().threads[0].messages).toHaveLength(2);
});

it("keeps restored chats separate when saved conversation ids are missing or reused", async () => {
  const { threadId, assistantId } = addQuestion(question, "full");
  patchAssistant(threadId, assistantId, answer);
  finishAssistant(threadId, assistantId, "done");
  const saved = first();
  const other = {
    ...parseThreads(null).threads[0],
    id: "other",
    conversationId: saved.conversationId,
  };
  const raw = JSON.stringify({
    threads: [
      { ...saved, ledger: null },
      other,
      { ...other, id: "last", conversationId: "bad" },
    ],
  });
  vi.stubGlobal("localStorage", { getItem: () => raw, setItem: vi.fn() });
  vi.resetModules();
  const browser = await import("../../v2/threads/store");
  browser.hydrateThreads();
  const { threads } = browser.threadsStore.get();
  expect(threads[0]).toEqual(saved);
  expect(threads.map((t) => t.id)).toEqual([threadId, "other", "last"]);
  expect(new Set(threads.map((t) => t.conversationId)).size).toBe(3);
  for (const t of threads) expect(t.conversationId).toMatch(/^[a-f0-9]{32}$/);
});

it("draws 16 random bytes for each conversation, including a first question before hydration", () => {
  const random = vi.spyOn(crypto, "getRandomValues");
  const ids = [newConversationId(), newConversationId()];
  expect(random).toHaveBeenCalledTimes(2);
  expect(random.mock.calls[0][0]).toHaveLength(16);
  expect(ids[0]).not.toBe(ids[1]);
  for (const id of ids) expect(id).toMatch(/^[a-f0-9]{32}$/);
  const initial = first();
  addQuestion("First", "full");
  expect(first().conversationId).not.toBe(initial.conversationId);
});

it("trims the question, opens the panel, starts a complete message and titles only once", () => {
  expect(titleFrom(question)).toBe("Chicago · 2021");
  expect(titleFrom("  Top   5\ntracts ")).toBe("Top 5 tracts");
  expect(titleFrom("  ")).toBe(NEW_THREAD_TITLE);
  expect(titleFrom("x".repeat(100))).toMatch(/^x{1,47}…$/);
  setPanelOpen(false);
  const { threadId, userId, assistantId } = addQuestion(
    "  " + question + "  ",
    "quick"
  );
  expect(threadsStore.get()).toMatchObject({
    activeId: threadId,
    panelOpen: true,
    depth: "full",
  });
  expect(first().title).toBe(titleFrom(question));
  expect(first().messages).toEqual([
    { role: "user", id: userId, text: question, at: expect.any(Number) },
    {
      role: "asst",
      id: assistantId,
      question,
      depth: "quick",
      state: "running",
      at: expect.any(Number),
      steps: [],
      secs: 0,
      text: "",
      sources: {},
      checked: false,
      notes: [],
      figure: null,
      figureOpen: false,
      figureAuto: false,
      map: null,
      followUps: [],
      stepsOpen: false,
    },
  ]);
  finishAssistant(threadId, assistantId, "done");
  addQuestion("Other question", "full");
  expect(first().title).toBe("Chicago · 2021");
});

it("reuses an empty thread and selects a neighbour when deleting the active thread", () => {
  expect(newThread()).toBe("t0");
  expect(threadsStore.get().threads).toHaveLength(1);
  const a = addQuestion("First", "quick");
  finishAssistant(a.threadId, a.assistantId, "done");
  const b = newThread();
  expect(newThread()).toBe(b);
  const second = addQuestion("Second", "full");
  finishAssistant(b, second.assistantId, "stopped");
  const c = newThread();
  expect(threadsStore.get().threads.map((t) => t.id)).toEqual(["t0", b, c]);
  switchThread(b);
  expect(threadsStore.get().activeId).toBe(b);
  deleteThread(b);
  expect(threadsStore.get().activeId).toBe(c);
  deleteThread(c);
  expect(threadsStore.get().activeId).toBe("t0");
  const d = newThread();
  deleteThread("t0");
  expect(threadsStore.get().activeId).toBe(d);
  deleteThread(d);
  expect(threadsStore.get().threads).toHaveLength(1);
  expect(threadsStore.get().activeId).toBe(first().id);
  expect(first().id).not.toBe(d);
  expect(first()).toMatchObject({
    title: NEW_THREAD_TITLE,
    messages: [],
    ledger: empty,
  });
});

it("updates an answer by its thread even while viewing another, preserving the old snapshot", () => {
  const a = addQuestion("First", "quick");
  finishAssistant(a.threadId, a.assistantId, "done");
  const b = newThread();
  const { assistantId } = addQuestion("Second", "full");
  switchThread("t0");
  const before = threadsStore.get().threads[1];
  patchAssistant(b, assistantId, answer);
  patchAssistant(b, assistantId, (m) => ({ ...m, text: m.text + " More." }));
  toggleSteps(assistantId);
  toggleFigure(assistantId);
  expect(before.messages[1]).toMatchObject({ text: "", stepsOpen: false });
  expect(threadsStore.get().threads[1].updatedAt).toBeGreaterThan(
    before.updatedAt
  );
  expect(runningMessage(threadsStore.get())).toMatchObject({
    threadId: b,
    message: {
      id: assistantId,
      text: answer.text + " More.",
      stepsOpen: true,
      figureOpen: false,
    },
  });
  finishAssistant(b, assistantId, "done");
  expect(runningMessage(threadsStore.get())).toBeNull();
  expect(first().ledger).toEqual(empty);
  expect(threadsStore.get().threads[1].ledger.facts).toHaveLength(1);
});

it("ignores unknown ids and actions targeting user messages", () => {
  const { threadId, userId, assistantId } = addQuestion("Where?", "full");
  const snapshot = threadsStore.get();
  switchThread("missing");
  deleteThread("missing");
  clearMemory("missing");
  patchAssistant("missing", assistantId, answer);
  patchAssistant(threadId, "missing", answer);
  patchAssistant(threadId, userId, answer);
  finishAssistant(threadId, userId, "done");
  finishAssistant(threadId, "missing", "done");
  toggleSteps(userId);
  toggleFigure("missing");
  expect(threadsStore.get()).toBe(snapshot);
});

it("remembers each source once per measure, place and period, preserving order, scope and distinct warnings", () => {
  const { threadId, assistantId } = addQuestion(question, "full");
  patchAssistant(threadId, assistantId, answer);
  const message = runningMessage(threadsStore.get())!.message;
  const ledger = remember(empty, message);
  const fact = {
    label: "Incidents",
    where: "Chicago",
    when: "2021",
    value: "4,512",
    messageId: assistantId,
    sourceId: "count",
  };
  expect(ledger).toEqual({
    scope: "Chicago · 2021",
    facts: [fact],
    caveats: ["Incomplete year"],
  });
  const next = remember(ledger, {
    ...message,
    id: "new",
    map: null,
    sources: {
      elsewhere: {
        ...source,
        id: "elsewhere",
        cities: ["New York", "Chicago"],
      },
      updated: { ...source, id: "updated", value: "4,513" },
      later: { ...source, id: "later", period: "2022" },
      other: { ...source, id: "other", measure: "Fatal" },
      unknown: { ...source, id: "unknown", cities: null, period: null },
    },
    notes: [...message.notes, { tone: "warn", title: "Limited", text: "" }],
  });
  expect(next).toEqual({
    scope: ledger.scope,
    caveats: ["Incomplete year", "Limited"],
    facts: [
      { ...fact, value: "4,513", sourceId: "updated", messageId: "new" },
      {
        ...fact,
        where: "New York, Chicago",
        sourceId: "elsewhere",
        messageId: "new",
      },
      { ...fact, when: "2022", sourceId: "later", messageId: "new" },
      { ...fact, label: "Fatal", sourceId: "other", messageId: "new" },
      { ...fact, where: "", when: "", sourceId: "unknown", messageId: "new" },
    ],
  });
  expect(ledger.facts).toEqual([fact]);
  expect(ledger.caveats).toEqual(["Incomplete year"]);
  expect(first().ledger).toEqual(empty);
  finishAssistant(threadId, assistantId, "done");
  expect(first().ledger).toEqual(ledger);
});

it("only stores a reason for a partial answer and remembers neither partial nor stopped answers", () => {
  const { threadId, assistantId } = addQuestion("Why?", "quick");
  patchAssistant(threadId, assistantId, answer);
  finishAssistant(threadId, assistantId, "partial", "timeout");
  expect(first().messages[1]).toMatchObject({
    state: "partial",
    reason: "timeout",
  });
  expect(first().ledger).toEqual(empty);
  finishAssistant(threadId, assistantId, "stopped");
  expect(first().messages[1]).toMatchObject({ state: "stopped" });
  expect(first().messages[1]).not.toHaveProperty("reason");
  expect(first().ledger).toEqual(empty);
});

it("clears memory without erasing chat, even if an old answer finishes later", () => {
  const a = addQuestion(question, "full");
  patchAssistant(a.threadId, a.assistantId, answer);
  finishAssistant(a.threadId, a.assistantId, "done");
  const b = addQuestion("More?", "quick");
  patchAssistant(b.threadId, b.assistantId, answer);
  const old = first();
  clearMemory(a.threadId);
  expect(first().conversationId).not.toBe(old.conversationId);
  expect(first().memoryFrom).toBe(old.messages.length);
  expect(first().messages).toEqual([
    ...old.messages,
    expect.objectContaining({
      role: "note",
      text: "Memory cleared. The chat stays.",
    }),
  ]);
  expect(first().ledger).toEqual(empty);
  expect(
    parseThreads(serializeThreads(threadsStore.get())).threads[0].memoryFrom
  ).toBe(3);
  expect(runningMessage(threadsStore.get())?.message.id).toBe(b.assistantId);
  expect(first().memoryFrom).toBe(4);
  finishAssistant(b.threadId, b.assistantId, "done");
  expect(first().ledger).toEqual(empty);
  const c = addQuestion("Again?", "quick");
  patchAssistant(c.threadId, c.assistantId, answer);
  finishAssistant(c.threadId, c.assistantId, "done");
  expect(first().ledger.facts[0].messageId).toBe(c.assistantId);
});

it("estimates text, runs and source rows separately from memory", () => {
  expect(estimateTokens(first())).toEqual({ memory: 40, full: 0 });
  const { threadId, assistantId } = addQuestion("How?", "full");
  patchAssistant(threadId, assistantId, {
    ...answer,
    text: "123456",
    sources: {
      count: source,
      other: { ...source, id: "other", measure: "Share", rows: null },
    },
  });
  finishAssistant(threadId, assistantId, "done");
  expect(estimateTokens(first())).toEqual({
    memory: 40 + 56 + 20 + 20,
    full: 3 + 900 + 120 + 28 + 120,
  });
  patchAssistant(threadId, assistantId, { steps: [] });
  expect(estimateTokens(first()).full).toBe(3);
});

it("clamps width on resize and restore, and recovers settings independently", () => {
  for (const [px, expected] of [
    [-9, PANEL_MIN_WIDTH],
    [500, 500],
    [900, PANEL_MAX_WIDTH],
  ]) {
    setPanelWidth(px);
    expect(threadsStore.get().panelWidth).toBe(expected);
    const state = {
      ...threadsStore.get(),
      depth: "bad",
      panelOpen: 0,
      panelWidth: px,
      activeId: "missing",
    };
    expect(parseThreads(JSON.stringify(state))).toEqual(threadsStore.get());
  }
  setPanelWidth(NaN);
  expect(Number.isFinite(threadsStore.get().panelWidth)).toBe(true);
});

it("repairs malformed snapshots and keeps intact threads and messages", () => {
  for (const raw of [
    null,
    "{",
    "[]",
    "null",
    "5",
    "false",
    '"text"',
    '{"threads":[]}',
    '{"threads":[null,[],{},1]}',
    '{"threads":{"length":3}}',
  ]) {
    expect(parseThreads(raw)).toEqual(threadsStore.get());
  }
  const { threadId, assistantId } = addQuestion(question, "full");
  patchAssistant(threadId, assistantId, answer);
  finishAssistant(threadId, assistantId, "done");
  const good = first();
  const [user, message] = good.messages;
  const broken = {
    ...good,
    id: "bad",
    conversationId: "a".repeat(32),
    memoryFrom: 9,
    updatedAt: -3,
    ledger: { facts: [null], caveats: [123], scope: {} },
    messages: [
      null,
      0,
      { ...user, id: "x", text: {} },
      { ...message, id: "y", state: "running" },
      { role: "nope" },
      { ...user, id: "kept" },
      { ...user, id: "kept" },
    ],
  };
  const raw = JSON.stringify({
    ...threadsStore.get(),
    activeId: "absent",
    threads: [null, good, broken, good],
  });
  const restored = parseThreads(raw);
  expect(restored.activeId).toBe(good.id);
  expect(restored.threads).toHaveLength(2);
  expect(restored.threads[0]).toEqual(good);
  expect(restored.threads[1]).toMatchObject({
    messages: [{ ...user, id: "kept" }],
    ledger: empty,
    memoryFrom: 1,
  });
  expect(restored.threads[1].updatedAt).toBeGreaterThanOrEqual(good.createdAt);
  expect(parseThreads(raw)).toEqual(restored);
});

it("never returns corrupt nested answer data or unexpected query fields", () => {
  const { threadId, assistantId } = addQuestion(question, "full");
  patchAssistant(threadId, assistantId, answer);
  finishAssistant(threadId, assistantId, "done");
  const [user, message] = first().messages;
  for (const patch of [
    { state: "other" },
    { depth: 1 },
    { text: [] },
    { steps: [{ secs: -1 }] },
    { sources: { count: { ...source, cities: [0] } } },
    { map: { label: "a", action: { action: "other", params: {} } } },
    { notes: [null] },
    { followUps: [{}] },
    { figure: { ...answer.figure, series: [{ name: "X", values: ["3"] }] } },
    { figure: { kind: "table", title: "a", columns: ["x"], rows: [[{}]] } },
  ]) {
    const raw = JSON.stringify({
      threads: [{ ...first(), messages: [user, { ...message, ...patch }] }],
    });
    const parsed = parseThreads(raw).threads[0];
    expect(parsed.messages).toEqual([user]);
    expect(parsed.ledger).toEqual(empty);
  }
  const extra = JSON.stringify({
    threads: [
      {
        ...first(),
        messages: [
          user,
          { ...message, sql: "unexpected", query: "unexpected" },
        ],
      },
    ],
  });
  expect(parseThreads(extra).threads[0]).toEqual(first());
  expect(parseThreads(serializeThreads(threadsStore.get()))).toEqual(
    threadsStore.get()
  );
});

it("preserves tables, lines, null source details and partial reasons", () => {
  const a = addQuestion("Table", "quick");
  patchAssistant(a.threadId, a.assistantId, {
    sources: {
      count: {
        ...source,
        cities: null,
        period: null,
        dataset: null,
        rows: null,
      },
    },
    figure: {
      kind: "table",
      title: "Table",
      columns: ["A", "B", "C"],
      rows: [["value", 2, null]],
    },
  });
  finishAssistant(a.threadId, a.assistantId, "partial", "connection_lost");
  const b = addQuestion("Line", "quick");
  patchAssistant(b.threadId, b.assistantId, {
    figure: {
      kind: "lines",
      title: "Line",
      labels: ["A", "B"],
      series: [{ name: "Data", values: [null, 3] }],
    },
  });
  finishAssistant(b.threadId, b.assistantId, "done");
  expect(parseThreads(serializeThreads(threadsStore.get()))).toEqual(
    threadsStore.get()
  );
});

// Filter both sides of the memory boundary independently of the storage code.
function persisted(state: ThreadsState) {
  return {
    ...state,
    threads: state.threads.map((t) => {
      const kept = t.messages.flatMap((m, i) =>
        m.role === "asst" && m.state === "running" ? [] : [{ m, i }]
      );
      return {
        ...t,
        messages: kept.map(({ m }) => m),
        memoryFrom: kept.filter(({ i }) => i < t.memoryFrom).length,
      };
    }),
  };
}

it("maintains ids, timestamps, memory boundaries and round trips through 500 seeded actions", () => {
  let seed = 0x1a2b3c4d;
  function pick(n: number) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed / 2 ** 32) * n);
  }
  for (let i = 0; i < 500; i++) {
    const before = threadsStore.get();
    const target = before.threads[pick(before.threads.length)];
    const run = runningMessage(before);
    const actions = [
      () => newThread(),
      () => switchThread(target.id),
      () => deleteThread(target.id),
      () => setDepth(pick(2) ? "quick" : "full"),
      () => setPanelOpen(!!pick(2)),
      () => setPanelWidth(pick(1000)),
      () => clearMemory(target.id),
      () => addQuestion("Question " + i, before.depth),
      () => run && patchAssistant(run.threadId, run.message.id, answer),
      () => run && toggleSteps(run.message.id),
      () => run && toggleFigure(run.message.id),
      () => run && finishAssistant(run.threadId, run.message.id, "done"),
      () =>
        run &&
        finishAssistant(
          run.threadId,
          run.message.id,
          "partial",
          "query_failed"
        ),
      () => run && finishAssistant(run.threadId, run.message.id, "stopped"),
    ];
    actions[pick(actions.length)]();
    const state = threadsStore.get();
    const ids = state.threads.map((t) => t.id);
    expect(ids).toContain(state.activeId);
    expect(new Set(ids).size).toBe(ids.length);
    expect(state.panelWidth).toBeGreaterThanOrEqual(PANEL_MIN_WIDTH);
    expect(state.panelWidth).toBeLessThanOrEqual(PANEL_MAX_WIDTH);
    const messages = state.threads.flatMap((t) => t.messages.map((m) => m.id));
    expect(new Set(messages).size).toBe(messages.length);
    for (const t of state.threads) {
      expect(t.conversationId).toMatch(/^[a-f0-9]{32}$/);
      expect(t.updatedAt).toBeGreaterThanOrEqual(t.createdAt);
      const previous = before.threads.find((old) => old.id === t.id);
      if (previous && previous !== t)
        expect(t.updatedAt).toBeGreaterThan(previous.updatedAt);
      expect(t.memoryFrom).toBeGreaterThanOrEqual(0);
      expect(t.memoryFrom).toBeLessThanOrEqual(t.messages.length);
    }
    const expected = persisted(state);
    expect(parseThreads(serializeThreads(state))).toEqual(expected);
    expect(persisted(state)).toEqual(expected);
  }
});
