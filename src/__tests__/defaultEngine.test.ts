// Which chat engine the page opens on. The page opened on the legacy engine
// ("OKN AI") even where the analyst agent was offered, so a first question went
// to the legacy engine unless the reader found the selector (seen in the
// browser, 2026-12-15).
import { afterEach, describe, expect, it, vi } from "vitest";

class FakeSocket {
  static OPEN = 1;
  static CONNECTING = 0;
  static instances: FakeSocket[] = [];
  readyState = 0;
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: ((event: unknown) => void) | null = null;
  constructor(public url: string) {
    FakeSocket.instances.push(this);
  }
  close() {
    this.readyState = 3;
  }
  send() {}
}

const openPage = async (agentFlag: string | undefined) => {
  FakeSocket.instances = [];
  vi.resetModules();
  if (agentFlag === undefined) {
    vi.stubEnv("NEXT_PUBLIC_AGENT_ENABLED", "");
  } else {
    vi.stubEnv("NEXT_PUBLIC_AGENT_ENABLED", agentFlag);
  }
  vi.stubEnv("NEXT_PUBLIC_CHATBOT_URL", "ws://okn.example/api/v1/ws");
  vi.stubGlobal("WebSocket", FakeSocket);
  // The store only connects in the browser.
  vi.stubGlobal("window", new EventTarget());
  const store = await import("../stores/websocketStore");
  const { DEFAULT_MODEL } = await import("../config/ws");
  return { store, DEFAULT_MODEL, sockets: FakeSocket.instances.map((socket) => socket.url) };
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("the engine the page opens on", () => {
  it("is the analyst agent where the agent is offered", async () => {
    const { store, DEFAULT_MODEL, sockets } = await openPage("true");

    expect(DEFAULT_MODEL).toBe("AGENT");
    expect(store.initialWsState.currentEndpoint).toBe("AGENT");
    expect(store.wsState.get().currentEndpoint).toBe("AGENT");
    // One socket, to the agent: no legacy connection is opened and dropped first.
    expect(sockets).toEqual(["ws://okn.example/api/v1/ws/agent"]);
  });

  it.each([["false"], [undefined], ["TRUE"]])(
    "stays the legacy engine where the agent is not offered (flag %s)",
    async (flag) => {
      // Without the flag the selector is hidden and the server may not mount
      // the agent route, so the page must not open on it.
      const { store, DEFAULT_MODEL, sockets } = await openPage(flag);

      expect(DEFAULT_MODEL).toBe("CHAT");
      expect(store.wsState.get().currentEndpoint).toBe("CHAT");
      expect(sockets).toEqual(["ws://okn.example/api/v1/ws/chat"]);
    }
  );
});
