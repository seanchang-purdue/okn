import type { HeatmapQuery } from "../../utils/map/heatmap";
import type { FilterValues } from "../stage/Toolbar";

// No year chosen means the last 3 years: the period that the map opens on.
// The menu, the request and the legend all read it from here, so that they
// cannot name different periods for one state.
export const RECENT = "Last 3 years";

export const NO_FILTERS: FilterValues = {
  fatalOnly: false,
  fromYear: null,
  toYear: null,
};

export const filtersAreActive = (filters: FilterValues) =>
  filters.fatalOnly || filters.fromYear !== null || filters.toYear !== null;

const chosenYears = (filters: FilterValues): [number, number] | null => {
  const from = filters.fromYear ?? filters.toYear;
  const to = filters.toYear ?? filters.fromYear;
  return from === null || to === null ? null : [from, to];
};

export const periodOf = (filters: FilterValues) => {
  const years = chosenYears(filters);
  if (!years) return RECENT;
  return years[0] === years[1] ? String(years[0]) : `${years[0]}–${years[1]}`;
};

const day = (date: Date) => date.toISOString().slice(0, 10);

/**
 * The request for the incident points of a filter state, and the label of the
 * map badge (null when no filter is set).
 *
 * Chosen years name one city, because one request for every city and every
 * year exhausts the server's memory. The last 3 years are small enough to
 * load for every city, with or without the fatal filter.
 */
export function incidentRequest(
  filters: FilterValues,
  city: { name: string; sourceCity: string },
  today: Date
): { query: HeatmapQuery; label: string | null } {
  const fatal = filters.fatalOnly ? { fatal_only: true } : {};
  const years = chosenYears(filters);
  if (!years) {
    const from = new Date(today);
    from.setFullYear(today.getFullYear() - 3);
    return {
      query: { start_date: day(from), end_date: day(today), ...fatal },
      label: filters.fatalOnly ? `${RECENT} · fatal only` : null,
    };
  }
  return {
    query: {
      source_city: city.sourceCity,
      start_date: `${years[0]}-01-01`,
      end_date: `${years[1]}-12-31`,
      ...fatal,
    },
    label: `${city.name} · ${periodOf(filters)}${filters.fatalOnly ? " · fatal only" : ""}`,
  };
}
