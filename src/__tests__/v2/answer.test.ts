import displayCases from "../displayValueCases.json";
import { expect, it } from "vitest";
import type { InsightBlock } from "../../types/insight";
import { answerFromBlocks, answerFromLegacy, figureOpens, measureName, partialReason } from "../../v2/answer";
import { prose as flatten } from "../../v2/answer/content";

const block = (type: InsightBlock["type"], data: unknown, id = "block") =>
  ({ id, type, data, timestamp: 0, streaming: false }) as InsightBlock;
const prose = (markdown: string, citationBindings?: object) => block("text", { markdown, citationBindings });
const follow = (...queries: string[]) =>
  block("follow-up", { suggestions: queries.map((query) => ({ label: "Ask", query })) });
const empty = { text: "", sources: {}, notes: [], figure: null, map: null, followUps: [] };

// agent-a01 sends the bindings on the body, then streams the body and summary separately.
const counts = {
  "{{shooting_count}}": {
    artifact_handle: "chicago_2021_counts_pct.arrow",
    cell: "row=0,col=shooting_incidents",
    value: 4512,
  },
  "{{fatal_count}}": {
    artifact_handle: "chicago_2021_counts_pct.arrow",
    cell: "row=0,col=fatal_incidents",
    value: 1060,
  },
  "{{fatal_percentage}}": {
    artifact_handle: "chicago_2021_counts_pct.arrow",
    cell: "row=0,col=fatal_percentage",
    value: 23.5,
  },
};

it("builds one chat answer from streamed nested sections, with the summary first", () => {
  const body = prose(
    "In calendar year 2021, Chicago recorded **4512 shooting incidents**. **23.5%** of them were fatal, based on 1060 fatal incidents.",
    counts
  );
  const summary = {
    ...prose("Chicago recorded 4512 shooting incidents in 2021; 23.5% were fatal."),
    summary: true,
  };
  const blocks = [
    block("section", {
      heading: "Result",
      level: 1,
      children: [
        block("row", { children: [body, prose("  "), block("section", { children: [prose("Last.")] })] }),
      ],
    }),
    summary,
  ];
  const answer = answerFromBlocks(blocks, "How many in Chicago?");
  expect(answer.text).toBe(
    "Chicago recorded [[shooting_count]] shooting incidents in 2021; [[fatal_percentage]] were fatal.\n\n" +
      "In calendar year 2021, Chicago recorded **[[shooting_count]] shooting incidents**. **[[fatal_percentage]]** of them were fatal, based on [[fatal_count]] fatal incidents.\n\nLast."
  );
  expect(Object.keys(answer.sources)).toHaveLength(3);
  expect(answer.sources.fatal_count).toEqual({
    id: "fatal_count",
    measure: "Fatal incidents",
    value: "1060",
    dataset: null,
    cities: null,
    period: null,
    filter: null,
    groupedBy: null,
    rows: null,
  });
  expect(answer.sources.fatal_percentage.value).toBe("23.5%");
  expect(answer.sources.shooting_count.value).toBe("4512");
  expect(answerFromBlocks(blocks, "")).toEqual(answer);
  expect(body.data).toHaveProperty("citationBindings", counts);
});

it("uses whole numbers, raw or rounded decimals and tokens without inventing sources", () => {
  const answer = answerFromBlocks(
    [
      prose("{{rate}} then 2.675 and 2.68. 2, 21, 12, 12.2, -2, 2,500. {{unknown_name}} and {{city}}.", {
        ...counts,
        "{{rate}}": { value: 2.675, cell: "row=1,col=pct_fatal" },
        "{{two}}": { value: 2 },
        "{{city}}": { value: "Chicago" },
      }),
    ],
    ""
  );
  expect(answer.text).toBe(
    "[[rate]] then [[rate]] and [[rate]]. [[two]], 21, 12, 12.2, -2, 2,500. unknown_name and Chicago."
  );
  expect(Object.keys(answer.sources).sort()).toEqual(["rate", "two"]);
  expect(answer.sources.rate).toMatchObject({ measure: "Pct fatal", value: "2.68" });
});

