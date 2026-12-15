import {
  Children,
  isValidElement,
  createElement,
  type ComponentProps,
} from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type {
  AssistantMessage,
  CityCoverage,
  NumberSource,
  Thread,
  ThreadsState,
} from "@/v2/contracts";
import {
  InsightsPanel,
  MemoryBar,
  Resizer,
  SourceSheet,
  StartScreen,
  ThreadMenu,
} from "@/v2/panel";

const source: NumberSource = {
  id: "total",
  value: "4,512",
  measure: "Incidents",
  dataset: "Incident records",
  cities: ["Chicago", "New York"],
  period: "2021",
  filter: "None",
  groupedBy: "City",
  rows: 2,
};
const answer: AssistantMessage = {
  id: "answer",
  role: "asst",
  question: "How many?",
  depth: "full",
  state: "done",
  at: 1,
  steps: [],
  secs: 5,
  text: "[[total]]",
  sources: { total: source },
  checked: true,
  notes: [],
  figure: null,
  figureOpen: false,
  figureAuto: false,
  map: null,
  followUps: [],
  stepsOpen: false,
};
const empty: Thread = {
  id: "second",
  conversationId: "2".repeat(32),
  title: "New thread",
  messages: [],
  memoryFrom: 0,
  ledger: { scope: null, facts: [], caveats: [] },
  createdAt: 2,
  updatedAt: 2,
};
const fact = {
  label: "Incidents",
  where: "Chicago",
  when: "2021",
  value: source.value,
  messageId: answer.id,
  sourceId: source.id,
};
const thread: Thread = {
  ...empty,
  id: "first",
  conversationId: "1".repeat(32),
  title: "Chicago · 2021",
  messages: [{ role: "user", text: answer.question, at: 0, id: "q" }, answer],
  ledger: { scope: "Chicago · 2021", facts: [fact], caveats: ["Partial year"] },
};
const state: ThreadsState = {
  threads: [thread, empty],
  activeId: thread.id,
  depth: "full",
  panelOpen: true,
  panelWidth: 460,
};
const selection = { messageId: answer.id, sourceId: source.id };
const props: ComponentProps<typeof InsightsPanel> = {
  state,
  connection: "connected",
  tokens: { memory: 108, full: 1234 },
  coverage: [],
  totalIncidents: null,
  openSource: null,
  onNewThread: vi.fn(),
  onSwitchThread: vi.fn(),
  onDeleteThread: vi.fn(),
  onClosePanel: vi.fn(),
  onClearMemory: vi.fn(),
  onAsk: vi.fn(),
  onFlyToCity: vi.fn(),
  onOpenSource: vi.fn(),
  onCloseSource: vi.fn(),
  onShowSourceOnMap: vi.fn(),
  children: "Message list",
};
function panel(overrides: Partial<typeof props> = {}) {
  return renderToStaticMarkup(
    createElement(InsightsPanel, { ...props, ...overrides })
  );
}

describe("InsightsPanel", () => {
  it.each(["connected", "connecting", "offline"] as const)(
    "labels the %s connection in text",
    (connection) => {
      const html = panel({ connection });
      expect(html).toContain(
        '<aside class="ins" id="ins" aria-label="Insights">'
      );
      expect(html).toContain("<h1>Insights</h1>");
      expect(html).toContain(`<i></i>OKN AI · ${connection}`);
      expect(html).toContain('aria-haspopup="true" aria-expanded="false"');
      expect(html).toContain('<span id="thread-name">Chicago · 2021</span>');
      expect(html).toContain('id="thread-n">2</span>');
      expect(html).toContain('aria-label="New thread"');
      expect(html).toContain('aria-label="Collapse the panel"');
      expect(html).toContain('aria-live="polite">Message list');
      expect(html).not.toContain('class="start"');
    }
  );

  it("shows the start screen above the children only for an empty thread", () => {
    const html = panel({
      state: { ...state, activeId: empty.id, threads: [empty] },
    });
    expect(html).toContain('id="thread-n"></span>');
    expect(html).toMatch(/class="start"[\s\S]*Message list/);
    expect(html).toContain('id="membar"></div>');
  });

  it("disables starters while another thread is running", () => {
    const running: Thread = {
      ...thread,
      messages: [{ ...answer, state: "running" }],
    };
    const html = panel({
      state: { ...state, activeId: empty.id, threads: [running, empty] },
    });
    expect(html.match(/class="starter"[^>]+disabled/g)).toHaveLength(5);
  });

  it("only opens sources belonging to the active assistant answer", () => {
    const opened = panel({ openSource: selection });
    expect(opened).toContain('role="dialog"');
    expect(opened).toContain('class="src-head"');
    expect(opened).not.toContain('id="srcsheet" hidden');
    for (const openSource of [
      null,
      { ...selection, messageId: "q" },
      { ...selection, sourceId: "missing" },
      { ...selection, sourceId: "constructor" },
    ]) {
      const closed = panel({ openSource });
      expect(closed).not.toContain("src-head");
      expect(closed).toContain(
        'class="srcsheet" id="srcsheet" hidden="" role="dialog" aria-label="Source of this number"></div>'
      );
    }
    expect(
      panel({ openSource: selection, state: { ...state, activeId: empty.id } })
    ).not.toContain("src-head");
  });
});

