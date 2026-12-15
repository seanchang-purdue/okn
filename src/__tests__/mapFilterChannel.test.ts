// The map filter panel on every engine. Only the legacy chat route answers a
// filter update; the analyst agent route refuses every frame that is not a chat
// turn. With the agent as the engine, Apply and Reset showed "only type='chat'
// is supported on this route" and the map did not change (review of
// 2026-12-15).
import { afterEach, describe, expect, it, vi } from "vitest";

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
  drop() {
    this.readyState = 3;
    this.onclose?.();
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
const CHICAGO = { city: "Chicago" };
const POINTS = {
  type: "FeatureCollection",
  features: [
    {
      type: "Feature",
      geometry: { type: "Point", coordinates: [-87.63, 41.88] },
      properties: {},
    },
  ],
};

const openPage = async (agentFlag: "true" | "false") => {
  FakeSocket.instances = [];
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_AGENT_ENABLED", agentFlag);
  vi.stubEnv("NEXT_PUBLIC_CHATBOT_URL", "ws://okn.example/api/v1/ws");
  vi.stubGlobal("WebSocket", FakeSocket);
  vi.stubGlobal("window", new EventTarget());
  const store = await import("../stores/websocketStore");
  FakeSocket.instances[0].open();
  return store;
};

const socketsTo = (url: string) =>
  FakeSocket.instances.filter((socket) => socket.url === url);

const filterFrames = (socket: FakeSocket) =>
  socket.sent
    .map((data) => JSON.parse(data))
    .filter((frame) => frame.type === "filter_update");

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("a map filter update with the analyst agent as the engine", () => {
  it("goes to the legacy chat route, never to the agent route", async () => {
    const { wsActions, wsState } = await openPage("true");
    const [agent] = socketsTo(AGENT_URL);

    wsActions.updateFilters(CHICAGO);

    expect(agent.sent).toEqual([]);
    const [filters] = socketsTo(CHAT_URL);
    expect(filters).toBeDefined();
    // Nothing can be sent on a socket that is still connecting.
    expect(filters.sent).toEqual([]);
    expect(wsState.get().mapLoading).toBe(true);

    filters.open();

    expect(filterFrames(filters)).toEqual([
      { type: "filter_update", isUser: true, content: JSON.stringify(CHICAGO) },
    ]);
    expect(agent.sent).toEqual([]);
    expect(wsState.get().currentFilters).toEqual(CHICAGO);
  });

  it("draws the points that come back and leaves the conversation alone", async () => {
    const { wsActions, wsState } = await openPage("true");
    wsActions.updateFilters(CHICAGO);
    const [filters] = socketsTo(CHAT_URL);
    filters.open();
    const before = wsState.get();

    filters.receive({
      type: "status",
      payload: { stage: "executing_query", message: "Applying your filters...", progress: 30 },
    });
    expect(wsState.get().mapLoading).toBe(true);
    expect(wsState.get().mapStatusMessage).toBe("Applying your filters...");
    // The chat status line belongs to the agent's turn, not to the map.
    expect(wsState.get().currentStatus).toBe(before.currentStatus);

    filters.receive({
      type: "response",
      payload: { task: "filter_update", sessionId: "s", data: POINTS },
    });
    filters.receive({
      type: "status",
      payload: { stage: "complete", message: "Filters applied!", progress: 100 },
    });

    const after = wsState.get();
    expect(after.geoJSONData).toEqual(POINTS);
    expect(after.mapLoading).toBe(false);
    expect(after.mapStatusMessage).toBe("");
    expect(after.error).toBe("");
    expect(after.messages).toBe(before.messages);
    expect(after.loading).toBe(before.loading);
    expect(after.isConnected).toBe(true);
    expect(after.remainingQuestions).toBe(before.remainingQuestions);
  });

  it("uses one filter connection for every later update", async () => {
    const { wsActions } = await openPage("true");
    wsActions.updateFilters(CHICAGO);
    const [filters] = socketsTo(CHAT_URL);
    filters.open();
    filters.receive({
      type: "response",
      payload: { task: "filter_update", sessionId: "s", data: POINTS },
    });

    wsActions.updateFilters({});

    expect(socketsTo(CHAT_URL)).toHaveLength(1);
    expect(filterFrames(filters).map((frame) => frame.content)).toEqual([
      JSON.stringify(CHICAGO),
      "{}",
    ]);
  });

  it("sends only the newest filters when two updates wait for the connection", async () => {
    const { wsActions } = await openPage("true");
    wsActions.updateFilters(CHICAGO);
    wsActions.updateFilters({ city: "Philadelphia" });
    const chatSockets = socketsTo(CHAT_URL);
    expect(chatSockets).toHaveLength(1);

    chatSockets[0].open();

    expect(filterFrames(chatSockets[0]).map((frame) => frame.content)).toEqual([
      JSON.stringify({ city: "Philadelphia" }),
    ]);
  });

  it("shows a failed update and stops the map spinner", async () => {
    const { wsActions, wsState } = await openPage("true");
    wsActions.updateFilters(CHICAGO);
    const [filters] = socketsTo(CHAT_URL);
    filters.open();

    filters.receive({
      type: "error",
      payload: { code: "FILTER_UPDATE_FAILED", message: "The query failed", retryable: true },
    });

    expect(wsState.get()).toMatchObject({
      error: "The query failed",
      errorCode: "FILTER_UPDATE_FAILED",
      retryable: true,
      mapLoading: false,
      mapStatusMessage: "",
      geoJSONData: null,
    });
  });

  it("does not send old filters after a connection that never opened", async () => {
    vi.useFakeTimers();
    const { wsActions, wsState } = await openPage("true");
    wsActions.updateFilters(CHICAGO);
    const [first] = socketsTo(CHAT_URL);

    first.drop();

    expect(wsState.get().mapLoading).toBe(false);
    expect(wsState.get().error).not.toBe("");
    // The manager reconnects by itself; the update the reader saw fail must
    // not then run without a new press of Apply.
    vi.advanceTimersByTime(60_000);
    const retried = socketsTo(CHAT_URL).at(-1)!;
    expect(retried).not.toBe(first);
    retried.open();
    expect(retried.sent).toEqual([]);
    expect(wsState.get().mapLoading).toBe(false);
  });

  it("works with the chat connection down", async () => {
    const { wsActions } = await openPage("true");
    const [agent] = socketsTo(AGENT_URL);
    agent.drop();

    wsActions.updateFilters(CHICAGO);
    const [filters] = socketsTo(CHAT_URL);
    filters.open();

    expect(filterFrames(filters)).toHaveLength(1);
  });

  it("keeps the map waiting when the chat turn fails or its connection drops", async () => {
    const { wsActions, wsState } = await openPage("true");
    const [agent] = socketsTo(AGENT_URL);
    wsActions.updateFilters(CHICAGO);
    const [filters] = socketsTo(CHAT_URL);
    filters.open();

    agent.receive({
      type: "error",
      payload: { code: "INTERNAL_ERROR", message: "The turn failed", retryable: false },
    });
    expect(wsState.get().error).toBe("The turn failed");
    expect(wsState.get().mapLoading).toBe(true);

    wsActions.clearError();
    agent.drop();
    // No chat turn was waiting, so the reader has nothing to retry.
    expect(wsState.get().error).toBe("");
    expect(wsState.get().mapLoading).toBe(true);

    filters.receive({
      type: "response",
      payload: { task: "filter_update", sessionId: "s", data: POINTS },
    });
    expect(wsState.get().geoJSONData).toEqual(POINTS);
    expect(wsState.get().mapLoading).toBe(false);
  });

  it("closes the filter connection when the reader changes to the legacy engine", async () => {
    const { wsActions } = await openPage("true");
    wsActions.updateFilters(CHICAGO);
    const [filters] = socketsTo(CHAT_URL);
    filters.open();

    wsActions.changeEndpoint("CHAT");

    expect(filters.readyState).toBe(3);
    const engine = socketsTo(CHAT_URL).at(-1)!;
    expect(engine).not.toBe(filters);
    engine.open();
    wsActions.updateFilters({});
    // One socket does both jobs on the legacy engine.
    expect(socketsTo(CHAT_URL)).toHaveLength(2);
    expect(filterFrames(engine)).toHaveLength(1);
  });
});

describe("a map filter update with the legacy engine", () => {
  it("stays on the one chat connection", async () => {
    const { wsActions, wsState } = await openPage("false");

    wsActions.updateFilters(CHICAGO);

    expect(FakeSocket.instances).toHaveLength(1);
    expect(filterFrames(FakeSocket.instances[0])).toEqual([
      { type: "filter_update", isUser: true, content: JSON.stringify(CHICAGO) },
    ]);
    expect(wsState.get().mapLoading).toBe(true);
  });
});