it("keeps identical token names local to their bindings, using only explicit metadata", () => {
  const details = {
    dataset: "Incident records",
    cities: ["Chicago"],
    period: "2021",
    filter: "Fatal only",
    groupedBy: "City",
    rows: 1,
  };
  const answer = answerFromBlocks(
    [
      prose("{{n}} and {{n}}.", { "{{n}}": { value: 7, ...details } }),
      prose("{{n}}.", { "{{n}}": { value: 4 } }),
      prose("7 is unrelated."),
    ],
    ""
  );
  const [one, two] = Object.values(answer.sources);
  expect(one).toMatchObject({ ...details, value: "7" });
  expect(two).toMatchObject({ value: "4", period: null });
  expect(one.id).not.toBe(two.id);
  expect(answer.text).toBe(`[[${one.id}]] and [[${one.id}]].\n\n[[${two.id}]].\n\n7 is unrelated.`);
});

it("chips an existing stat in place and adds only missing stats after prose", () => {
  const answer = answerFromBlocks(
    [
      block("stat", { label: "Incidents", value: 4512, delta: null, deltaLabel: null, unit: null }, "n"),
      block(
        "stat",
        { label: "Fatal share", value: 23.4929078, unit: "%", valueRef: { cell: "row=0,col=pct_fatal" } },
        "share"
      ),
      block("stat", { label: "None", value: null, unit: "%" }),
      prose("4512 incidents. Again, 4512."),
    ],
    ""
  );
  expect(answer.text).toBe("[[n]] incidents. Again, [[n]].\n\nFatal share: [[share]].");
  expect(answer.sources.share).toMatchObject({ value: "23.49%", measure: "Pct fatal" });
  expect(answer.sources.n).toMatchObject({ value: "4512", measure: "Incidents" });
  expect(Object.keys(answer.sources)).toHaveLength(2);
});

it("does not double-count a cited stat or match a stat inside a chip id", () => {
  const answer = answerFromBlocks(
    [
      prose("{{n1}}.", { "{{n1}}": { value: 0 } }),
      block("stat", { label: "Incidents", value: 0 }, "zero"),
      block("stat", { label: "Years", value: 1 }, "years"),
    ],
    ""
  );
  expect(answer.text).toBe("[[n1]].\n\nYears: [[years]].");
  expect(Object.keys(answer.sources)).toHaveLength(2);
});

it("handles missing data, empty blocks and ignored sources", () => {
  const blocks = [
    "text",
    "callout",
    "chart",
    "row",
    "section",
    "table",
    "comparison",
    "map-action",
    "follow-up",
    "stat",
  ] as const;
  expect(
    answerFromBlocks(
      [
        ...blocks.flatMap((type) => [block(type, null), block(type, {})]),
        block("source", { sources: [{ label: "Do not show" }] }),
        block("table", { columns: ["year"], rows: [] }),
      ],
      ""
    )
  ).toEqual(empty);
});

it("puts caveats in notes, with the first sentence as a missing title", () => {
  const answer = answerFromBlocks(
    [
      block("callout", { tone: "warning", title: null, markdown: "Only 2.5 years. **Use caution.**" }),
      block("callout", { tone: "insight", title: "Coverage", markdown: "Partial." }),
      block("callout", { tone: "info", markdown: "One sentence!" }),
    ],
    ""
  );
  expect(answer.notes).toEqual([
    { tone: "warn", title: "Only 2.5 years.", text: "Use caution." },
    { tone: "info", title: "Coverage", text: "Partial." },
    { tone: "info", title: "One sentence!", text: "" },
  ]);
  expect(answer.text).toBe("");
});

it("takes only the first map action and three distinct follow-up queries in order", () => {
  const action = { action: "highlight", description: "Chicago", params: { geoids: ["17"] } };
  const answer = answerFromBlocks(
    [
      block("row", { children: [block("map-action", action), follow("", " Ask one ", "Ask two")] }),
      block("map-action", { ...action, description: "Elsewhere" }),
      follow("Ask one", "Ask three", "Ask four"),
    ],
    ""
  );
  expect(answer.map).toEqual({ label: "Chicago", action });
  expect(answer.followUps).toEqual(["Ask one", "Ask two", "Ask three"]);
});