it("lists newest threads first with question counts, an active check, deletes and a new thread", () => {
  const html = renderToStaticMarkup(createElement(ThreadMenu, props));
  expect(html).toContain('<p class="menu-h">Threads</p>');
  expect(html.indexOf("0 questions")).toBeLessThan(
    html.indexOf("1 question · 1 numbers remembered")
  );
  expect(html).toContain("0 questions · 0 numbers remembered");
  expect(html).toMatch(/data-t="first" aria-current="true".*?m5 12 5 5 9-10/);
  expect(html).toContain('data-t="second" aria-current="false"');
  expect(html).toContain('aria-label="Delete Chicago · 2021"');
  expect(html).toContain('aria-label="Delete New thread"');
  expect(html).toContain(
    "New thread<small>Starts with an empty memory</small>"
  );
});

describe("MemoryBar", () => {
  function memory(
    open: boolean,
    ledger = thread.ledger,
    openSource: typeof props.openSource = null
  ) {
    return renderToStaticMarkup(
      createElement(MemoryBar, {
        ...props,
        thread: { ...thread, ledger },
        open,
        onToggle: vi.fn(),
        openSource,
      })
    );
  }

  it.each([false, true])(
    "shows counts with or without scope, open=%s",
    (open) => {
      const scoped = memory(open);
      expect(scoped).toContain(`aria-expanded="${open}"`);
      expect(scoped).toContain(
        "Remembers <b>Chicago · 2021</b> · 1 number · 1 caveat"
      );
      const unscoped = memory(open, {
        scope: null,
        facts: [{ ...fact, where: "", when: "" }],
        caveats: [],
      });
      expect(unscoped).toContain("Remembers 1 number</span>");
      expect(unscoped).not.toMatch(/no scope|Scope in focus|Incidents ·/);
      if (open) {
        expect(scoped).toContain("Scope in focus</span><b>Chicago · 2021</b>");
        expect(unscoped).toContain("Incidents</span>");
        expect(unscoped).toContain("Clear this memory");
      } else {
        expect(scoped).not.toContain('class="mem"');
        expect(unscoped).not.toContain("Clear this memory");
      }
    }
  );

  it("shows both estimates, every fact and caveat, and a chip only for an available source", () => {
    const html = memory(
      true,
      {
        ...thread.ledger,
        facts: [
          fact,
          { ...fact, label: "Fatal", value: "17", sourceId: "gone" },
        ],
        caveats: ["Partial year", "Missing age"],
      },
      selection
    );
    expect(html).toContain("2 numbers · 2 caveats");
    expect(html).toContain(
      "about <b>108</b> tokens. The full transcript with its query results is about <b>1,234</b>. Both are estimates."
    );
    expect(html).toContain("Incidents · Chicago · 2021");
    expect(html).toContain(
      'data-m="answer" data-ev="total" data-unv="0" aria-pressed="true"'
    );
    expect(html).toContain(">4,512</button>");
    expect(html).toContain("Fatal · Chicago · 2021</span><b>17</b>");
    for (const title of ["Partial year", "Missing age"])
      expect(html).toContain(`${title}</span><small>said once</small>`);
    expect(html).toContain("Clear this memory");
  });

  it("explains the cleared state and keeps caveat-only memory accessible", () => {
    expect(memory(true, empty.ledger)).toContain(
      "Nothing remembered yet in this thread"
    );
    expect(memory(true, empty.ledger)).not.toContain("Clear this memory");
    expect(
      memory(true, { ...empty.ledger, caveats: ["Missing age"] })
    ).toContain("Remembers 0 numbers · 1 caveat");
  });
});

