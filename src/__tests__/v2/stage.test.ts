import { createElement as h, type ComponentProps } from "react";
import { renderToStaticMarkup as render } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  AskBox,
  askKeyAction,
  DepthMenu,
  Legend,
  LoadingBadge,
  MapBadge,
  OpenPanelButton,
  Toolbar,
  ZoomButtons,
} from "@/v2/stage";
import {
  FiltersMenu,
  SearchResults,
  ToolsMenu,
  orderYears,
  changeYear,
  firstResult,
  pickResult,
} from "@/v2/stage/Toolbar";
import { submitQuestion, questionHeight } from "@/v2/stage/AskBox";
import { listenForDismissal, menuPosition } from "@/v2/stage/Menu";

const toolbar: ComponentProps<typeof Toolbar> = {
  search: {
    query: "chi",
    loading: false,
    results: [
      { id: "chicago", label: "Chicago", detail: "City · 2010–2025" },
      { id: "1301", label: "Tract 1301", detail: "Census tract · Chicago" },
    ],
    onQuery: vi.fn(),
    onPick: vi.fn(),
  },
  layers: [
    {
      id: "heat",
      label: "Heatmap",
      detail: "Density, then points when you zoom in",
      on: true,
    },
    { id: "points", label: "Points", on: false },
  ],
  onToggleLayer: vi.fn(),
  filters: { fatalOnly: false, fromYear: null, toYear: null },
  onFilters: vi.fn(),
  filtersActive: false,
  dataCubeHref: "/cube?year=2021&city=chi",
};

