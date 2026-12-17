"use client";

import { useCallback, useState } from "react";
import { Icon } from "../Icon";
import { FloatingMenu, Menu } from "./Menu";

export interface SearchProps {
  query: string;
  results: Array<{ id: string; label: string; detail?: string }>;
  loading: boolean;
  onQuery(q: string): void;
  /** "ask" selects the assistant with the current query. */
  onPick(id: string): void;
}

export interface LayerToggle {
  id: string;
  label: string;
  detail?: string;
  on: boolean;
}

export interface FilterValues {
  fatalOnly: boolean;
  fromYear: number | null;
  toYear: number | null;
}

interface ToolbarProps {
  search: SearchProps;
  layers: LayerToggle[];
  onToggleLayer(id: string): void;
  filters: FilterValues;
  onFilters(next: FilterValues): void;
  filtersActive: boolean;
  dataCubeHref: string;
}

export function ToolsMenu({
  layers,
  onToggleLayer,
}: Pick<ToolbarProps, "layers" | "onToggleLayer">) {
  return (
    <>
      <p className="menu-h">Layer</p>
      {layers.map((layer) => (
        <label className="opt" key={layer.id}>
          <input
            type="checkbox"
            role="switch"
            name="layer"
            value={layer.id}
            checked={layer.on}
            onChange={() => onToggleLayer(layer.id)}
          />
          <span>
            {layer.label}
            {layer.detail && <small>{layer.detail}</small>}
          </span>
        </label>
      ))}
    </>
  );
}

const firstYear = 2006;
const lastYear = 2026;
const years = Array.from(
  { length: lastYear - firstYear + 1 },
  (_, i) => firstYear + i
);

export function orderYears(filters: FilterValues): FilterValues {
  const { fromYear, toYear } = filters;
  return fromYear !== null && toYear !== null && fromYear > toYear
    ? { ...filters, fromYear: toYear, toYear: fromYear }
    : filters;
}

/**
 * A picked year sets both bounds, so the filter holds the years that the menu
 * shows. No year (null) goes back to the last 3 years.
 */
export function changeYear(
  filters: FilterValues,
  key: "fromYear" | "toYear",
  year: number | null
): FilterValues {
  if (year === null) {
    return { fatalOnly: filters.fatalOnly, fromYear: null, toYear: null };
  }
  return orderYears({
    fatalOnly: filters.fatalOnly,
    fromYear: filters.fromYear ?? firstYear,
    toYear: filters.toYear ?? lastYear,
    [key]: year,
  });
}

export function FiltersMenu({
  filters,
  onFilters,
  close,
}: Pick<ToolbarProps, "filters" | "onFilters"> & { close?(): void }) {
  return (
    <>
      <p className="menu-h">Map filters</p>
      <p className="menu-note">
        These change the map only. The assistant reads the scope from your
        question, never from here.
      </p>
      <div className="menu-row">
        {(["fromYear", "toYear"] as const).map((key) => {
          const start = key === "fromYear";
          // With no year chosen the map shows the last 3 years, up to today.
          const recent = filters.fromYear === null && filters.toYear === null;
          return (
            <label key={key}>
              {start ? "From" : "To"}
              <select
                className="input"
                id={start ? "fy0" : "fy1"}
                value={filters[key] ?? ""}
                onChange={(event) => {
                  const { value } = event.currentTarget;
                  onFilters(
                    changeYear(filters, key, value === "" ? null : Number(value))
                  );
                }}
              >
                {(start || recent) && (
                  <option value="">{start ? "Last 3 years" : "Today"}</option>
                )}
                {years.map((year) => (
                  <option key={year} value={year}>
                    {year}
                  </option>
                ))}
              </select>
            </label>
          );
        })}
      </div>
      <label className="opt">
        <input
          type="checkbox"
          id="ffatal"
          checked={filters.fatalOnly}
          onChange={(event) =>
            onFilters({ ...filters, fatalOnly: event.currentTarget.checked })
          }
        />
        <span>
          Fatal incidents only<small>New York has no fatal flag</small>
        </span>
      </label>
      <button
        type="button"
        className="btn sm"
        data-action="filters-reset"
        onClick={() => {
          onFilters({ fromYear: null, toYear: null, fatalOnly: false });
          close?.();
        }}
      >
        Last 3 years, all incidents
      </button>
    </>
  );
}

