import { afterEach, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import useWebsocketState from "../hooks/useWebsocketState";
import { initialWsState, wsState } from "../stores/websocketStore";
import { copyText } from "../utils/clipboard";

afterEach(() => {
  vi.unstubAllGlobals();
  wsState.set(initialWsState);
});

it("keeps the SSR snapshot stable after the socket connects", () => {
  function Status() {
    return createElement("span", null, useWebsocketState().isConnected ? "Connected" : "Reconnecting...");
  }
  const before = renderToString(createElement(Status));
  wsState.set({ ...initialWsState, isConnected: true });
  expect(renderToString(createElement(Status))).toBe(before);
  expect(wsState.get().isConnected).toBe(true);
});

it("does not request clipboard access when the document is unfocused", async () => {
  const writeText = vi.fn();
  vi.stubGlobal("document", { hasFocus: () => false });
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  expect(await copyText("test")).toBe(false);
  expect(writeText).not.toHaveBeenCalled();
});

it("handles clipboard denial without an unhandled rejection", async () => {
  vi.stubGlobal("document", { hasFocus: () => true });
  vi.stubGlobal("navigator", { clipboard: { writeText: vi.fn().mockRejectedValue(new Error("denied")) } });
  expect(await copyText("test")).toBe(false);
});

it("reports successful copying", async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("document", { hasFocus: () => true });
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  expect(await copyText("test")).toBe(true);
  expect(writeText).toHaveBeenCalledWith("test");
});