it("reduces Quick markdown to paragraphs and bold, leaving HTML as text", () => {
  const content =
    "## Head\n\n**Count** [here](https://example.org), _italics_, ~~old~~ and `code`.\n\n- First\n- Second\n\n<script>alert(1)</script>";
  const quickActions = ["Next?", "Next?", "Where?"].map((query) => ({ label: "Ask", query, icon: "" }));
  const text =
    "Head\n\n**Count** here, italics, old and code.\n\nFirst\n\nSecond\n\n<script>alert(1)</script>";
  expect(answerFromLegacy({ id: "m", type: "assistant", timestamp: 0, content, quickActions })).toEqual({
    ...empty,
    text,
    followUps: ["Next?", "Where?"],
  });
  expect(answerFromBlocks([prose(content)], "").text).toBe(text);
});

const legacy = (content: string) => answerFromLegacy({ id: "m", type: "assistant", timestamp: 0, content });

it("turns the table of a Quick answer into the table figure and keeps the sentences as text", () => {
  // Two answers the legacy route gave in production on 2026-12-15.
  const ranked =
    "| Rank | City | Recorded shooting incidents, 2015–2023 |\n|---:|---|---:|\n| 1 | Chicago | 31,790 |\n" +
    "| 2 | Philadelphia | 15,328 |\n| 3 | New York City | 9,730 |\n| 4 | Cincinnati | 378 |\n\n" +
    "Cincinnati’s total reflects **2023 only**: the dataset has no Cincinnati records for 2015–2022.";
  expect(legacy(ranked)).toEqual({
    ...empty,
    text: "Cincinnati’s total reflects **2023 only**: the dataset has no Cincinnati records for 2015–2022.",
    figure: {
      kind: "table",
      title: "",
      columns: ["Rank", "City", "Recorded shooting incidents, 2015–2023"],
      rows: [
        ["1", "Chicago", "31,790"],
        ["2", "Philadelphia", "15,328"],
        ["3", "New York City", "9,730"],
        ["4", "Cincinnati", "378"],
      ],
    },
  });

  const compared =
    "Chicago recorded **906 fewer shooting incidents in 2022** than in 2021, a **20.1% decrease**.\n\n" +
    "| Year | Recorded shootings | Fatal shootings | Share that were fatal |\n|---|---:|---:|---:|\n" +
    "| 2021 | 4,512 | 1,060 | 23.49% |\n| 2022 | 3,606 | 886 | 24.57% |\n\n" +
    "There were **174 fewer fatal shootings** in 2022.";
  const answer = legacy(compared);
  expect(answer.text).toBe(
    "Chicago recorded **906 fewer shooting incidents in 2022** than in 2021, a **20.1% decrease**.\n\n" +
      "There were **174 fewer fatal shootings** in 2022."
  );
  expect(answer.figure).toEqual({
    kind: "table",
    title: "",
    columns: ["Year", "Recorded shootings", "Fatal shootings", "Share that were fatal"],
    rows: [
      ["2021", "4,512", "1,060", "23.49%"],
      ["2022", "3,606", "886", "24.57%"],
    ],
  });
  // A table is the answer, so the page opens it without a click.
  expect(figureOpens("And how does that compare to 2022?", answer.figure)).toBe(true);
});

it("keeps one figure for a Quick answer: a second table and a table with no rows stay text", () => {
  const two = legacy("| A | B |\n|---|---|\n| 1 | 2 |\n\nBetween.\n\n| C | D |\n|---|---|\n| 3 | 4 |");
  expect(two.figure).toEqual({ kind: "table", title: "", columns: ["A", "B"], rows: [["1", "2"]] });
  expect(two.text).toBe("Between.\n\nC · D\n\n3 · 4");

  const headerOnly = legacy("Before.\n\n| A | B |\n|---|---|\n\nAfter.");
  expect(headerOnly.figure).toBeNull();
  expect(headerOnly.text).toBe("Before.\n\nA · B\n\nAfter.");

  // A table inside a list stays where the sentence around it is.
  const nested = legacy("- Item\n\n  | A | B |\n  |---|---|\n  | 1 | 2 |");
  expect(nested.figure).toBeNull();
  expect(nested.text).toContain("1 · 2");
});