describe("Map toolbar", () => {
  it("renders a controlled search, two closed buttons and a Data Cube link", () => {
    const html = render(h(Toolbar, toolbar));
    expect(html).toContain('<div class="toolbar"><label class="float search">');
    expect(html).toContain('placeholder="Search city or tract"');
    expect(html).toContain('aria-label="Search a city or a census tract"');
    expect(html).toContain('autoComplete="off"');
    expect(html).toContain('value="chi"');
    expect(html).toContain(
      'class="float tools" role="group" aria-label="Map tools"'
    );
    expect(
      html.match(/aria-haspopup="true" aria-expanded="false"/g)
    ).toHaveLength(2);
    expect(html).toContain('<span class="lbl">Tools</span>');
    expect(html).toContain('<span class="lbl">Filters</span>');
    expect(html).toMatch(
      /<a [^>]*class="tb"[^>]*href="\/cube\?year=2021&amp;city=chi"/
    );
    expect(html).toContain('<span class="lbl">Data Cube</span></a>');
    expect(html).not.toMatch(
      /class="menu"|Places in the data|Base map|Demo|SQL/i
    );
    expect(html).toContain('id="filters-dot" hidden=""');
    expect(html).toContain('aria-label="Filters"');
  });

  it("announces active filters even when the text labels are hidden", () => {
    const html = render(h(Toolbar, { ...toolbar, filtersActive: true }));
    expect(html).toContain('aria-label="Filters active"');
    expect(html).toContain('<i class="dot" id="filters-dot"></i>');
  });

  it("shows the supplied layers as independent switches", () => {
    const html = render(h(ToolsMenu, toolbar));
    expect(html).toContain('<p class="menu-h">Layer</p>');
    expect(html.match(/role="switch"/g)).toHaveLength(2);
    expect(html.match(/checked=""/g)).toHaveLength(1);
    expect(html).toMatch(
      /<input [^>]*checked=""[^>]*\/><span>Heatmap<small>Density, then points when you zoom in<\/small>/
    );
    expect(html).toContain("<span>Points</span>");
    expect(html).not.toMatch(/Base map|Mapbox|Stand-in|Demo|radio/);
  });

  it("opens on the period that the map shows, with the scope note and a reset", () => {
    const html = render(h(FiltersMenu, toolbar));
    expect(html).toContain('<p class="menu-h">Map filters</p>');
    expect(html).toContain(
      "These change the map only. The assistant reads the scope from your question, never from here."
    );
    expect(html).toContain(
      '<div class="menu-row"><label>From<select class="input" id="fy0">'
    );
    expect(html).toContain('<label>To<select class="input" id="fy1">');
    // The map opens on the last 3 years, so the menu must not read 2006 to 2026.
    expect(html.match(/selected="">[^<]+/g)).toEqual([
      'selected="">Last 3 years',
      'selected="">Today',
    ]);
    expect(html.match(/<option /g)).toHaveLength(44);
    expect(html).toContain(
      "Fatal incidents only<small>New York has no fatal flag</small>"
    );
    expect(html).not.toContain("checked=");
    expect(html).toContain("Last 3 years, all incidents</button>");
    expect(html).not.toContain("All years");
  });

  it("reflects both bounds and fatal status and sorts crossed years", () => {
    const filters = { fatalOnly: true, fromYear: 2019, toYear: 2023 };
    const html = render(h(FiltersMenu, { ...toolbar, filters }));
    expect(html.match(/selected="">[^<]+/g)).toEqual([
      'selected="">2019',
      'selected="">2023',
    ]);
    // "Today" belongs to the last 3 years only.
    expect(html.match(/<option /g)).toHaveLength(43);
    expect(html).not.toContain("Today");
    expect(html).toMatch(/<input [^>]*id="ffatal"[^>]*checked=""/);
    expect(orderYears({ ...filters, fromYear: 2023, toYear: 2019 })).toEqual(
      filters
    );
    expect(orderYears({ ...filters, fromYear: null })).toEqual({
      ...filters,
      fromYear: null,
    });
    expect(orderYears({ ...filters, toYear: null })).toEqual({
      ...filters,
      toYear: null,
    });
  });

  it("shows the whole range as years when the reader chose it", () => {
    const filters = { fatalOnly: false, fromYear: 2006, toYear: 2026 };
    const html = render(h(FiltersMenu, { ...toolbar, filters }));
    expect(html.match(/selected="">[^<]+/g)).toEqual([
      'selected="">2006',
      'selected="">2026',
    ]);
  });

  it("stores the years a reader picks, and the last 3 years as no year", () => {
    const recent = { fromYear: null, toYear: null, fatalOnly: true };
    // The first and the last year are choices like any other.
    expect(changeYear(recent, "fromYear", 2006)).toEqual({
      fromYear: 2006,
      toYear: 2026,
      fatalOnly: true,
    });
    expect(changeYear(recent, "toYear", 2020)).toEqual({
      fromYear: 2006,
      toYear: 2020,
      fatalOnly: true,
    });
    const filters = { fromYear: 2021, toYear: 2024, fatalOnly: true };
    expect(changeYear(filters, "fromYear", 2006)).toEqual({
      ...filters,
      fromYear: 2006,
    });
    expect(changeYear(filters, "toYear", 2026)).toEqual({
      ...filters,
      toYear: 2026,
    });
    expect(changeYear({ ...filters, toYear: 2006 }, "fromYear", 2010)).toEqual({
      fromYear: 2006,
      toYear: 2010,
      fatalOnly: true,
    });
    for (const key of ["fromYear", "toYear"] as const) {
      expect(changeYear(filters, key, null)).toEqual(recent);
    }
  });

  it("shows supplied places and the assistant option and escapes their text", () => {
    const search = { ...toolbar.search, query: " <chi> " };
    const html = render(h(SearchResults, search));
    expect(html).toContain('<p class="menu-h">Places in the data</p>');
    expect(html).toContain("Chicago<small>City · 2010–2025</small>");
    expect(html).toContain("Tract 1301<small>Census tract · Chicago</small>");
    expect(html).toContain("Ask the assistant<small>“&lt;chi&gt;”</small>");
    expect(html).toContain(
      "Street addresses need the Mapbox search of the live app."
    );
    expect(firstResult(search)).toBe("chicago");
    expect(firstResult({ ...search, results: [] })).toBe("ask");
    expect(firstResult({ ...search, query: "  " })).toBeUndefined();
  });

  it("does not pick stale places while search is loading", () => {
    const search = { ...toolbar.search, loading: true };
    const html = render(h(SearchResults, search));
    expect(html).toContain("Searching…");
    expect(html).not.toContain("Chicago");
    expect(firstResult(search)).toBeUndefined();
  });

  it("keeps a place search and clears the query after handing it to the assistant", () => {
    const search = { ...toolbar.search, onPick: vi.fn(), onQuery: vi.fn() };
    pickResult(search, "chicago");
    expect(search.onPick).toHaveBeenCalledWith("chicago");
    expect(search.onQuery).not.toHaveBeenCalled();
    pickResult(search, "ask");
    expect(search.onPick).toHaveBeenLastCalledWith("ask");
    expect(search.onPick).toHaveBeenCalledBefore(search.onQuery);
    expect(search.onQuery.mock.calls).toEqual([[""]]);
  });
});

