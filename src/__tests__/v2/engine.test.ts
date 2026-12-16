// The engine adapter end to end: a question in a thread, the frames of the
// socket, and the chat message they become. Only the WebSocket is faked.
//
// The first browser run of the new page showed an answer that was "done" and
// empty at once: sending a question updates two stores in turn, and the adapter
// read the state between the two updates (2026-12-15).
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AssistantMessage, ThreadMessage } from "../../v2/contracts";

class FakeSocket {
  static OPEN = 1;
  static CONNECTING = 0;
  static instances: FakeSocket[] = [];
  readyState = 0;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  constructor(public url: string) {
    FakeSocket.instances.push(this);
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  receive(frame: unknown) {
    this.onmessage?.({ data: JSON.stringify(frame) });
  }
  close() {
    this.readyState = 3;
  }
  send(data: string) {
    this.sent.push(data);
  }
}

const AGENT_URL = "ws://okn.example/api/v1/ws/agent";
const CHAT_URL = "ws://okn.example/api/v1/ws/chat";
const QUESTION = "How many shootings were recorded in Chicago in 2021?";

const event = (type: string, data: unknown) => ({
  type: "event",
  payload: { type, data },
  metadata: { timestamp: 1, sessionId: "s" },
});

// The agent's frames for one answer, in the order the server sends them.
const BLOCKS = event("block.emitted", {
  messageId: "srv1",
  blocks: [
    {
      id: "b1",
      type: "text",
      streaming: true,
      data: {
        markdown: "",
        citationBindings: {
          "{{shooting_count}}": {
            artifact_handle: "counts.arrow",
            cell: "row=0,col=shooting_incidents",
            value: 4512,
          },
        },
      },
    },
    {
      id: "c1",
      type: "callout",
      data: {
        tone: "warning",
        title: "2025 is a partial year",
        markdown: "Its records end in September.",
      },
    },
  ],
});
const DELTA = event("block.stream.delta", {
  blockId: "b1",
  delta: "Chicago recorded {{shooting_count}} shooting incidents in 2021.",
  isComplete: false,
});
const DELTA_END = event("block.stream.delta", {
  blockId: "b1",
  delta: "",
  isComplete: true,
});
const COMPLETED = event("response.completed", { messageId: "srv1" });

const openPage = async () => {
  FakeSocket.instances = [];
  vi.resetModules();
  vi.useFakeTimers();
  vi.stubEnv("NEXT_PUBLIC_AGENT_ENABLED", "true");
  vi.stubEnv("NEXT_PUBLIC_CHATBOT_URL", "ws://okn.example/api/v1/ws");
  vi.stubGlobal("WebSocket", FakeSocket);
  vi.stubGlobal("window", new EventTarget());
  const threads = await import("../../v2/threads/store");
  const engineModule = await import("../../v2/engine/engine");
  engineModule.startEngine();
  FakeSocket.instances[0].open();
  return { threads, ...engineModule };
};

const lastSocket = () => FakeSocket.instances.at(-1)!;
const chatFrames = (socket: FakeSocket) =>
  socket.sent.map((data) => JSON.parse(data)).filter((f) => f.type === "chat");

type Page = Awaited<ReturnType<typeof openPage>>;
const messages = (page: Page): ThreadMessage[] => {
  const state = page.threads.threadsStore.get();
  return state.threads.find((thread) => thread.id === state.activeId)!.messages;
};
const answer = (page: Page): AssistantMessage =>
  messages(page).filter((m): m is AssistantMessage => m.role === "asst").at(-1)!;

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("a question on the Full depth", () => {
  it("goes to the agent route once and stays running until the server ends it", async () => {
    const page = await openPage();
    const socket = lastSocket();
    expect(socket.url).toBe(AGENT_URL);

    page.engine.ask(QUESTION);

    expect(chatFrames(socket).map((frame) => frame.content)).toEqual([QUESTION]);
    expect(answer(page)).toMatchObject({ state: "running", depth: "full", text: "" });
    expect(page.threads.runningMessage(page.threads.threadsStore.get())).not.toBeNull();

    // A second question during the answer is not sent.
    page.engine.ask("Another question");
    expect(chatFrames(socket)).toHaveLength(1);
    expect(messages(page).filter((m) => m.role === "user")).toHaveLength(1);
  });

  it("shows the steps, the prose and the caveats while the answer is written", async () => {
    const page = await openPage();
    const socket = lastSocket();
    page.engine.ask(QUESTION);

    socket.receive(event("plan.started", { message: "planning" }));
    expect(answer(page).steps.map((step) => step.state)).toEqual(["running"]);

    socket.receive(BLOCKS);
    socket.receive(event("synthesis.started", { message: "synthesizing" }));
    socket.receive(DELTA);
    vi.advanceTimersByTime(500);

    const running = answer(page);
    expect(running.state).toBe("running");
    expect(running.steps.map((step) => step.state)).toEqual(["done", "running"]);
    expect(running.text).toContain("Chicago recorded");
    expect(running.notes.map((note) => note.title)).toEqual([
      "2025 is a partial year",
    ]);
  });

  it("counts the seconds of a running answer while the server is silent", async () => {
    const page = await openPage();
    const socket = lastSocket();
    page.engine.ask(QUESTION);
    socket.receive(event("plan.started", { message: "planning" }));
    expect(answer(page).secs).toBe(0);

    // The agent sends nothing for about 20 s while it works.
    vi.advanceTimersByTime(7_000);
    expect(answer(page)).toMatchObject({ state: "running", secs: 7 });
    vi.advanceTimersByTime(12_000);
    expect(answer(page)).toMatchObject({ state: "running", secs: 19 });
    // The steps are the server's; the clock adds none and closes none.
    expect(answer(page).steps.map((step) => step.state)).toEqual(["running"]);

    socket.receive(BLOCKS);
    socket.receive(event("synthesis.started", { message: "synthesizing" }));
    socket.receive(DELTA);
    socket.receive(DELTA_END);
    socket.receive(COMPLETED);
    vi.advanceTimersByTime(2_000);
    const done = answer(page);
    expect(done.state).toBe("done");
    // A finished answer keeps its time.
    vi.advanceTimersByTime(30_000);
    expect(answer(page).secs).toBe(done.secs);
  });

  it("stops counting when the reader stops the answer", async () => {
    const page = await openPage();
    page.engine.ask(QUESTION);
    lastSocket().receive(event("plan.started", { message: "planning" }));
    vi.advanceTimersByTime(3_000);
    page.engine.stop();
    const stopped = answer(page);
    expect(stopped).toMatchObject({ state: "stopped", secs: 3 });
    vi.advanceTimersByTime(30_000);
    expect(answer(page).secs).toBe(3);
  });

  it("shows the agent's work as steps in plain words, in the order of the frames", async () => {
    const page = await openPage();
    const socket = lastSocket();
    page.engine.ask(QUESTION);
    const labels = () => answer(page).steps.map((step) => step.label);
    const states = () => answer(page).steps.map((step) => step.state);

    socket.receive(event("plan.started", { message: "planning" }));
    expect(labels()).toEqual(["Planning the answer"]);
    vi.advanceTimersByTime(8_000);
    socket.receive(event("tool.started", { message: "finding_data" }));
    expect(labels()).toEqual(["Planning the answer", "Finding data"]);
    expect(states()).toEqual(["done", "running"]);
    expect(answer(page).steps[0].secs).toBe(8);
    socket.receive(event("tool.completed", { message: "reading_results" }));
    socket.receive(event("validation.started", { message: "checking" }));
    // The check sent the agent back for more data.
    socket.receive(event("tool.started", { message: "finding_data" }));
    socket.receive(event("tool.completed", { message: "reading_results" }));
    socket.receive(event("validation.started", { message: "checking" }));
    socket.receive(BLOCKS);
    socket.receive(event("synthesis.started", { message: "synthesizing" }));
    expect(labels()).toEqual([
      "Planning the answer",
      "Finding data",
      "Reading the results",
      "Checking the numbers",
      "Finding data",
      "Reading the results",
      "Checking the numbers",
      "Writing the answer",
    ]);
    expect(answer(page).state).toBe("running");

    socket.receive(DELTA);
    socket.receive(DELTA_END);
    socket.receive(COMPLETED);
    vi.advanceTimersByTime(2_000);
    expect(answer(page).state).toBe("done");
    expect(states().every((state) => state === "done")).toBe(true);
  });

  it("never shows the text of a step event, only the page's own label for it", async () => {
    const page = await openPage();
    const socket = lastSocket();
    page.engine.ask(QUESTION);
    const query = "SELECT * FROM analytics.vw_incidents";
    socket.receive(event("plan.started", { message: query }));
    socket.receive(event("tool.started", { message: query, subStep: query, query }));
    socket.receive(event("tool.completed", { message: query }));
    socket.receive(event("validation.started", { message: query }));
    expect(JSON.stringify(answer(page).steps)).not.toContain("SELECT");
    expect(answer(page).steps.map((step) => step.label)).toEqual([
      "Planning the answer",
      "Finding data",
      "Reading the results",
      "Checking the numbers",
    ]);
  });

  it("finishes as a checked answer with its number as a chip", async () => {
    const page = await openPage();
    const socket = lastSocket();
    page.engine.ask(QUESTION);
    socket.receive(event("plan.started", { message: "planning" }));
    socket.receive(BLOCKS);
    socket.receive(DELTA);
    socket.receive(DELTA_END);
    socket.receive(COMPLETED);
    vi.advanceTimersByTime(2_000);

    const done = answer(page);
    expect(done.state).toBe("done");
    expect(done.checked).toBe(true);
    const ids = Object.keys(done.sources);
    expect(ids).toHaveLength(1);
    expect(done.text).toBe(
      `Chicago recorded [[${ids[0]}]] shooting incidents in 2021.`
    );
    // The site's display rule writes a count as the server does, with no
    // thousands separator (src/__tests__/answerText.test.ts).
    expect(done.sources[ids[0]].value).toBe("4512");
    expect(done.steps.every((step) => step.state === "done")).toBe(true);
    // The thread remembers the number and the caveat.
    const state = page.threads.threadsStore.get();
    const thread = state.threads.find((t) => t.id === state.activeId)!;
    expect(thread.ledger.facts.map((fact) => fact.value)).toEqual(["4512"]);
    expect(thread.ledger.caveats).toEqual(["2025 is a partial year"]);
    // The next question can go out.
    page.engine.ask("And in 2022?");
    expect(chatFrames(socket)).toHaveLength(2);
  });

  it("finishes as a partial answer when the server reports an error", async () => {
    const page = await openPage();
    const socket = lastSocket();
    page.engine.ask(QUESTION);
    socket.receive(event("plan.started", { message: "planning" }));
    socket.receive({
      type: "error",
      payload: {
        code: "PROCESSING_ERROR",
        message: "the agent could not complete this question",
        retryable: true,
      },
    });

    const failed = answer(page);
    expect(failed.state).toBe("partial");
    expect(failed.reason).toBeDefined();
    expect(failed.checked).toBe(false);
    expect(failed.steps.at(-1)?.state).toBe("failed");
    expect(page.threads.runningMessage(page.threads.threadsStore.get())).toBeNull();
  });

  it("shows a degraded answer as partial, never as checked", async () => {
    // What the production server sent for the first real question on the new
    // page: a partial-results status, a short report, and a normal completion.
    const page = await openPage();
    const socket = lastSocket();
    page.engine.ask(QUESTION);
    socket.receive(event("plan.started", { message: "planning" }));
    socket.receive({
      type: "status",
      payload: {
        stage: "processing_results",
        message: "Finishing with partial results (validation_failed)",
      },
    });
    socket.receive(
      event("block.emitted", {
        messageId: "srv1",
        blocks: [
          {
            id: "b1",
            type: "text",
            data: { markdown: "I could not fully finish this turn." },
          },
        ],
      })
    );
    socket.receive(COMPLETED);
    vi.advanceTimersByTime(2_000);

    const partial = answer(page);
    expect(partial).toMatchObject({
      state: "partial",
      reason: "check_failed",
      checked: false,
      followUps: [],
    });
    const state = page.threads.threadsStore.get();
    expect(state.threads[0].ledger.facts).toEqual([]);
  });

  it("never calls an answer checked after the server's check rejected it", async () => {
    const page = await openPage();
    const socket = lastSocket();
    page.engine.ask(QUESTION);
    socket.receive(event("validation.failed", { message: "check failed" }));
    socket.receive(BLOCKS);
    socket.receive(DELTA);
    socket.receive(DELTA_END);
    socket.receive(COMPLETED);
    vi.advanceTimersByTime(2_000);

    expect(answer(page)).toMatchObject({ state: "done", checked: false });
  });
});

describe("stopping and changing the conversation", () => {
  it("stops an answer, keeps what was written and opens a new connection", async () => {
    const page = await openPage();
    const first = lastSocket();
    page.engine.ask(QUESTION);
    first.receive(BLOCKS);
    first.receive(DELTA);
    vi.advanceTimersByTime(500);

    page.engine.stop();

    expect(answer(page).state).toBe("stopped");
    expect(answer(page).text).toContain("Chicago recorded");
    expect(first.readyState).toBe(3);
    const second = lastSocket();
    expect(second).not.toBe(first);
    // A late frame of the old answer changes nothing.
    first.receive(COMPLETED);
    expect(answer(page).state).toBe("stopped");
    // The next question goes out on the new connection once it is open.
    page.engine.ask("And in 2022?");
    expect(chatFrames(second)).toEqual([]);
    second.open();
    expect(chatFrames(second).map((frame) => frame.content)).toEqual([
      "And in 2022?",
    ]);
  });

  it("sends a Quick question to the legacy route, after that connection opens", async () => {
    const page = await openPage();
    const agent = lastSocket();

    page.engine.ask(QUESTION, { depth: "quick" });

    expect(chatFrames(agent)).toEqual([]);
    const legacy = lastSocket();
    expect(legacy.url).toBe(CHAT_URL);
    expect(answer(page)).toMatchObject({ state: "running", depth: "quick" });
    legacy.open();
    expect(chatFrames(legacy).map((frame) => frame.content)).toEqual([QUESTION]);

    legacy.receive({
      type: "stream",
      payload: { task: "chat", chunk: "About 4,500.", messageId: "l1", isComplete: false, sessionId: "s" },
    });
    legacy.receive({
      type: "stream",
      payload: { task: "chat", chunk: "", messageId: "l1", isComplete: true, sessionId: "s" },
    });
    legacy.receive({
      type: "response",
      payload: { task: "chat", sessionId: "s", message: { id: "l1", type: "assistant", content: "", timestamp: 1 } },
    });
    legacy.receive({
      type: "status",
      payload: { stage: "complete", message: "Done!", progress: 100 },
    });
    vi.advanceTimersByTime(2_000);

    expect(answer(page)).toMatchObject({
      state: "done",
      checked: false,
      text: "About 4,500.",
    });
  });

  it("says in the thread that the assistant forgot, when a finished thread gets a new connection", async () => {
    const page = await openPage();
    const socket = lastSocket();
    page.engine.ask(QUESTION);
    socket.receive(BLOCKS);
    socket.receive(DELTA);
    socket.receive(DELTA_END);
    socket.receive(COMPLETED);
    vi.advanceTimersByTime(2_000);
    const firstThread = page.threads.threadsStore.get().activeId;

    page.threads.newThread();
    page.activateThread();
    // A new thread has nothing to forget.
    expect(messages(page)).toEqual([]);

    page.threads.switchThread(firstThread);
    page.activateThread();

    expect(messages(page).at(-1)).toMatchObject({
      role: "note",
      text: page.RESTART_NOTE,
    });
    const state = page.threads.threadsStore.get();
    expect(state.threads.find((t) => t.id === firstThread)!.ledger.facts).toEqual([]);
    // Said once: opening the thread again adds no second note.
    page.activateThread();
    expect(messages(page).filter((m) => m.role === "note")).toHaveLength(1);
  });
});

// The first review found that the adapter took "the store is not loading" as
// "the answer is over". The store clears that flag before it writes a reply,
// and a late status of the answer before could clear it too. The adapter now
// ends an answer only on the last frame of the turn: a complete status or an
// error.
describe("the end of an answer on the Quick depth", () => {
  const stream = (chunk: string, isComplete = false) => ({
    type: "stream",
    payload: { task: "chat", chunk, messageId: "l1", isComplete, sessionId: "s" },
  });
  const complete = {
    type: "status",
    payload: { stage: "complete", message: "Done!", progress: 100 },
  };
  const quickPage = async () => {
    const page = await openPage();
    page.engine.ask(QUESTION, { depth: "quick" });
    const legacy = lastSocket();
    legacy.open();
    return { page, legacy };
  };

  it("keeps the follow-up questions of the server's last response", async () => {
    const { page, legacy } = await quickPage();
    legacy.receive(stream("About 4,500."));
    legacy.receive(stream("", true));
    legacy.receive({
      type: "response",
      payload: {
        task: "chat",
        sessionId: "s",
        messageId: "l1",
        quick_actions: [
          { label: "By year", query: "Show it by year" },
          { label: "Fatal share", query: "What share were fatal?" },
        ],
      },
    });
    // The reply is written, but the turn is not over before its last frame.
    expect(answer(page).state).toBe("running");
    legacy.receive(complete);

    expect(answer(page)).toMatchObject({
      state: "done",
      text: "About 4,500.",
      followUps: ["Show it by year", "What share were fatal?"],
    });
  });

  it("draws the table of a Quick answer as its figure, not as lines of text", async () => {
    // What the legacy route streamed in production on 2026-12-15, in two chunks.
    const { page, legacy } = await quickPage();
    legacy.receive(
      stream("| Rank | City | Incidents |\n|---:|---|---:|\n| 1 | Chicago | 31,790 |\n")
    );
    legacy.receive(
      stream("| 2 | Philadelphia | 15,328 |\n\nCincinnati has records for **2023 only**.")
    );
    legacy.receive(stream("", true));
    legacy.receive(complete);

    expect(answer(page)).toMatchObject({
      state: "done",
      checked: false,
      text: "Cincinnati has records for **2023 only**.",
      figure: {
        kind: "table",
        title: "",
        columns: ["Rank", "City", "Incidents"],
        rows: [
          ["1", "Chicago", "31,790"],
          ["2", "Philadelphia", "15,328"],
        ],
      },
      figureOpen: true,
      figureAuto: true,
    });
  });

  it("shows a reply that arrives only in the response, with no stream", async () => {
    const { page, legacy } = await quickPage();
    legacy.receive({
      type: "response",
      payload: {
        task: "chat",
        sessionId: "s",
        message: { id: "l1", type: "assistant", content: "Chicago had 4512.", timestamp: 1 },
      },
    });
    legacy.receive(complete);

    expect(answer(page)).toMatchObject({ state: "done", text: "Chicago had 4512." });
  });

  it("shows the server's clarifying question as the answer", async () => {
    const { page, legacy } = await quickPage();
    legacy.receive({
      type: "status",
      payload: { stage: "needs_clarification", message: "Which city do you mean?", progress: 100 },
    });
    expect(answer(page).state).toBe("running");
    legacy.receive({
      type: "response",
      payload: {
        task: "chat",
        sessionId: "s",
        message: { id: "c1", type: "assistant", content: "Which city do you mean?", timestamp: 1 },
        quick_actions: [{ label: "Chicago", query: "Chicago" }],
      },
    });
    legacy.receive(complete);

    expect(answer(page)).toMatchObject({
      state: "done",
      checked: false,
      text: "Which city do you mean?",
      followUps: ["Chicago"],
    });
  });

  it("does not end the next answer with a late signal of the answer before", async () => {
    const { page, legacy } = await quickPage();
    legacy.receive(stream("First answer."));
    legacy.receive(stream("", true));
    legacy.receive(complete);
    expect(answer(page)).toMatchObject({ state: "done", text: "First answer." });

    vi.advanceTimersByTime(300);
    page.engine.ask("And in 2022?", { depth: "quick" });
    expect(chatFrames(legacy)).toHaveLength(2);
    vi.advanceTimersByTime(5_000);
    expect(answer(page)).toMatchObject({ state: "running", question: "And in 2022?" });

    legacy.receive({
      type: "stream",
      payload: { task: "chat", chunk: "Second answer.", messageId: "l2", isComplete: false, sessionId: "s" },
    });
    legacy.receive({
      type: "stream",
      payload: { task: "chat", chunk: "", messageId: "l2", isComplete: true, sessionId: "s" },
    });
    legacy.receive(complete);
    expect(answer(page)).toMatchObject({ state: "done", text: "Second answer." });
  });
});

describe("a connection that the reader did not change", () => {
  const finishOne = (page: Page, socket: FakeSocket) => {
    page.engine.ask(QUESTION);
    socket.receive(BLOCKS);
    socket.receive(DELTA);
    socket.receive(DELTA_END);
    socket.receive(COMPLETED);
    vi.advanceTimersByTime(2_000);
  };
  const drop = (socket: FakeSocket) => {
    socket.readyState = 3;
    socket.onclose?.();
  };

  it("says that the assistant forgot when the socket drops and comes back", async () => {
    const page = await openPage();
    const first = lastSocket();
    finishOne(page, first);

    drop(first);
    vi.advanceTimersByTime(60_000);
    const second = lastSocket();
    expect(second).not.toBe(first);
    second.open();

    expect(messages(page).at(-1)).toMatchObject({ role: "note", text: page.RESTART_NOTE });
    const state = page.threads.threadsStore.get();
    expect(state.threads[0].ledger.facts).toEqual([]);
    // Said once for one new connection.
    expect(messages(page).filter((m) => m.role === "note")).toHaveLength(1);
  });

  it("puts that note above a question asked while the socket is down", async () => {
    const page = await openPage();
    const first = lastSocket();
    finishOne(page, first);
    drop(first);

    page.engine.ask("And in 2022?");

    const roles = messages(page).map((m) => m.role);
    expect(roles.slice(-3)).toEqual(["note", "user", "asst"]);
    vi.advanceTimersByTime(60_000);
    const second = lastSocket();
    second.open();
    expect(chatFrames(second).map((frame) => frame.content)).toEqual(["And in 2022?"]);
    expect(messages(page).filter((m) => m.role === "note")).toHaveLength(1);
  });

  it("names a lost connection as the reason of a partial answer", async () => {
    const page = await openPage();
    const socket = lastSocket();
    page.engine.ask(QUESTION);
    socket.receive(event("plan.started", { message: "planning" }));

    drop(socket);

    expect(answer(page)).toMatchObject({
      state: "partial",
      reason: "connection_lost",
      checked: false,
    });
  });

  it("does not copy the server's error text into the answer", async () => {
    const page = await openPage();
    const socket = lastSocket();
    page.engine.ask(QUESTION);
    socket.receive({
      type: "error",
      payload: { code: "SQL_EXECUTION_FAILED", message: "SELECT * FROM incidents failed", retryable: true },
    });

    expect(answer(page)).toMatchObject({ state: "partial", reason: "query_failed" });
    expect(JSON.stringify(answer(page))).not.toContain("SELECT");
  });
});

// Two cases from the re-review of the end rule.
describe("an answer that cannot get its last frame, and a question back", () => {
  it("ends as a lost connection when the socket closes after the reply and before the last frame", async () => {
    // The store stops loading on the reply, so its own close handler reports
    // no loss here. Without this the answer stayed running until Stop.
    const page = await openPage();
    page.engine.ask(QUESTION, { depth: "quick" });
    const legacy = lastSocket();
    legacy.open();
    legacy.receive({
      type: "stream",
      payload: { task: "chat", chunk: "About 4,500.", messageId: "l1", isComplete: false, sessionId: "s" },
    });
    legacy.receive({
      type: "stream",
      payload: { task: "chat", chunk: "", messageId: "l1", isComplete: true, sessionId: "s" },
    });
    legacy.receive({
      type: "response",
      payload: { task: "chat", sessionId: "s", messageId: "l1" },
    });
    expect(answer(page).state).toBe("running");

    legacy.readyState = 3;
    legacy.onclose?.();

    expect(answer(page)).toMatchObject({
      state: "partial",
      reason: "connection_lost",
      text: "About 4,500.",
    });
    expect(page.threads.runningMessage(page.threads.threadsStore.get())).toBeNull();
  });

  it("does not call the agent's clarifying question a checked answer", async () => {
    const page = await openPage();
    const socket = lastSocket();
    page.engine.ask("How many?");
    socket.receive(event("plan.started", { message: "planning" }));
    socket.receive(
      event("block.emitted", {
        messageId: "srv1",
        blocks: [{ id: "b1", type: "text", data: { markdown: "Which city do you mean?" } }],
      })
    );
    socket.receive(
      event("response.completed", { messageId: "srv1", clarification: true })
    );
    vi.advanceTimersByTime(2_000);

    expect(answer(page)).toMatchObject({
      state: "done",
      checked: false,
      text: "Which city do you mean?",
    });
  });
});

// The adversary pass: "checked" was decided from side signals. The agent's
// completion frame is the server's own statement about the answer, and for
// some degraded answers it is the only one. The rule is now positive: an
// answer is checked only when that frame says it is clean.
describe("what the agent's completion says about an answer", () => {
  const finish = async (completion: Record<string, unknown>) => {
    const page = await openPage();
    const socket = lastSocket();
    page.engine.ask(QUESTION);
    socket.receive(event("plan.started", { message: "planning" }));
    socket.receive(BLOCKS);
    socket.receive(DELTA);
    socket.receive(DELTA_END);
    socket.receive(event("response.completed", { messageId: "srv1", ...completion }));
    vi.advanceTimersByTime(2_000);
    return page;
  };

  it("shows an answer the server degraded only in its completion as partial", async () => {
    // The server withheld the narrative for an uncited number and sent no
    // partial-results status first.
    const page = await finish({
      degraded: true,
      degraded_reason: "synthesis_digits",
      digit_problems: ["bare digit"],
    });
    expect(answer(page)).toMatchObject({
      state: "partial",
      reason: "check_failed",
      checked: false,
    });
    const state = page.threads.threadsStore.get();
    expect(state.threads[0].ledger.facts).toEqual([]);
  });

  it.each([
    ["citation_problems"],
    ["block_problems"],
    ["digit_problems"],
    ["validation_problems"],
  ])("does not call an answer with %s checked", async (list) => {
    const page = await finish({ degraded: false, [list]: ["a problem"] });
    expect(answer(page)).toMatchObject({ state: "done", checked: false });
  });

  it("calls a clean answer checked", async () => {
    const page = await finish({
      degraded: false,
      citation_problems: [],
      block_problems: [],
      digit_problems: [],
    });
    expect(answer(page)).toMatchObject({ state: "done", checked: true });
  });

  it("does not carry one answer's completion to the next answer", async () => {
    const page = await finish({ degraded: false });
    expect(answer(page).checked).toBe(true);
    const socket = lastSocket();
    page.engine.ask("And in 2022?");
    socket.receive(event("plan.started", { message: "planning" }));
    // This turn ends with no completion frame at all.
    socket.receive({ type: "status", payload: { stage: "complete", message: "Done" } });

    expect(answer(page)).toMatchObject({ state: "done", checked: false });
  });
});

describe("a reply the page cannot read", () => {
  it("ends the answer and keeps the page working", async () => {
    // One malformed block made the adapter throw inside a store listener;
    // after that no store on the page told its listeners anything.
    const page = await openPage();
    const socket = lastSocket();
    page.engine.ask(QUESTION);
    socket.receive(
      event("block.emitted", {
        messageId: "srv1",
        blocks: [{ id: "t1", type: "table", data: { columns: ["a"], rows: [null] } }],
      })
    );
    socket.receive(COMPLETED);
    vi.advanceTimersByTime(2_000);

    expect(answer(page).state).not.toBe("running");
    expect(answer(page).checked).toBe(false);
    let told = 0;
    const off = page.threads.threadsStore.listen(() => {
      told += 1;
    });
    expect(() => page.engine.stop()).not.toThrow();
    page.engine.ask("And in 2022?");
    off();
    expect(told).toBeGreaterThan(0);
    expect(chatFrames(socket).map((frame) => frame.content)).toEqual([
      QUESTION,
      "And in 2022?",
    ]);
  });

  it("treats an error frame with a code and no text as an error", async () => {
    const page = await openPage();
    const socket = lastSocket();
    page.engine.ask(QUESTION);
    socket.receive({ type: "error", payload: { code: "PROCESSING_ERROR" } });

    expect(answer(page)).toMatchObject({ state: "partial", checked: false });
  });
});