describe("StartScreen", () => {
  const coverage: CityCoverage[] = [
    {
      id: "chi",
      name: "Chicago",
      firstYear: 2020,
      lastYear: 2021,
      incidents: 1234,
      missing: null,
    },
    {
      id: "nyc",
      name: "New York",
      firstYear: 2019,
      lastYear: 2022,
      incidents: 2345,
      missing: "No fatal flag, sex or age",
    },
  ];
  it("positions inclusive years on one axis, with counts and city-specific warnings", () => {
    const html = renderToStaticMarkup(
      createElement(StartScreen, { ...props, coverage, totalIncidents: 3579 })
    );
    expect(html).toContain("What the data covers</b><span>3,579 incidents");
    expect(html).toContain("<i>2019</i><i>2022</i>");
    expect(html).toContain('data-city="chi" title="Show Chicago on the map"');
    expect(html).toContain('style="left:25.00%;width:50.00%"');
    expect(html).toContain('2020–2021</span><span class="n">1,234</span>');
    expect(html).toContain('data-city="nyc"');
    expect(html).toContain('style="left:0.00%;width:100.00%"');
    expect(html.match(/class="miss"/g)).toHaveLength(1);
    expect(html).toContain("No fatal flag, sex or age");
  });

  it("keeps the lead and all five questions when coverage has not loaded", () => {
    const html = renderToStaticMarkup(createElement(StartScreen, props));
    expect(html).toContain("What do you want to know?");
    expect(html).toContain(
      "Ask in your own words. I read the cities and the years from your question, and I say which ones I used."
    );
    expect(html).toContain("Coverage is not loaded yet.");
    expect(html).not.toMatch(/cov-row|cov-axis|0 incidents|NaN|Infinity/);
    expect(html).toContain("Try one");
    const questions = [
      "How many shootings were recorded in Chicago in 2021, and what share were fatal?",
      "Compare New York and Chicago: incidents in 2019 and 2020",
      "Which month had the most incidents in Philadelphia in 2022?",
      "Top 5 tracts in Chicago in 2022",
      "How many incidents in Dallas in 2022?",
    ];
    for (const q of questions) {
      expect(html).toContain(`data-q="${q}"`);
      expect(html).toContain(`<small>${q}</small>`);
    }
  });
});

describe("SourceSheet", () => {
  function sheet(message: AssistantMessage, number = source) {
    return renderToStaticMarkup(
      createElement(SourceSheet, { ...props, message, source: number })
    );
  }
  it.each([
    [true, "full", "ok", "Checked against the rows"],
    [false, "quick", "info", "Not checked · Quick runs no check"],
    [false, "full", "warn", "Unverified"],
  ] as const)(
    "shows checked=%s, depth=%s as a text label",
    (checked, depth, tone, label) => {
      const html = sheet({ ...answer, checked, depth });
      expect(html).toContain(`class="pill ${tone}"`);
      expect(html).toContain(label);
      expect(html).toContain(
        'role="dialog" aria-label="Source of this number"'
      );
      expect(html).toContain('aria-label="Close the source"');
      expect(html).toContain(
        "No query text is shown. The server reads these fields from the query that ran, and sends only the fields."
      );
      expect(html).not.toContain("Show this scope on the map");
    }
  );
  it("renders measured fields only, and offers the map when the answer has one", () => {
    const data = { ...source, sql: "SELECT * FROM incidents" };
    const html = sheet(
      {
        ...answer,
        map: { label: "Chicago", action: { action: "flyTo", params: {} } },
      },
      data
    );
    expect(html).toContain("<b>4,512</b>");
    for (const [name, value] of Object.entries({
      Measure: "Incidents",
      Data: "Incident records",
      Cities: "Chicago, New York",
      Period: "2021",
      Filter: "None",
      "Grouped by": "City",
      Result: "2 rows",
    })) {
      expect(html).toContain(`<dt>${name}</dt><dd>${value}</dd>`);
    }
    expect(html).not.toContain("SELECT");
    expect(html).toContain(
      'data-m="answer" data-ev="total">Show this scope on the map'
    );
  });
  it("distinguishes null fields from zero and singular row counts", () => {
    const html = sheet(answer, {
      ...source,
      dataset: null,
      cities: null,
      period: null,
      filter: null,
      groupedBy: null,
      rows: null,
    });
    expect(html.match(/<dd>Not sent by the server yet<\/dd>/g)).toHaveLength(6);
    expect(sheet(answer, { ...source, rows: 0 })).toContain("<dd>0 rows</dd>");
    expect(sheet(answer, { ...source, rows: 1 })).toContain("<dd>1 row</dd>");
  });
});