it("takes a written table as the figure only when the answer has no typed figure, chip or stat", () => {
  const written = "Totals.\n\n| City | Incidents |\n|---|---:|\n| Chicago | 4512 |\n\nEnd.";
  const figure = { kind: "table", title: "", columns: ["City", "Incidents"], rows: [["Chicago", "4512"]] };
  const flat = "Totals.\n\nCity · Incidents\n\nChicago · 4512\n\nEnd.";

  // The path of the page: the legacy stream arrives as one text block.
  expect(answerFromBlocks([prose(written)], "")).toEqual({ ...empty, text: "Totals.\n\nEnd.", figure });
  // Only the first text block with a table gives it up.
  const two = answerFromBlocks([prose("Intro."), prose(written, {}), prose("| A |\n|---|\n| 1 |")], "");
  expect(two.figure).toEqual(figure);
  expect(two.text).toBe("Intro.\n\nTotals.\n\nEnd.\n\nA\n\n1");

  // A typed table or chart block is the figure; the written table stays text.
  const typed = answerFromBlocks(
    [prose(written), block("table", { caption: "Typed", columns: ["x"], rows: [[1]] })],
    ""
  );
  expect(typed.figure).toEqual({ kind: "table", title: "Typed", columns: ["X"], rows: [[1]] });
  expect(typed.text).toBe(flat);

  // Numbers that the server bound to a source stay in the text, where they are chips.
  const bound = answerFromBlocks([prose(written.replace("4512", "{{shooting_count}}"), counts)], "");
  expect(bound.figure).toBeNull();
  expect(bound.text).toContain("City · Incidents");
  const withStat = answerFromBlocks(
    [prose(written), block("stat", { label: "Incidents", value: 4512 })],
    ""
  );
  expect(withStat.figure).toBeNull();
  expect(withStat.text).toContain("City · Incidents");
});

const cityTable = "| City | Count |\n|---|---|\n| Chicago | 4,512 |\n\n";
const cityFigure = { kind: "table", title: "", columns: ["City", "Count"], rows: [["Chicago", "4,512"]] };
// The text of the same markdown with its table flattened, less the lines of that table.
const lessCityTable = (markdown: string) =>
  flatten(markdown)
    .split("\n\n")
    .filter((line) => line !== "City · Count" && line !== "Chicago · 4,512")
    .join("\n\n");
// The two paths that take a written table.
const taken = (markdown: string) => [legacy(markdown), answerFromBlocks([prose(markdown)], "")];

it("does not join the paragraphs around a table when it takes the table out", () => {
  const query = "SELECT city, COUNT(*) FROM incidents GROUP BY city;";
  // A hard line break above the table must not pull the query into the sentence.
  for (const answer of taken("Here is the count by city:  \n" + cityTable + query)) {
    expect(answer).toEqual({ ...empty, text: "Here is the count by city:", figure: cityFigure });
  }
  for (const answer of taken("Intro `x\n" + cityTable + "SELECT * FROM incidents WHERE city = 'x'`")) {
    expect(answer.text).not.toContain("SELECT");
  }
  // The sentence above the table must not be lost with the paragraph below it.
  for (const after of ["With 4,512 incidents, Chicago leads.", "Select a city on the map to see its tracts."]) {
    for (const answer of taken("Here is the count by city:\n" + cityTable + after)) {
      expect(answer).toEqual({ ...empty, text: "Here is the count by city:", figure: cityFigure });
    }
  }
  // Two indented code blocks around the table stay two blocks.
  for (const answer of taken("    first block\n\n" + cityTable + "    With the second block")) {
    expect(answer).toEqual({ ...empty, text: "first block", figure: cityFigure });
  }
  // A line of = or - below the table does not turn the line above the table into a heading.
  for (const answer of taken("Totals\n" + cityTable + "===")) {
    expect(answer).toEqual({ ...empty, text: "Totals\n\n===", figure: cityFigure });
  }
});

