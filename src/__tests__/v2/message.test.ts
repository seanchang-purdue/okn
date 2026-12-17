import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type {
  AssistantMessage,
  Figure,
  MapScope,
  NumberSource,
  ThreadMessage,
} from "@/v2/contracts";
import { MessageList, StepsLine, type MessageListProps } from "@/v2/message";
import { ROW_LIMIT, shownRows } from "@/v2/message/FigureView";

const source: NumberSource = {
  id: "fatal_count",
  value: "1,060",
  measure: "Fatal incidents",
  dataset: null,
  cities: null,
  period: null,
  filter: null,
  groupedBy: null,
  rows: null,
};
const scope: MapScope = {
  label: "Chicago · 2021",
  action: { action: "highlight", params: { sql: "SELECT * FROM hidden" } },
};
const table: Figure = {
  kind: "table",
  title: "Top tracts",
  columns: ["Rank", "Tract", "Incidents", "Share"],
  rows: [
    [1, "2608.00", "[[fatal_count]]", "1.35%"],
    [2, "<b>", 5, null],
  ],
};
const bars: Figure = {
  kind: "bars",
  title: "Incidents by year",
  labels: ["2020", "2021"],
  series: [{ name: "Chicago", values: [0, 4512] }],
  highlight: 1,
};
const note = { role: "note", id: "n", text: "Memory cleared", at: 1 } as const;

function answer(overrides: Partial<AssistantMessage> = {}): AssistantMessage {
  return {
    id: "a",
    role: "asst",
    question: "How many?",
    at: 2,
    depth: "full",
    state: "done",
    steps: [{ id: "1", label: "Read the question", state: "done", secs: 1.6 }],
    secs: 5.3,
    text: "The count was [[fatal_count]].",
    checked: true,
    sources: { fatal_count: source },
    notes: [],
    figure: null,
    figureOpen: false,
    figureAuto: false,
    map: null,
    followUps: [],
    stepsOpen: false,
    ...overrides,
  };
}

function render(
  messages: ThreadMessage[],
  props: Partial<Pick<MessageListProps, "openSource" | "mapShownFor">> = {}
) {
  return renderToStaticMarkup(
    createElement(MessageList, {
      thread: {
        id: "t",
        conversationId: "0".repeat(32),
        title: "Chicago",
        messages,
        memoryFrom: 0,
        ledger: { scope: null, caveats: [], facts: [] },
        createdAt: 1,
        updatedAt: 2,
      },
      openSource: null,
      mapShownFor: null,
      onToggleSteps() {},
      onToggleFigure() {},
      onOpenSource() {},
      onShowOnMap() {},
      onAsk() {},
      onRetry() {},
      ...props,
    })
  );
}