describe("Floating menus", () => {
  it("leaves a six-pixel gap, opens up below 60% and clamps both sides", () => {
    const position = (left: number, top: number) =>
      menuPosition({ left, top, bottom: top + 34 }, 320, 800, 600);
    expect(position(15, 19)).toEqual({ left: 15, top: 59 });
    expect(position(-5, 360)).toEqual({ left: 8, top: 400 });
    expect(position(700, 520)).toEqual({ left: 472, bottom: 86 });
  });

  it("returns focus on outside press and Escape, ignores inside presses and removes listeners", () => {
    const events = new EventTarget();
    const inside = new Event("pointerdown");
    const close = vi.fn();
    const remove = listenForDismissal(events, (e) => e === inside, close);
    const escape = Object.assign(new Event("keydown"), { key: "Escape" });
    events.dispatchEvent(inside);
    events.dispatchEvent(Object.assign(new Event("keydown"), { key: "Enter" }));
    events.dispatchEvent(
      Object.assign(new Event("keydown"), { key: "Escape", isComposing: true })
    );
    expect(close).not.toHaveBeenCalled();
    events.dispatchEvent(escape);
    events.dispatchEvent(new Event("pointerdown"));
    expect(close.mock.calls).toEqual([[true], [true]]);
    events.dispatchEvent(new Event("focusin"));
    expect(close).toHaveBeenLastCalledWith(false);
    remove();
    events.dispatchEvent(escape);
    events.dispatchEvent(new Event("pointerdown"));
    expect(close).toHaveBeenCalledTimes(3);
  });
});

const ask: ComponentProps<typeof AskBox> = {
  value: "What happened?",
  onChange: vi.fn(),
  onSubmit: vi.fn(),
  onStop: vi.fn(),
  busy: false,
  depth: "full",
  onDepth: vi.fn(),
  placeholder: "Ask about Chicago…",
};