export function firstResult({ query, results, loading }: SearchProps) {
  if (loading || !query.trim()) return undefined;
  return results[0]?.id ?? "ask";
}

export function pickResult(search: SearchProps, id: string) {
  search.onPick(id);
  if (id === "ask") search.onQuery("");
}

export function SearchResults({
  query,
  loading,
  results,
  onPick,
}: SearchProps) {
  return (
    <>
      <p className="menu-h">Places in the data</p>
      {loading ? (
        <p className="menu-note" role="status">
          Searching…
        </p>
      ) : (
        results.map((result) => {
          const tract = result.label.startsWith("Tract ");
          return (
            <button
              type="button"
              className="res"
              key={result.id}
              data-action={tract ? "fly-tract" : "fly"}
              onClick={() => onPick(result.id)}
            >
              <Icon name={tract ? "grid" : "pin"} size={14} />
              <span>
                {result.label}
                {result.detail && <small>{result.detail}</small>}
              </span>
            </button>
          );
        })
      )}
      <button
        type="button"
        className="res"
        data-action="ask"
        onClick={() => onPick("ask")}
      >
        <Icon name="msgs" size={14} />
        <span>
          Ask the assistant<small>“{query.trim()}”</small>
        </span>
      </button>
      <p className="menu-note">
        Street addresses need the Mapbox search of the live app.
      </p>
    </>
  );
}

function Search(props: SearchProps) {
  const [anchor, setAnchor] = useState<HTMLInputElement | null>(null);
  const close = useCallback(() => setAnchor(null), []);
  const open = !!anchor && !!props.query.trim();

  function pick(id: string) {
    anchor?.focus({ preventScroll: true });
    close();
    pickResult(props, id);
  }

  return (
    <>
      <label className="float search">
        <Icon name="search" />
        <input
          id="search"
          placeholder="Search city or tract"
          aria-label="Search a city or a census tract"
          autoComplete="off"
          value={props.query}
          aria-controls={open ? "search-results" : undefined}
          onFocus={(event) => setAnchor(event.currentTarget)}
          onBlur={() => {
            if (!open) close();
          }}
          onChange={(event) => {
            setAnchor(event.currentTarget);
            props.onQuery(event.currentTarget.value);
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Escape" && !open) event.currentTarget.blur();
            if (!open) return;
            if (event.key === "Enter") {
              event.preventDefault();
              const first = firstResult(props);
              if (first !== undefined) pick(first);
            }
            if (event.key === "ArrowDown") {
              event.preventDefault();
              document
                .querySelector<HTMLButtonElement>("#search-results .res")
                ?.focus();
            }
          }}
        />
      </label>
      {open && (
        <FloatingMenu id="search-results" anchor={anchor} onClose={close}>
          <SearchResults {...props} onPick={pick} />
        </FloatingMenu>
      )}
    </>
  );
}

export function Toolbar({
  search,
  layers,
  onToggleLayer,
  filters,
  onFilters,
  filtersActive,
  dataCubeHref,
}: ToolbarProps) {
  return (
    <div className="toolbar">
      <Search {...search} />
      <div className="float tools" role="group" aria-label="Map tools">
        <Menu
          action="tools"
          label="Tools"
          button={
            <>
              <Icon name="layers" size={15} />
              <span className="lbl">Tools</span>
            </>
          }
        >
          {() => <ToolsMenu layers={layers} onToggleLayer={onToggleLayer} />}
        </Menu>
        <Menu
          action="filters"
          label={filtersActive ? "Filters active" : "Filters"}
          button={
            <>
              <Icon name="filter" size={15} />
              <span className="lbl">Filters</span>
              <i className="dot" id="filters-dot" hidden={!filtersActive} />
            </>
          }
        >
          {(close) => (
            <FiltersMenu
              filters={filters}
              onFilters={onFilters}
              close={close}
            />
          )}
        </Menu>
        <a
          className="tb"
          href={dataCubeHref}
          data-action="datacube"
          aria-label="Data Cube"
        >
          <Icon name="grid" size={15} />
          <span className="lbl">Data Cube</span>
        </a>
      </div>
    </div>
  );
}