it("takes only the table out of the text, on seeded random markdown around it", () => {
  let seed = 20261215;
  function pick(limit: number) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed % limit;
  }
  const lines = [
    "Here is the count by city:  ",
    "The count by city:\\",
    "With 4,512 incidents, Chicago leads.",
    "Select a city on the map.",
    "SELECT city FROM incidents;",
    "    indented code",
    "    With indented code",
    "===",
    "---",
    "Intro `x",
    "y` end.",
    "**bold starts",
    "ends** here.",
    "- item",
    "> quote",
    "1. one",
    "Plain sentence.",
    "```",
    "[ref]: https://example.org",
    "<div>",
    "",
  ];
  const some = () => Array.from({ length: pick(4) }, () => lines[pick(lines.length)] + "\n".repeat(1 + pick(2)));
  let tables = 0;
  for (let i = 0; i < 3000; i++) {
    const markdown = [...some(), cityTable, ...some()].join("");
    for (const answer of taken(markdown)) {
      if (answer.figure) tables++;
      expect([markdown, answer.text]).toEqual([markdown, answer.figure ? lessCityTable(markdown) : flatten(markdown)]);
    }
  }
  // The table is the figure in most of these; inside a fence, a list or HTML it stays text.
  expect(tables).toBeGreaterThan(3000);
});

it("cleans the cells of a Quick table like the text: no chip, no query text, bold kept", () => {
  const answer = legacy(
    "| City | [[count]] | Note |\n|---|---|---|\n| **Chicago** | [[fatal]] | `SELECT 1` |\n| [Cincinnati](https://example.org) |  | _fine_ |"
  );
  expect(answer.figure).toEqual({
    kind: "table",
    title: "",
    columns: ["City", "[count]", "Note"],
    rows: [
      ["**Chicago**", "[fatal]", null],
      ["Cincinnati", null, "fine"],
    ],
  });
  expect(answer.text).toBe("");
});

it("drops query text even in markdown, number metadata and nested map parameters", () => {
  const sql = "  sElEcT hidden";
  const cte = "WiTh hidden";
  const content = "Keep.\n\n```sql\n" + sql + "\n```\n\n**" + cte + "**";
  const blocks = [
    prose(content),
    prose(sql),
    prose("{{n}}", {
      "{{n}}": {
        value: 5,
        cell: "row=0,col=" + sql,
        dataset: cte,
        cities: [sql],
        filter: sql,
        period: sql,
        groupedBy: cte,
      },
    }),
    block("stat", { label: sql, value: cte }),
    block("callout", { title: sql, markdown: cte }),
    block("map-action", { action: "filter", description: sql, params: { expression: [1, { query: cte }] } }),
    follow(cte, sql, "Where?"),
  ];
  for (const extra of [
    block("table", { columns: [sql, "a"], rows: [[cte, sql]], caption: sql }),
    block("chart", {
      spec: { kind: "bar", title: cte, yCols: [sql] },
      data: { columns: ["x", sql], rows: [[cte, 2]] },
    }),
    block("comparison", { items: [{ label: sql, metrics: { [cte]: sql } }] }),
  ]) {
    const answer = answerFromBlocks([...blocks, extra], "");
    expect(JSON.stringify(answer)).not.toContain("hidden");
    expect(answer.text).toContain("Keep.");
    expect(answer.followUps).toEqual(["Where?"]);
  }
  expect(
    answerFromLegacy({
      id: "m",
      type: "assistant",
      timestamp: 0,
      content,
      quickActions: [{ label: "Ask", icon: "", query: cte }],
    })
  ).toEqual({ ...empty, text: "Keep." });
});

it("names a measure from its column and always gives a readable fallback", () => {
  expect(measureName("fatal_incidents")).toBe("Fatal incidents");
  expect(measureName("pct_fatal")).toBe("Pct fatal");
  for (const column of ["", "  ", "__"]) expect(measureName(column).trim()).not.toBe("");
});