describe("MessageList", () => {
  it("leaves the empty thread to the start screen", () => {
    expect(render([])).toBe("");
  });

  it("keeps the user, note and answers in order and marks only the last message", () => {
    const html = render([
      { id: "u", role: "user", text: "What about <Chicago>?", at: 0 },
      answer({ id: "old", followUps: ["Older question"] }),
      note,
      answer({ followUps: ["Top 5 tracts", "How many?"] }),
    ]);
    expect(html).toMatch(
      /^<div class="msg user"><div class="bubble">What about &lt;Chicago&gt;\?<\/div><\/div><div class="msg asst" id="m-old">/
    );
    expect(html).toMatch(
      /<div class="msg note"><svg class="ic" width="13".*<span>Memory cleared<\/span><\/div><div class="msg asst last" id="m-a"><div class="body">/
    );
    expect(html).not.toContain("Older question");
    expect(html).toContain(
      '<div class="follow"><button class="sugg" data-action="ask" data-follow="1" data-q="Top 5 tracts">Top 5 tracts</button>'
    );
    expect(html.match(/class="sugg"/g)).toHaveLength(2);
    expect(render([answer({ followUps: ["Ask"] }), note])).not.toMatch(
      /asst last|class="follow"/
    );
  });

  it("shows the live step, elapsed time and dots while withholding actions and figures", () => {
    const running = answer({
      state: "running",
      steps: [
        { id: "1", label: "Plan", state: "done", secs: 2 },
        { id: "2", label: "Count incidents", state: "running", secs: 3 },
      ],
      text: "So far",
      map: scope,
      figure: bars,
      figureOpen: true,
      followUps: ["Ask"],
    });
    const html = render([running]);
    expect(html).toContain(
      '<p class="live"><span class="dots"><i></i><i></i><i></i></span><span class="live-t">Count incidents</span><span class="live-s">5 s</span></p>'
    );
    expect(html).toContain('<p class="say">So far');
    expect(html).not.toMatch(/class="(work|follow|meta|fig)"/);
    expect(render([{ ...running, steps: [] }])).toContain(
      "Reading the question"
    );
  });

  it("shows checked numbers, scope, bold text and paragraphs and opens only the matching source", () => {
    const msg = answer({
      map: scope,
      text: "**Total [[total]]**.\n\nFatal [[fatal_count]].",
      sources: {
        fatal_count: source,
        total: { ...source, id: "total", value: "4,512" },
      },
    });
    const html = render([answer({ id: "previous" }), msg], {
      openSource: { messageId: "a", sourceId: "fatal_count" },
    });
    expect(html).toContain(
      'class="work" data-action="steps" data-m="a" aria-expanded="false" title="How this answer was made">Checked 2 numbers · Chicago · 2021'
    );
    expect(html).toContain("Checked 1 number<");
    expect(html).toContain('<p class="say"><b>Total <button class="num"');
    expect(html).toContain('>4,512</button></b>.</p><p class="say">Fatal ');
    expect(html).toContain(
      'class="num" data-action="src" data-m="a" data-ev="fatal_count" data-unv="0" aria-pressed="true" title="Where this number comes from">1,060</button>'
    );
    expect(html.match(/aria-pressed="false"/g)).toHaveLength(2);
    expect(html).not.toMatch(/class="steps"|SELECT/);
  });

  it("renders unknown references literally, escapes markup and ignores inherited properties", () => {
    const html = render([
      answer({
        text: "<script> **<i>** [[missing]] [[toString]] [[fatal_count]] **unfinished",
        sources: { fatal_count: { ...source, value: "<img>" } },
      }),
    ]);
    expect(html).toContain(
      "&lt;script&gt; <b>&lt;i&gt;</b> [[missing]] [[toString]] "
    );
    expect(html).toContain(">&lt;img&gt;</button> **unfinished");
    expect(html.match(/class="num"/g)).toHaveLength(1);
    expect(html).not.toMatch(/<script>|<img>/);
  });

  it("marks unchecked chips and uses the Quick work line", () => {
    const html = render([answer({ depth: "quick", checked: false })]);
    expect(html).toContain(">1 number, not checked<");
    expect(html).toContain('data-unv="1" aria-pressed="false"');
    expect(render([answer({ steps: [] })])).not.toContain('class="work"');
  });

  it("shows scope, step icons, notes and rounded seconds when expanded", () => {
    const html = render([
      answer({
        stepsOpen: true,
        map: scope,
        state: "partial",
        reason: "query_failed",
        steps: [
          ...answer().steps,
          { id: "2", label: "Read data", state: "running", secs: 0 },
          {
            id: "3",
            label: "Count",
            state: "failed",
            note: "No reply",
            secs: 3.2,
          },
        ],
      }),
    ]);
    expect(html).toContain(
      'aria-expanded="true" title="How this answer was made">Stopped at step 3 · Chicago · 2021'
    );
    expect(html).toMatch(
      /class="steps"><div class="step" data-state="done"><span><svg.*Scope used: Chicago · 2021<\/span><span>5 s/
    );
    expect(html).toContain('d="m5 12 5 5 9-10"');
    expect(html).toContain("Read the question</span><span>2 s");
    expect(html).toContain(
      'data-state="running"><span><span class="spin"></span>'
    );
    expect(html).toContain('d="M18 6 6 18M6 6l12 12"');
    expect(html).toContain(
      "<b>Failed · </b>Count <i>· No reply</i></span><span>3 s"
    );
    expect(html).not.toContain("SELECT");
  });

  it("keeps caveats out of the answer and lists them with the steps when expanded", () => {
    const notes = [
      { tone: "warn", title: "Partial year", text: "Ends in September.\n\nUse with care." },
      { tone: "info", title: "Coverage", text: "Chicago only." },
    ] as const;
    // Closed, which is how an answer arrives: no box and no caveat text.
    const closed = render([answer({ notes: [...notes] })]);
    expect(closed).not.toContain("callout");
    expect(closed).not.toContain("Partial year");
    expect(closed).toMatch(/class="work"[^>]*aria-expanded="false"/);

    const open = render([answer({ notes: [...notes], stepsOpen: true })]);
    expect(open).not.toContain("callout");
    expect(open).toMatch(
      /class="steps">.*Read the question.*<div class="step-note"><b>Partial year<\/b><span>Ends in September\.<\/span><span>Use with care\.<\/span><\/div><div class="step-note"><b>Coverage<\/b><span>Chicago only\.<\/span><\/div>.*class="say"/
    );
    // An answer with caveats and no step still has the line that opens them.
    const noSteps = render([answer({ notes: [...notes], steps: [], stepsOpen: true })]);
    expect(noSteps).toContain('class="work"');
    expect(noSteps).toContain("<b>Coverage</b>");
  });

  it.each([
    ["check_failed", "I could not verify this answer."],
    ["query_failed", "One of my queries failed."],
    ["timeout", "I ran out of time."],
    ["connection_lost", "I lost the connection."],
    ["server_error", "The server could not finish this answer."],
  ] as const)(
    "explains %s, offers both retries and hides stale content",
    (reason, headline) => {
      const html = render([
        answer({ state: "partial", reason, map: scope, followUps: ["Ask"] }),
      ]);
      expect(html).toContain(`<p class="say"><b>${headline}</b> `);
      expect(html).toContain(
        'class="btn sm dark" data-action="retry" data-m="a"'
      );
      expect(html).toContain("</svg>Retry</button>");
      expect(html).toContain(
        'class="btn sm" data-action="retry" data-depth="quick" data-m="a">Retry with Quick</button>'
      );
      expect(html).not.toMatch(/The count was|Show on map|class="follow"/);
    }
  );

  it("separates unverified rows from an answer, and explains when no query finished", () => {
    const partial = answer({
      state: "partial",
      reason: "query_failed",
      checked: false,
    });
    expect(render([partial])).toContain(
      "The server logged the error. No query finished before it, so there are no rows."
    );
    const html = render([{ ...partial, figure: table, figureOpen: true }]);
    expect(html).toContain(
      "These rows come from the queries that finished first."
    );
    expect(html).toMatch(
      /<details class="rows"><summary><span class="pill warn">.*Unverified<\/span> Show the 2 rows of Top tracts<\/summary><div class="tbl">/
    );
    expect(html).not.toContain("<figure");
  });

  it("draws a table that has no title without an empty caption", () => {
    const untitled: Figure = { ...table, title: "" };
    const html = render([
      answer({ depth: "quick", checked: false, figure: untitled, figureOpen: true, figureAuto: true }),
    ]);
    expect(html).toContain('<figure class="fig"><div class="tbl"><table>');
    expect(html).not.toContain("<figcaption>");

    const partial = answer({ state: "partial", reason: "query_failed", checked: false });
    expect(render([{ ...partial, figure: untitled, figureOpen: true }])).toMatch(
      /Unverified<\/span> Show the 2 rows<\/summary>/
    );
  });

  it("offers only a plain retry for a stopped Quick answer", () => {
    const stopped = answer({
      state: "stopped",
      depth: "quick",
      followUps: ["Ask"],
    });
    const html = render([stopped]);
    expect(html).toContain(">Stopped<");
    expect(html).toContain('<p class="say muted">You stopped this answer.</p>');
    expect(html).toContain("</svg>Retry</button>");
    expect(html).not.toMatch(/Quick|class="follow"|The count was/);
    expect(render([{ ...stopped, depth: "full" }])).toContain(
      "Retry with Quick"
    );
    expect(
      render([answer({ state: "partial", reason: "timeout", depth: "quick" })])
    ).not.toContain("Retry with Quick");
  });

  it("offers the map action only for a different map scope", () => {
    expect(render([answer()])).not.toContain("Show on map");
    const msg = answer({ map: scope });
    expect(render([msg], { mapShownFor: "a" })).not.toContain("Show on map");
    expect(render([msg], { mapShownFor: "other" })).toContain(
      'class="link act" data-action="show-map" data-m="a">Show on map</button>'
    );
  });

  it("moves older actions into the steps unless the reader opened the figure", () => {
    const msg = answer({ figure: bars, map: scope });
    expect(render([msg, note])).not.toContain('class="meta"');
    const older = render([{ ...msg, stepsOpen: true }, note]);
    expect(older).toMatch(
      /class="steps".*class="meta".*Show the chart.*Show on map<\/button><\/div><\/div><p class="say"/
    );
    const open = render([{ ...msg, figureOpen: true }, note]);
    expect(open).toMatch(
      /<\/figure><div class="meta">.*Hide the chart.*Show on map/
    );
    expect(
      render([{ ...msg, figureOpen: true, figureAuto: true }, note])
    ).not.toContain('class="meta"');
  });
});

