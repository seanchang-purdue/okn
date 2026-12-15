import { expect, it } from "vitest";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import {
  columnLabel,
  formatValue,
  orderAnswerBlocks,
  statText,
} from "../utils/answerText";
import ReportRenderer from "../components/insight/ReportRenderer";
import StatBlock from "../components/blocks/StatBlock";
import TableBlock from "../components/blocks/TableBlock";
import MapActionBlock from "../components/blocks/MapActionBlock";
import type { InsightBlock } from "../types/insight";

const block = (id: string, type: string, data: unknown, extra: object = {}) =>
  ({ id, type, data, timestamp: 0, streaming: false, query: "q1", ...extra }) as InsightBlock;

it("writes a number the way the answer sentence writes it", () => {
  expect(formatValue(4512)).toBe("4512");
  expect(formatValue(2021.0)).toBe("2021");
  expect(formatValue(17031231200)).toBe("17031231200");
  expect(formatValue(23.4929078014184397)).toBe("23.49");
  expect(formatValue(24.5)).toBe("24.5");
  expect(formatValue(0.004567)).toBe("0.0046");
  expect(formatValue(-0.25)).toBe("-0.25");
  expect(formatValue(0)).toBe("0");
});

it("never shows a missing value as text like null, NaN or undefined", () => {
  for (const missing of [null, undefined, Number.NaN, Number.POSITIVE_INFINITY, ""]) {
    expect(formatValue(missing)).toBe("–");
  }
});

it("writes a stored timestamp as a date", () => {
  expect(formatValue("2022-06-01T00:00:00")).toBe("June 1, 2022");
  expect(formatValue("2022-06-01 00:00:00")).toBe("June 1, 2022");
  expect(formatValue("2010-01-01")).toBe("January 1, 2010");
  expect(formatValue("2025-09-19T13:45:10")).toBe("September 19, 2025, 13:45");
  expect(formatValue("2025-09-19T13:45:10.123+00:00")).toBe("September 19, 2025, 13:45");
});

it("writes a short date where space is tight", () => {
  expect(formatValue("2025-09-19T00:00:00", { compact: true })).toBe("Sep 19, 2025");
  expect(formatValue("2025-09-19T13:45:10", { compact: true })).toBe("Sep 19, 2025, 13:45");
  expect(formatValue(23.4929, { compact: true })).toBe("23.49");
  expect(formatValue("New York City", { compact: true })).toBe("New York City");
});

it("leaves other text as it is", () => {
  expect(formatValue("New York City")).toBe("New York City");
  expect(formatValue("2022-13-45")).toBe("2022-13-45");
  expect(formatValue("17031231200")).toBe("17031231200");
  expect(formatValue(true)).toBe("Yes");
});

it("turns a query column name into a heading", () => {
  expect(columnLabel("fatal_pct")).toBe("Fatal %");
  expect(columnLabel("incidents")).toBe("Incidents");
  expect(columnLabel("fatal_incidents")).toBe("Fatal incidents");
  expect(columnLabel("census_tract_id")).toBe("Census tract ID");
  expect(columnLabel("first_date")).toBe("First date");
  expect(columnLabel("avg_age")).toBe("Average age");
  expect(columnLabel("Share that were fatal")).toBe("Share that were fatal");
  expect(columnLabel("")).toBe("");
});

it("joins a stat value and its unit", () => {
  expect(statText(23.4929, "%")).toBe("23.49%");
  expect(statText(46, "incidents")).toBe("46 incidents");
  expect(statText(4512, null)).toBe("4512");
  expect(statText("Chicago", undefined)).toBe("Chicago");
  expect(statText(null, "%")).toBe("–");
});

it("puts the summary first, then the body, then follow-ups and caveats", () => {
  const arrival = [
    block("row", "row", { children: [] }),
    block("table", "table", { columns: [], rows: [] }),
    block("follow", "follow-up", { suggestions: [] }),
    block("analysis_caveats-1", "callout", { tone: "info", markdown: "" }),
    block("m1", "text", { markdown: "Summary." }, { summary: true }),
  ];
  expect(orderAnswerBlocks(arrival).map((b) => b.id)).toEqual([
    "m1", "row", "table", "follow", "analysis_caveats-1",
  ]);
});