it.each([
  ["SQL_EXECUTION_FAILED", undefined, "query_failed"],
  ["PROCESSING_ERROR", "validation_failed", "check_failed"],
  [undefined, "validation_exhausted", "check_failed"],
  [undefined, "synthesis_digits", "check_failed"],
  [undefined, "wall_clock", "timeout"],
  ["TIMEOUT", undefined, "timeout"],
  ["CONNECTION_LOST", undefined, "connection_lost"],
  ["INVALID_MESSAGE", undefined, "server_error"],
  [undefined, "agent_error", "server_error"],
  ["unexpected", "unexpected", "server_error"],
  [undefined, undefined, "server_error"],
])("maps %s and %s to %s", (code, degraded, reason) => {
  expect(partialReason(code, degraded)).toBe(reason);
});

it("keeps sources and references paired on seeded random inputs", () => {
  let seed = 20261215;
  function pick(limit: number) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed % limit;
  }
  const words = ["[[ghost]]", "{{unbound}}", "?", "**here**", "1", "{{n}}", "[[x]]", "0", "{{n2}}"];
  for (let i = 0; i < 200; i++) {
    const blocks = Array.from({ length: 1 + pick(8) }, () => {
      const markdown = Array.from({ length: 1 + pick(8) }, () => words[pick(words.length)]).join(" ");
      return prose(markdown, { "{{n}}": { value: pick(3) }, "{{n2}}": { value: pick(5) } });
    });
    const { text, sources } = answerFromBlocks(blocks, "");
    const ids = [...text.matchAll(/\[\[(.*?)\]\]/g)].map((match) => match[1]);
    expect([...new Set(ids)].sort()).toEqual(Object.keys(sources).sort());
    for (const id of ids) expect(sources[id].id).toBe(id);
  }
});

it("matches the backend's display for both forms of all 300 recorded numbers", () => {
  expect(displayCases).toHaveLength(300);
  for (const [value, shown] of displayCases) {
    const { text, sources } = answerFromBlocks([prose(`{{v}} and ${shown}.`, { "{{v}}": { value } })], "");
    expect(text).toBe("[[v]] and [[v]].");
    expect(sources.v.value).toBe(shown);
  }
});

const chart = (kind: string) =>
  block("chart", {
    spec: { title: "Annual", kind, xCol: "year", yCols: ["count"] },
    data: {
      columns: ["count", "year"],
      rows: [
        [null, 2020],
        [-4, 2021],
        [-2, 2022],
      ],
    },
  });
const table = block("table", {
  caption: "Recorded",
  columns: ["year", "fatal_incidents"],
  rows: [
    [2021, null],
    [2022, 2],
  ],
});

it("chooses the requested chart or the table regardless of arrival order", () => {
  for (const blocks of [
    [chart("bar"), table],
    [table, chart("bar")],
  ]) {
    expect(answerFromBlocks(blocks, "Draw a graph").figure).toEqual({
      kind: "bars",
      title: "Annual",
      labels: ["2020", "2021", "2022"],
      series: [{ name: "Count", values: [null, -4, -2] }],
      highlight: 2,
    });
    expect(answerFromBlocks(blocks, "Which year?").figure).toEqual({
      kind: "table",
      title: "Recorded",
      columns: ["Year", "Fatal incidents"],
      rows: [
        [2021, null],
        [2022, 2],
      ],
    });
  }
});

it.each(["line", "multi_line", "area"])("turns %s into lines with gaps", (kind) => {
  expect(answerFromBlocks([chart(kind)], "").figure).toEqual({
    kind: "lines",
    title: "Annual",
    labels: ["2020", "2021", "2022"],
    series: [{ name: "Count", values: [null, -4, -2] }],
  });
});

it("pivots long-form data in encounter order and leaves missing values null", () => {
  const long = block("chart", {
    spec: { kind: "bar", seriesCol: "city", yCols: ["n"] },
    caption: "Cities",
    data: {
      columns: ["year", "city", "n"],
      rows: [
        [2020, "Chicago", "4,512"],
        [2020, "NYC", 20],
        [2021, "NYC", 0],
      ],
    },
  });
  expect(answerFromBlocks([long], "").figure).toEqual({
    kind: "bars",
    title: "Cities",
    labels: ["2020", "2021"],
    series: [
      { name: "Chicago", values: [4512, null] },
      { name: "NYC", values: [20, 0] },
    ],
  });
});