describe("answer figures", () => {
  it.each([
    [table, "table"],
    [bars, "chart"],
  ] as const)(
    "toggles %s with the matching label and expansion state",
    (figure, label) => {
      const closed = render([answer({ figure })]);
      expect(closed).toContain(
        `class="link act" data-action="fig" data-m="a" aria-expanded="false">Show the ${label}</button>`
      );
      expect(closed).not.toContain("<figure");
      const open = render([answer({ figure, figureOpen: true })]);
      expect(open).toContain(
        `<figure class="fig"><figcaption>${figure.title}</figcaption>`
      );
      expect(open).toContain(`aria-expanded="true">Hide the ${label}</button>`);
      const auto = render([
        answer({ figure, figureOpen: true, figureAuto: true }),
      ]);
      expect(auto).toContain("<figure");
      expect(auto).not.toContain('data-action="fig"');
    }
  );

  it("renders a table with aligned measures and interactive chips, preserving tract labels", () => {
    const html = render(
      [answer({ text: "", figure: table, figureOpen: true })],
      {
        openSource: { messageId: "a", sourceId: "fatal_count" },
      }
    );
    expect(html).toContain(
      '<div class="tbl"><table><thead><tr><th class="r">Rank</th><th class="">Tract</th><th class="r">Incidents</th><th class="r">Share</th>'
    );
    expect(html).toContain(
      '<tbody><tr><td class="r">1</td><td class="">2608.00</td><td class="r"><button class="num"'
    );
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain(
      '&lt;b&gt;</td><td class="r">5</td><td class="r"></td>'
    );
  });

  it("opens a long table on its first 10 rows and offers the rest", () => {
    const long = (count: number): Extract<Figure, { kind: "table" }> => ({
      kind: "table",
      title: "Businesses",
      columns: ["Name", "Tract"],
      rows: Array.from({ length: count }, (_, i) => [`Business ${i + 1}`, "42101036900"]),
    });
    const body = (html: string) => html.match(/<tr><td/g) ?? [];
    const draw = (figure: Figure) =>
      render([answer({ text: "", figure, figureOpen: true })]);

    const html = draw(long(24));
    expect(ROW_LIMIT).toBe(10);
    expect(body(html)).toHaveLength(10);
    expect(html).toContain("Business 10<");
    expect(html).not.toContain("Business 11<");
    expect(html).toMatch(
      /<\/table><button type="button" class="tbl-more" aria-expanded="false">Show all 24 rows<svg/
    );

    // At the limit and below it, the table is whole and has no button.
    for (const count of [1, 9, 10]) {
      const short = draw(long(count));
      expect(body(short)).toHaveLength(count);
      expect(short).not.toContain("tbl-more");
    }
    expect(body(draw(long(11)))).toHaveLength(10);

    const rows = long(24).rows;
    expect(shownRows(rows, false)).toEqual(rows.slice(0, 10));
    expect(shownRows(rows, true)).toBe(rows);
    expect(shownRows(rows.slice(0, 10), false)).toHaveLength(10);

    // Unverified rows open the same way, inside their own disclosure.
    const partial = answer({ state: "partial", reason: "query_failed", checked: false });
    const unverified = render([{ ...partial, figure: long(24), figureOpen: true }]);
    expect(unverified).toContain("Show the 24 rows of Businesses");
    expect(body(unverified)).toHaveLength(10);
    expect(unverified).toContain("Show all 24 rows");
  });

  it("labels the peak in text even when the chart is crowded", () => {
    const figure: Figure = {
      ...bars,
      kind: "bars",
      highlight: 11,
      labels: Array.from({ length: 16 }, (_, i) => String(2010 + i)),
      series: [
        {
          name: "",
          values: Array.from({ length: 16 }, (_, i) => (i === 11 ? 4512 : 20)),
        },
      ],
    };
    const html = render([answer({ figure, figureOpen: true })]);
    expect(html).toContain(
      '<svg class="bars" viewBox="0 0 400 150" role="img" aria-label="Incidents by year">'
    );
    expect(html).toContain(
      '<line class="grid" x1="34" x2="396" y1="130" y2="130"'
    );
    expect(html).toContain(">4K</text>");
    expect(html).toContain(">&#x27;10</text>");
    expect(html.match(/class="bv"/g)).toHaveLength(1);
    expect(html).toMatch(
      /fill:var\(--c2\).*<title>2021: 4,512<\/title>.*class="bv".*>4,512<\/text>/
    );
    expect(html).toContain("Peak: 2021, 4,512");
  });

  it("groups bars by label, skips missing observations and names each series", () => {
    const figure: Figure = {
      ...bars,
      kind: "bars",
      series: [
        { name: "A", values: [0, 1] },
        { name: "B", values: [null, 3] },
      ],
    };
    const html = render([answer({ figure, figureOpen: true })]);
    expect(html.match(/<rect /g)).toHaveLength(3);
    expect(html).toContain("<title>2020 A: 0</title>");
    expect(html).toContain("<title>2021 B: 3</title>");
    expect(html).toMatch(
      /class="keys".*background:var\(--c1\).*<\/i>A.*background:var\(--c2\).*<\/i>B/
    );
    expect(html).not.toMatch(/Peak:|NaN|Infinity/);
  });

  it("keeps isolated line observations visible without drawing through missing months", () => {
    const figure: Figure = {
      kind: "lines",
      title: "Incidents by month",
      labels: ["Jan", "Feb", "Mar"],
      series: [{ name: "Chicago", values: [null, 10, null] }],
    };
    const html = render([answer({ figure, figureOpen: true })]);
    expect(html).toContain('<text class="bx" x="213" y="164">Feb</text>');
    expect(html).toContain(
      '<circle cx="213.0" cy="10.0" r="2" style="fill:var(--c1)"'
    );
    expect(html).not.toContain("<polyline");
  });

  // The labels that a chart drew under its axis, with the place of each.
  const axisLabels = (html: string) =>
    [...html.matchAll(/<text class="bx" x="([\d.]+)" y="\d+">([^<]*)<\/text>/g)].map(
      ([, x, label]) => ({ x: Number(x), label })
    );
  // Half the width of a label, at 5 units a character: near the measured width
  // of the 10px axis font, and not the measure that the chart itself uses.
  const half = (label: string) => (label.length * 5) / 2;
  const touching = (ticks: ReturnType<typeof axisLabels>) =>
    ticks.filter(
      (tick, i) =>
        tick.x - half(tick.label) < 0 ||
        tick.x + half(tick.label) > 400 ||
        (i > 0 && tick.x - half(tick.label) < ticks[i - 1].x + half(ticks[i - 1].label))
    );
  const MONTHS = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
  ];
  const chart = (kind: "lines" | "bars", labels: string[]): Figure => ({
    kind,
    title: "Incidents by month",
    labels,
    series: [{ name: "Philadelphia", values: labels.map((_, i) => 100 + i) }],
  });
  const drawn = (kind: "lines" | "bars", labels: string[]) =>
    axisLabels(render([answer({ figure: chart(kind, labels), figureOpen: true })]));

  it("draws the axis labels that fit, at a regular step, so that long labels do not touch", () => {
    // Short labels all fit.
    const short = MONTHS.map((month) => month.slice(0, 3));
    expect(drawn("lines", short).map((tick) => tick.label)).toEqual(short);
    expect(drawn("bars", short).map((tick) => tick.label)).toEqual(short);

    const periods = MONTHS.map((month) => `${month} 2022`);
    expect(drawn("lines", periods).map((tick) => tick.label)).toEqual([
      "January 2022", "April 2022", "July 2022", "October 2022",
    ]);
    // What production drew on 2026-12-15: twelve labels like this one, on top of each other.
    const days = short.map((month) => `${month} 1, 2022`);
    for (const kind of ["lines", "bars"] as const) {
      for (const labels of [periods, days]) {
        const ticks = drawn(kind, labels);
        expect(ticks[0].label).toBe(labels[0]);
        expect(ticks.length).toBeGreaterThan(2);
        expect(touching(ticks)).toEqual([]);
      }
    }
  });

  it("keeps every drawn axis label inside the chart and clear of the next, on seeded random labels", () => {
    let seed = 20261215;
    function pick(limit: number) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed % limit;
    }
    for (let i = 0; i < 400; i++) {
      const labels = Array.from({ length: 1 + pick(40) }, (_, at) =>
        `${at}`.padEnd(1 + pick(18), "abcdefghij"[pick(10)])
      );
      for (const kind of ["lines", "bars"] as const) {
        const ticks = drawn(kind, labels);
        expect([labels, kind, touching(ticks)]).toEqual([labels, kind, []]);
        expect(ticks[0]?.label).toBe(labels[0]);
      }
    }
  });

  it("keeps tick coordinates finite at large scales", () => {
    const figure: Figure = {
      ...bars,
      kind: "bars",
      series: [{ name: "A", values: [1e303, 2e303] }],
    };
    const html = render([answer({ figure, figureOpen: true })]);
    expect(html).not.toMatch(/NaN|Infinity|∞/);
    expect(html).toContain('height="116.0"');
  });

  it("uses the year axis, different line patterns and matching legends, with gaps for missing values", () => {
    const figure: Figure = {
      kind: "lines",
      title: "A & B",
      labels: ["2010", "2011", "2015", "2019", "2020"],
      series: [
        { name: "A", values: [0, 1, null, 2, 4] },
        { name: "B", values: [0, 1, 2, 3, 4] },
      ],
    };
    const html = render([answer({ figure, figureOpen: true })]);
    expect(html).toContain(
      'viewBox="0 0 400 170" role="img" aria-label="A &amp; B"'
    );
    expect(html).toContain('<text class="bx" x="213" y="164">2015</text>');
    expect(html.match(/<polyline/g)).toHaveLength(3);
    expect(html).toContain('points="34.0,150.0 69.8,115.0"');
    expect(html).toContain('points="356.2,80.0 392.0,10.0"');
    expect(html.match(/stroke-dasharray="6 3"/g)).toHaveLength(2);
    expect(html).toMatch(
      /class="keys".*<svg width="22" height="6">.*<\/svg>A.*stroke:var\(--c2\).*<\/svg>B/
    );
  });
});

describe("the steps line of an answer with no linked number", () => {
  const base = {
    id: "m1",
    role: "asst" as const,
    question: "q",
    depth: "full" as const,
    state: "done" as const,
    at: 0,
    steps: [{ id: "s1", label: "Building plan", state: "done" as const, secs: 1 }],
    secs: 1,
    text: "Philadelphia had 257 incidents.",
    sources: {},
    checked: true,
    notes: [],
    figure: null,
    figureOpen: false,
    figureAuto: false,
    map: null,
    followUps: [],
    stepsOpen: false,
  };
  const line = (message: typeof base) =>
    renderToStaticMarkup(
      createElement(StepsLine, { message, onToggleSteps: () => {} } as never)
    );

  it("does not claim a count of checked numbers", () => {
    expect(line(base)).toContain("Checked by the engine");
    expect(line(base)).not.toContain("0 number");
    expect(line({ ...base, checked: false, depth: "quick" as never })).toContain(
      "Not checked"
    );
  });
});