it("orders each answer of a thread on its own", () => {
  const arrival = [
    block("t1", "table", {}, { query: "q1" }),
    block("c1", "callout", {}, { query: "q1", id: "analysis_caveats-a" }),
    block("s1", "text", { markdown: "one" }, { query: "q1", summary: true }),
    block("t2", "table", {}, { query: "q2" }),
    block("s2", "text", { markdown: "two" }, { query: "q2", summary: true }),
  ];
  expect(orderAnswerBlocks(arrival).map((b) => b.id)).toEqual([
    "s1", "t1", "analysis_caveats-a", "s2", "t2",
  ]);
});

it("keeps two answers apart when the same question is asked twice", () => {
  // Both answers carry the same query text, so the text cannot separate them.
  // An answer ends with its summary: the next block starts a new answer.
  const arrival = [
    block("t1", "table", {}),
    block("f1", "follow-up", {}),
    block("s1", "text", { markdown: "first" }, { summary: true }),
    block("t2", "table", {}),
    block("analysis_caveats-2", "callout", {}),
    block("s2", "text", { markdown: "second" }, { summary: true }),
  ];
  expect(orderAnswerBlocks(arrival).map((b) => b.id)).toEqual([
    "s1", "t1", "f1", "s2", "t2", "analysis_caveats-2",
  ]);
});

it("keeps a body paragraph where the answer put it", () => {
  const arrival = [
    block("t1", "table", {}),
    block("p1", "text", { markdown: "A note under the table." }),
  ];
  expect(orderAnswerBlocks(arrival).map((b) => b.id)).toEqual(["t1", "p1"]);
});

it("renders the summary above the figures", () => {
  const html = renderToString(
    createElement(ReportRenderer, {
      blocks: [
        block("s", "stat", { label: "Fatal share", value: 23.4929078, unit: "%" }),
        block("m1", "text", { markdown: "Chicago recorded 4512 incidents." }, { summary: true }),
      ],
      onSendMessage: () => undefined,
      disabled: false,
    })
  );
  expect(html.indexOf("Chicago recorded")).toBeGreaterThan(-1);
  expect(html.indexOf("Chicago recorded")).toBeLessThan(html.indexOf("Fatal share"));
});

it("renders a stat with its unit and without a long decimal", () => {
  const html = renderToString(
    createElement(StatBlock, {
      data: { label: "Fatal share", value: 23.4929078014184397, unit: "%", delta: null, deltaLabel: null } as never,
    })
  );
  expect(html).toContain("23.49%");
  expect(html).not.toContain("23.4929");
  expect(html).not.toContain("null");
});

it("renders a table with its caption, readable headings and readable cells", () => {
  const html = renderToString(
    createElement(TableBlock, {
      data: {
        caption: "Chicago shooting incidents by year",
        columns: ["year", "fatal_pct", "first_date", "mean_age"],
        rows: [[2021.0, 23.4929078, "2021-01-01T00:00:00", null]],
      },
    })
  );
  expect(html).toContain("Chicago shooting incidents by year");
  expect(html).toContain("Fatal %");
  expect(html).toContain("First date");
  expect(html).toContain("23.49");
  // Four columns must fit a 460 px panel: a table cell uses the short month name
  // and may wrap. Seen 2026-12-14: "September 19, 2025" pushed a column out of view.
  expect(html).toContain("Jan 1, 2021");
  expect(html).not.toContain("January");
  expect(html).toMatch(/<td[^>]*whitespace-normal/);
  expect(html).not.toMatch(/<td[^>]*whitespace-nowrap/);
  expect(html).toContain("–");
  expect(html).not.toContain("fatal_pct");
  expect(html).not.toContain("23.4929");
  expect(html).not.toContain("T00:00:00");
  expect(html).not.toMatch(/>Table</);
});

it("renders a map note that has no description", () => {
  const html = renderToString(
    createElement(MapActionBlock, {
      data: { action: "highlight", params: {}, description: undefined } as never,
    })
  );
  expect(html).toContain("Map updated");
  expect(html).not.toContain("undefined");
  expect(html).not.toContain("—");
});