it.each(["pie", "scatter"])("falls back to the data for %s", (kind) => {
  expect(answerFromBlocks([chart(kind)], "").figure).toEqual({
    kind: "table",
    title: "Annual",
    columns: ["Count", "Year"],
    rows: [
      [null, 2020],
      [-4, 2021],
      [-2, 2022],
    ],
  });
});

it("aligns comparison metrics by key, keeping the union of the columns", () => {
  const comparison = block("comparison", {
    items: [
      { label: "Chicago", metrics: { incidents: 2, fatal: 1 } },
      { label: "NYC", metrics: { incidents: 4, share: "20%" } },
    ],
  });
  expect(answerFromBlocks([comparison], "").figure).toEqual({
    kind: "table",
    title: "Comparison",
    columns: ["Label", "Incidents", "Fatal", "Share"],
    rows: [
      ["Chicago", 2, 1, null],
      ["NYC", 4, null, "20%"],
    ],
  });
});

it("opens tables and only the prototype's explicit figure and trend requests", () => {
  expect(figureOpens("Chart", null)).toBe(false);
  expect(figureOpens("", answerFromBlocks([table], "").figure)).toBe(true);
  const figure = answerFromBlocks([chart("line")], "").figure;
  for (const request of [
    "chart",
    "plot",
    "graph",
    "DRAW",
    "visualise",
    "visualize",
    "trend",
    "over time",
    "by city",
    "by month",
    "by year",
    "per year",
    "per month",
    "each month",
    "each year",
    "monthly",
    "yearly",
    "year by year",
    "break down",
    "breakdown",
  ]) {
    expect(figureOpens(request, figure), request).toBe(true);
  }
  for (const question of ["How many?", "Which year was highest?", "geography", "chartreuse"]) {
    expect(figureOpens(question, figure), question).toBe(false);
  }
});

// agent-a06 has no numeric citations on this turn.
it("keeps the partial result from the recorded validation failure", () => {
  const summary = {
    ...prose("I couldn't fully finish this turn (validation_failed). Partial results below."),
    summary: true,
  };
  const answer = answerFromBlocks(
    [
      block("section", {
        heading: "Partial results",
        level: 1,
        children: [prose("- `chicago_top5_2022.arrow` (dataset, 1072 bytes)", {})],
      }),
      summary,
    ],
    ""
  );
  expect(answer).toEqual({
    ...empty,
    text: "I couldn't fully finish this turn (validation_failed). Partial results below.\n\nchicago_top5_2022.arrow (dataset, 1072 bytes)",
  });
});

it("distinguishes two raw values that would round to the same number", () => {
  const { text, sources } = answerFromBlocks(
    [prose("1.233, 1.234 and 1.232.", { "{{first}}": { value: 1.233 }, "{{second}}": { value: 1.234 } })],
    ""
  );
  expect(text).toBe("[[first]], [[second]] and 1.232.");
  expect(sources.first.value).toBe("1.23");
  expect(sources.second.value).toBe("1.23");
});

it("reuses a binding across paragraphs without guessing an ambiguous summary value", () => {
  const { text, sources } = answerFromBlocks(
    [
      prose("{{shooting_count}}.", counts),
      prose("4512.", counts),
      prose("{{other}}.", { "{{other}}": { cell: "row=2,col=unrelated", value: 4512 } }),
      { ...prose("4512 and 1060."), summary: true },
    ],
    ""
  );
  expect(text).toBe("4512 and [[fatal_count]].\n\n[[shooting_count]].\n\n[[shooting_count]].\n\n[[other]].");
  expect(Object.keys(sources)).toHaveLength(3);
});

it("keeps literal brackets and names from forging chips", () => {
  const { text, sources } = answerFromBlocks(
    [
      prose("[[bogus]] {{city}} and {{constructor}}.", {
        "{{city}}": { value: "[[forged]]" },
        "{{constructor}}": { value: 17 },
      }),
    ],
    ""
  );
  expect(text).not.toContain("[[forged]]");
  expect(text).not.toContain("[[bogus]]");
  expect(Object.values(sources)).toHaveLength(1);
  expect(text).toContain(`[[${Object.keys(sources)[0]}]]`);
});

