import { afterEach, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { parseDate } from "@internationalized/date";
import { useStore } from "@nanostores/react";
import usePersistedStore from "../hooks/usePersistedStore";
import useWebsocketState from "../hooks/useWebsocketState";
import { selectedCensusBlocks } from "../stores/censusStore";
import { dateRangeStore } from "../stores/filterStore";
import { initialWsState, wsState } from "../stores/websocketStore";
import { copyText } from "../utils/clipboard";

const NO_BLOCKS: string[] = [];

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

it("renders a persisted filter as the server did until hydration is done", () => {
  // Seen in the browser 2026-12-15: the scope line of the chat panel read
  // "Default date range" in the server HTML and "2023-2026" on the first client
  // render, because the date range comes from localStorage. React reported a
  // hydration mismatch and rebuilt the tree.
  function Scope() {
    const range = usePersistedStore(dateRangeStore, null);
    const blocks = usePersistedStore(selectedCensusBlocks, NO_BLOCKS);
    return createElement("span", null, range ? `${range.start.year}-${range.end.year}` : "Default date range", ` ${blocks.length}`);
  }
  // The same line read with the plain store hook, as the panel did before.
  function Plain() {
    const range = useStore(dateRangeStore);
    return createElement("span", null, range ? `${range.start.year}-${range.end.year}` : "Default date range");
  }
  const before = renderToString(createElement(Scope));
  const plainBefore = renderToString(createElement(Plain));
  expect(before).toContain("Default date range");
  dateRangeStore.set({ start: parseDate("2023-12-15"), end: parseDate("2026-12-15") });
  selectedCensusBlocks.set(["42101000100"]);
  try {
    expect(renderToString(createElement(Scope))).toBe(before);
    expect(renderToString(createElement(Plain))).not.toBe(plainBefore);
    expect(dateRangeStore.get()?.start.year).toBe(2023);
  } finally {
    dateRangeStore.set(null);
    selectedCensusBlocks.set([]);
  }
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
