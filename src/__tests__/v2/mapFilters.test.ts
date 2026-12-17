import { describe, expect, it } from "vitest";
import {
  NO_FILTERS,
  filtersAreActive,
  incidentRequest,
  periodOf,
} from "@/v2/app/mapFilters";

const philadelphia = { name: "Philadelphia", sourceCity: "philadelphia" };
const today = new Date("2026-12-17T12:00:00Z");

describe("the request behind the map filters", () => {
  it("loads the last 3 years of every city when no filter is set", () => {
    expect(filtersAreActive(NO_FILTERS)).toBe(false);
    expect(periodOf(NO_FILTERS)).toBe("Last 3 years");
    expect(incidentRequest(NO_FILTERS, philadelphia, today)).toEqual({
      query: { start_date: "2023-12-17", end_date: "2026-12-17" },
      label: null,
    });
  });

  it("keeps the period when only the fatal filter is set", () => {
    const filters = { ...NO_FILTERS, fatalOnly: true };
    expect(filtersAreActive(filters)).toBe(true);
    expect(periodOf(filters)).toBe("Last 3 years");
    expect(incidentRequest(filters, philadelphia, today)).toEqual({
      query: {
        start_date: "2023-12-17",
        end_date: "2026-12-17",
        fatal_only: true,
      },
      label: "Last 3 years · fatal only",
    });
  });

  it("asks one city for the chosen years, with and without the fatal filter", () => {
    const filters = { fatalOnly: false, fromYear: 2006, toYear: 2026 };
    expect(periodOf(filters)).toBe("2006–2026");
    expect(incidentRequest(filters, philadelphia, today)).toEqual({
      query: {
        source_city: "philadelphia",
        start_date: "2006-01-01",
        end_date: "2026-12-31",
      },
      label: "Philadelphia · 2006–2026",
    });
    expect(
      incidentRequest({ ...filters, fatalOnly: true, fromYear: 2022, toYear: 2022 }, philadelphia, today)
    ).toEqual({
      query: {
        source_city: "philadelphia",
        start_date: "2022-01-01",
        end_date: "2022-12-31",
        fatal_only: true,
      },
      label: "Philadelphia · 2022 · fatal only",
    });
  });

  it("names the same period that it requests, for every filter state", () => {
    const years = [null, 2006, 2015, 2023, 2026];
    for (const fatalOnly of [false, true]) {
      for (const fromYear of years) {
        for (const toYear of years) {
          const filters = { fatalOnly, fromYear, toYear };
          const { query } = incidentRequest(filters, philadelphia, today);
          expect(query.time_range).toBeUndefined();
          expect(query.fatal_only).toBe(fatalOnly ? true : undefined);
          if (periodOf(filters) === "Last 3 years") {
            expect([fromYear, toYear]).toEqual([null, null]);
            expect(query.start_date).toBe("2023-12-17");
            expect(query.end_date).toBe("2026-12-17");
            expect(query.source_city).toBeUndefined();
          } else {
            const [from, to] = periodOf(filters).split("–");
            expect(query.start_date).toBe(`${from}-01-01`);
            expect(query.end_date).toBe(`${to ?? from}-12-31`);
            expect(query.source_city).toBe("philadelphia");
          }
        }
      }
    }
  });
});