it("keeps prose around an SQL paragraph and drops query lines before joining soft breaks", () => {
  const { text } = answerFromBlocks([prose("A.\n\nDo not print\nSELECT hidden\n\nB.")], "");
  expect(text).toBe("A.\n\nB.");
});

it("leaves an all-null bar series unhighlighted and preserves zero in another series", () => {
  const makeChart = (values: unknown[]) =>
    block("chart", {
      spec: { kind: "bar", yCols: ["n"] },
      data: { columns: ["year", "n"], rows: values.map((value, index) => [index, value]) },
    });
  expect(answerFromBlocks([makeChart([null, null])], "").figure).not.toHaveProperty("highlight");
  expect(answerFromBlocks([makeChart([null, 0, -2])], "").figure).toHaveProperty("highlight", 1);
});

it("prefers an explicit table over a fallback unless the question asks for the chart", () => {
  expect(answerFromBlocks([chart("pie"), table], "How many?").figure?.title).toBe("Recorded");
  expect(answerFromBlocks([chart("pie"), table], "Plot it.").figure?.title).toBe("Annual");
});

it("resolves callout tokens as plain text and keeps the chip list limited to prose", () => {
  const answer = answerFromBlocks(
    [
      block("callout", {
        title: "Coverage",
        markdown: "Only {{fatal_count}} in {{unknown}}.",
        citationBindings: counts,
        tone: "warning",
      }),
    ],
    ""
  );
  expect(answer.notes).toEqual([{ title: "Coverage", tone: "warn", text: "Only 1060 in unknown." }]);
  expect(answer.sources).toEqual({});
});

it("handles literal brackets next to numeric mentions without changing the reference", () => {
  const answer = answerFromBlocks([prose("[{{fatal_count}}] and [[4512]].", counts)], "");
  const ids = [...answer.text.matchAll(/\[\[(.*?)\]\]/g)].map((match) => match[1]);
  expect(ids).toEqual(["fatal_count", "shooting_count"]);
  expect(Object.keys(answer.sources)).toEqual(ids);
});

it("preserves study metadata explicitly carried on the block", () => {
  const answer = answerFromBlocks(
    [
      block("text", {
        markdown: "1060.",
        citationBindings: counts,
        dataset: "Incidents",
        period: "2021",
        rows: 0,
      }),
    ],
    ""
  );
  expect(answer.sources.fatal_count).toMatchObject({ dataset: "Incidents", period: "2021", rows: 0 });
});

it("keeps the digits of a leading numeric sentence even when more prose follows", () => {
  expect(answerFromBlocks([prose("4512. Of those, 1060 were fatal.", counts)], "").text).toBe(
    "[[shooting_count]]. Of those, [[fatal_count]] were fatal."
  );
});

it("preserves each mention's unit when one number is used several ways", () => {
  const blocks = [prose("{{n}} and {{n}}% and {{n}}.", { "{{n}}": { value: 4 } })];
  const { text, sources } = answerFromBlocks(blocks, "");
  expect(text.replace(/\[\[(\w+)\]\]/g, (_, id) => sources[id].value)).toBe("4 and 4% and 4.");
});

it("matches a string stat in prose without adding it a second time", () => {
  const stat = block("stat", { label: "Peak date", value: "2021-06-01", unit: null }, "day");
  const answer = answerFromBlocks([stat, prose("It peaked on June 1, 2021.")], "");
  expect(answer.text).toBe("It peaked on [[day]].");
  expect(answer.sources.day.value).toBe("June 1, 2021");
});

it("reconstructs random grouped and ungrouped counts with all their units intact", () => {
  let seed = 1988;
  for (let i = 0; i < 100; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const n = seed % 20000;
    const grouped = n.toLocaleString("en-US");
    const blocks = [prose(`**${grouped}%** — {{x}} and ${n}.`, { "{{x}}": { value: n } })];
    const { text, sources } = answerFromBlocks(blocks, "");
    const rendered = text.replace(/\[\[(\w+)\]\]/g, (_, id) => sources[id].value);
    expect(rendered).toBe(`**${n}%** — ${n} and ${n}.`);
  }
});