describe("Ask box", () => {
  it.each(["full", "quick"] as const)(
    "shows %s and the send button while idle",
    (depth) => {
      const label = depth === "full" ? "Full" : "Quick";
      const html = render(h(AskBox, { ...ask, depth }));
      expect(html).toContain('<form class="ask" id="ask"');
      expect(html).toContain(
        'rows="1" aria-label="Your question" placeholder="Ask about Chicago…"'
      );
      expect(html).toContain(">What happened?</textarea>");
      expect(html).toContain(`aria-label="Depth: ${label}. Change the depth"`);
      expect(html).toContain('aria-haspopup="true" aria-expanded="false"');
      expect(html).toContain(`</svg>${label}<svg`);
      expect(html).toContain('data-mode="ask"');
      expect(html).toContain('aria-label="Send the question"');
      expect(html).toContain("M12 19V5M5 12l7-7 7 7");
      expect(html).not.toContain("Stop the answer");
    }
  );

  it.each(["full", "quick"] as const)(
    "offers both depths and selects %s",
    (depth) => {
      const html = render(h(DepthMenu, { ...ask, depth }));
      expect(html).toContain(
        '<p class="menu-h">How deep the assistant goes</p>'
      );
      expect(html).toContain(
        "Full<small>Plans, queries and checks every number. About 30 s.</small>"
      );
      expect(html).toContain(
        "Quick<small>Queries and writes. No check. About 5 s.</small>"
      );
      expect(html.match(/type="radio"/g)).toHaveLength(2);
      expect(html.match(/checked=""/g)).toHaveLength(1);
      expect(html).toMatch(
        new RegExp(`<input [^>]*checked=""[^>]*value="${depth}"`)
      );
    }
  );

  it("keeps Stop available while busy, even with input disabled", () => {
    const html = render(h(AskBox, { ...ask, busy: true, disabled: true }));
    expect(html).toMatch(/<textarea [^>]*disabled=""/);
    expect(html).toContain('data-mode="stop"');
    expect(html).toContain('aria-label="Stop the answer"');
    expect(html).toContain('<rect x="7" y="7" width="10" height="10"');
    expect(html).not.toMatch(
      /Send the question|<button class="send"[^>]*disabled/
    );
    expect(render(h(AskBox, { ...ask, disabled: true }))).toMatch(
      /<button class="send"[^>]*disabled/
    );
  });

  it("ignores empty and disabled submissions, sends a question once and stops without clearing the draft", () => {
    const props = {
      ...ask,
      onSubmit: vi.fn(),
      onStop: vi.fn(),
      onChange: vi.fn(),
    };
    submitQuestion({ ...props, value: " \n " });
    submitQuestion({ ...props, disabled: true });
    expect(props.onSubmit).not.toHaveBeenCalled();
    submitQuestion(props);
    submitQuestion({ ...props, busy: true });
    expect(props.onSubmit).toHaveBeenCalledOnce();
    expect(props.onStop).toHaveBeenCalledOnce();
    expect(props.onChange.mock.calls).toEqual([[""]]);
  });

  it("caps growth at 120 px and restores the initial height when cleared", () => {
    expect(questionHeight("one", 36)).toBe("36px");
    expect(questionHeight("one\ntwo", 56)).toBe("56px");
    expect(questionHeight("many lines", 186)).toBe("120px");
    expect(questionHeight("", 186)).toBe("");
  });

  it.each([
    ["Enter", false, false, "   Hi  ", false, "send"],
    ["Enter", false, false, " \n ", false, "none"],
    ["Enter", false, false, "", false, "none"],
    ["Enter", false, false, "Hi", true, "none"],
    ["Enter", true, false, "Hi", false, "newline"],
    ["Enter", true, false, "", true, "newline"],
    ["Enter", false, true, "你好", false, "none"],
    ["Enter", true, true, "你好", false, "none"],
    ["Tab", false, false, "Hi", false, "none"],
  ] as const)(
    "handles %s shift=%s composing=%s value=%s busy=%s",
    (key, shiftKey, isComposing, value, busy, expected) => {
      expect(askKeyAction({ key, shiftKey, isComposing }, value, busy)).toBe(
        expected
      );
    }
  );
});

describe("Map controls", () => {
  it.each([null, 0, 49762])(
    "shows the scope and density scale with count %s",
    (count) => {
      const suffix =
        count === null ? "" : ` · ${count.toLocaleString("en-US")} incidents`;
      const badge = render(
        h(MapBadge, { label: "Chicago · 2021", count, onReset: vi.fn() })
      );
      expect(badge).toContain('class="float mapbadge" id="mapbadge"');
      expect(badge).toContain(`<span><b>Chicago · 2021</b>${suffix}</span>`);
      expect(badge).toContain("Reset map</button>");
      const legend = render(
        h(Legend, { title: "Incident density", period: "2006–2026", count })
      );
      expect(legend).toContain(
        '<div class="bl"><div class="float legend" id="legend">'
      );
      expect(legend).toContain(
        '<b>Incident density</b><span class="ramp">fewer<i style="background:linear-gradient'
      );
      expect(legend).toContain(
        `</i>more</span><span class="muted">2006–2026${suffix}</span>`
      );
    }
  );

  it("labels zoom, loading and the Insights button", () => {
    const zoom = render(h(ZoomButtons, { onZoom: vi.fn() }));
    expect(zoom).toContain('class="float zoom"');
    expect(zoom).toContain('data-d="1" aria-label="Zoom in"');
    expect(zoom).toContain('data-d="-1" aria-label="Zoom out"');
    expect(
      render(h(LoadingBadge, { text: "Loading the incident records…" }))
    ).toContain(
      'class="float loading" id="loading">Loading the incident records…'
    );
    const panel = render(h(OpenPanelButton, { onOpen: vi.fn() }));
    expect(panel).toContain('class="float tb open-ins"');
    expect(panel).toContain("</svg>Insights</button>");
  });
});