describe("Resizer", () => {
  it("exposes the current width and limits on the keyboard separator", () => {
    const html = renderToStaticMarkup(
      createElement(Resizer, { width: 460, onResize: vi.fn() })
    );
    for (const attr of [
      'role="separator"',
      'aria-orientation="vertical"',
      'aria-label="Resize the Insights panel"',
      'tabindex="0"',
      'aria-valuemin="360"',
      'aria-valuemax="720"',
      'aria-valuenow="460"',
    ])
      expect(html).toContain(attr);
  });
  it("uses 24px arrow steps and only drags a captured pointer, respecting both limits and the map", ({
    onTestFinished,
  }) => {
    const onResize = vi.fn();
    const handlers = Resizer({ width: 460, onResize }).props;
    const preventDefault = vi.fn();
    const viewport = { innerWidth: 1400 };
    vi.stubGlobal("window", viewport);
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    const currentTarget = {
      setPointerCapture: vi.fn(),
      hasPointerCapture: (id: number) => id === 1,
    };
    for (const key of ["ArrowLeft", "ArrowRight", "Enter"])
      handlers.onKeyDown({ key, preventDefault });
    expect(preventDefault).toHaveBeenCalledTimes(2);
    handlers.onPointerDown({ pointerId: 1, button: 0, currentTarget });
    expect(currentTarget.setPointerCapture).toHaveBeenCalledWith(1);
    function drag(clientX: number, pointerId = 1) {
      handlers.onPointerMove({ currentTarget, pointerId, clientX });
    }
    drag(900, 2);
    drag(900.4);
    drag(10);
    drag(1300);
    viewport.innerWidth = 900;
    drag(10);
    viewport.innerWidth = 860;
    drag(10);
    expect(onResize.mock.calls).toEqual([
      [484],
      [436],
      [497],
      [720],
      [360],
      [520],
    ]);
  });
});

// These views are pure. Exercise their button callbacks without a browser.
function press(node: React.ReactNode, action: string, index = 0) {
  const buttons: Array<() => void> = [];
  function visit(child: React.ReactNode) {
    if (
      !isValidElement<{
        children?: React.ReactNode;
        "data-action"?: string;
        onClick?: () => void;
      }>(child)
    )
      return;
    if (child.props["data-action"] === action && child.props.onClick)
      buttons.push(child.props.onClick);
    Children.forEach(child.props.children, visit);
  }
  visit(node);
  buttons[index]();
}

it("routes each menu control to its own thread action", () => {
  const menu = ThreadMenu(props);
  press(menu, "thread");
  press(menu, "thread-delete", 1);
  press(menu, "thread-new");
  expect(props.onSwitchThread).toHaveBeenCalledWith(empty.id);
  expect(props.onDeleteThread).toHaveBeenCalledWith(thread.id);
  expect(props.onNewThread).toHaveBeenCalledOnce();
});

it("sends a city id or the full starter question", () => {
  const start = StartScreen({
    ...props,
    coverage: [
      {
        id: "chi",
        name: "Chicago",
        firstYear: 2021,
        lastYear: 2021,
        incidents: 0,
        missing: null,
      },
    ],
  });
  press(start, "fly");
  press(start, "ask", 3);
  expect(props.onFlyToCity).toHaveBeenCalledWith("chi");
  expect(props.onAsk).toHaveBeenCalledWith("Top 5 tracts in Chicago in 2022");
});

it("toggles memory and its linked source, clears memory and maps the selected number", () => {
  const onToggle = vi.fn();
  const controls = { ...props, thread, open: true, onToggle };
  const bar = MemoryBar(controls);
  press(bar, "mem");
  press(bar, "mem-clear");
  press(bar, "src");
  expect(onToggle).toHaveBeenCalledOnce();
  expect(props.onClearMemory).toHaveBeenCalledOnce();
  expect(props.onOpenSource).toHaveBeenCalledWith(answer.id, source.id);
  press(MemoryBar({ ...controls, openSource: selection }), "src");
  expect(props.onCloseSource).toHaveBeenCalledOnce();
  const message: AssistantMessage = {
    ...answer,
    map: { label: "Chicago", action: { action: "flyTo", params: {} } },
  };
  const sheet = SourceSheet({ ...props, message, source });
  press(sheet, "src-map");
  press(sheet, "src-close");
  expect(props.onShowSourceOnMap).toHaveBeenCalledWith(answer.id, source.id);
  expect(props.onCloseSource).toHaveBeenCalledTimes(2);
});
