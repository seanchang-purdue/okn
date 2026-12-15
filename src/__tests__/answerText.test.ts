import { readFileSync } from "node:fs";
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

it("rounds half up on the written decimal, as the backend does", () => {
  // Number.toFixed rounds the binary value: (2.675).toFixed(2) is "2.67". The backend
  // rounds the decimal text half up (okn-chatbot display_value), so a stat and the
  // sentence above it would show two different figures. Found in review 2026-12-14.
  const cases: Array<[number, string]> = [
    [1.005, "1.01"], [2.675, "2.68"], [23.485, "23.49"], [0.145, "0.15"], [0.995, "1"],
    [30.145, "30.15"], [-1.005, "-1.01"], [0.999, "1"], [99.999, "100"], [0.0995, "0.1"],
    [-0.004567, "-0.0046"], [1234.5, "1234.5"], [1e21, "1000000000000000000000"],
    [1e-21, "0.000000000000000000001"], [1.5e-7, "0.00000015"], [123456789.125, "123456789.13"],
  ];
  for (const [value, text] of cases) expect(formatValue(value), String(value)).toBe(text);
  expect(formatValue(-0)).toBe("0");
});

it("writes 300 random numbers exactly as the backend writes them", () => {
  // displayValueCases.json holds [number, text] pairs. The text is the output of the
  // backend's display_value (okn-chatbot okn/agent/report.py) for that number. A
  // one-off run on 20,000 pairs showed no difference (2026-12-15).
  const cases = JSON.parse(
    readFileSync(new URL("./displayValueCases.json", import.meta.url), "utf8")
  ) as Array<[number, string]>;
  expect(cases.length).toBe(300);
  const different = cases.filter(([value, text]) => formatValue(value) !== text);
  expect(different).toEqual([]);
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
  // Not midnight: the backend shows the time when any of hour, minute, second is set.
  expect(formatValue("2022-06-01T00:30:00")).toBe("June 1, 2022, 00:30");
  expect(formatValue("2022-06-01T00:00:30")).toBe("June 1, 2022, 00:00");
});

it("leaves a string that only looks like a date", () => {
  for (const text of ["2022-02-30", "2023-02-29", "2022-06-31", "2022-06-01T24:00:00", "2022-06-01T12:60:00",
                      "2022-00-10", "2022-06-01T12:00:61"]) {
    expect(formatValue(text)).toBe(text);
  }
  expect(formatValue("2024-02-29")).toBe("February 29, 2024");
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
  // Both answers carry the same query text, and the summary can be the first block
  // of an answer (it fills the placeholder) or the last (it is appended after the
  // structure). Only the turn that the store stamps on each block separates them.
  const firstThenLast = [
    block("s1", "text", { markdown: "first" }, { summary: true, turn: 1 }),
    block("t1", "table", {}, { turn: 1 }),
    block("f1", "follow-up", {}, { turn: 1 }),
    block("t2", "table", {}, { turn: 2 }),
    block("analysis_caveats-2", "callout", {}, { turn: 2 }),
    block("s2", "text", { markdown: "second" }, { summary: true, turn: 2 }),
  ];
  expect(orderAnswerBlocks(firstThenLast).map((b) => b.id)).toEqual([
    "s1", "t1", "f1", "s2", "t2", "analysis_caveats-2",
  ]);
  const bothFirst = [
    block("s1", "text", {}, { summary: true, turn: 1 }),
    block("r1", "row", {}, { turn: 1 }),
    block("f1", "follow-up", {}, { turn: 1 }),
    block("s2", "text", {}, { summary: true, turn: 2 }),
    block("r2", "row", {}, { turn: 2 }),
    block("f2", "follow-up", {}, { turn: 2 }),
  ];
  expect(orderAnswerBlocks(bothFirst).map((b) => b.id)).toEqual(["s1", "r1", "f1", "s2", "r2", "f2"]);
});

it("keeps a chart that follows a summary with its own answer", () => {
  const arrival = [
    block("s1", "text", {}, { summary: true, turn: 1 }),
    block("c1", "chart", {}, { turn: 1 }),
    block("s2", "text", {}, { summary: true, turn: 2 }),
    block("c2", "chart", {}, { turn: 2 }),
  ];
  expect(orderAnswerBlocks(arrival).map((b) => b.id)).toEqual(["s1", "c1", "s2", "c2"]);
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
  expect(html).not.toContain("–"); // a stat with no delta shows no placeholder for it
});

it("renders a stat's delta with its sign and label", () => {
  const html = renderToString(
    createElement(StatBlock, { data: { label: "Incidents", value: 3606, delta: -906.4567, deltaLabel: "vs 2021" } })
  );
  expect(html).toContain("-906.46");
  expect(html).toContain("vs 2021");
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
