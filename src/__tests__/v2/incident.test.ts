import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { IncidentCard } from "@/v2/stage/IncidentCard";
import { readIncident } from "@/v2/stage/incident";

// The fields and values of the live points endpoint (2026-12-17).
const philadelphia = {
  datetime: "2023-12-21 10:53:00",
  race: "B",
  sex: "M",
  age: "40",
  fatal: "0",
  geoid: "42101000801",
  tract_code: "000801",
  tract_code_formatted: "8.01",
  source_city: "philadelphia",
  len: 1,
};

const card = (properties: Record<string, unknown>) =>
  renderToStaticMarkup(
    createElement(IncidentCard, { incident: readIncident(properties), onClose() {} })
  );

describe("the facts of one incident", () => {
  it("reads the date, the place and the victim in words", () => {
    expect(readIncident(philadelphia)).toEqual({
      city: "Philadelphia",
      date: "Dec 21, 2023",
      time: "Thursday, 10:53 AM",
      outcome: "not-fatal",
      rows: [
        { label: "Race", value: "Black" },
        { label: "Sex", value: "Male" },
        { label: "Age", value: "40" },
        { label: "Census tract", value: "8.01", detail: "GEOID 42101000801" },
      ],
    });
  });

  it("reads the fatal flag as the server sends it", () => {
    for (const fatal of ["1", "1.0", 1, true]) {
      expect(readIncident({ ...philadelphia, fatal }).outcome).toBe("fatal");
    }
    for (const fatal of ["0", "0.0", 0, false]) {
      expect(readIncident({ ...philadelphia, fatal }).outcome).toBe("not-fatal");
    }
    for (const fatal of ["", null, undefined, "maybe"]) {
      expect(readIncident({ ...philadelphia, fatal }).outcome).toBe("unknown");
    }
  });

  it("does not present what New York does not record as a fact", () => {
    const facts = readIncident({
      datetime: "2023-12-29 21:22:00",
      race: "U",
      sex: "U",
      age: "",
      fatal: "0",
      geoid: "36047107800",
      source_city: "nyc",
    });
    expect(facts.city).toBe("New York City");
    expect(facts.outcome).toBe("unknown");
    expect(facts.rows).toEqual([
      { label: "Race, sex, age", value: null },
      { label: "Census tract", value: "1078", detail: "GEOID 36047107800" },
    ]);
  });

  it("shows a Chicago age as the range that the city records", () => {
    const age = (value: unknown) =>
      readIncident({ ...philadelphia, source_city: "chicago", age: value }).rows[2];
    expect(age("10")).toEqual({ label: "Age", value: "0 to 19" });
    expect(age("35")).toEqual({ label: "Age", value: "30 to 39" });
    expect(age(75)).toEqual({ label: "Age", value: "70 to 79" });
    expect(age("85")).toEqual({ label: "Age", value: "80 or older" });
    expect(age("33")).toEqual({ label: "Age", value: "33" });
    expect(age("")).toEqual({ label: "Age", value: null });
    expect(readIncident({ ...philadelphia, age: "35" }).rows[2].value).toBe("35");
  });

  it("names every code of the data and keeps a code it does not know", () => {
    const row = (key: "race" | "sex", value: unknown) =>
      readIncident({ ...philadelphia, [key]: value }).rows[key === "race" ? 0 : 1].value;
    expect(["A", "B", "H", "O", "W"].map((code) => row("race", code))).toEqual([
      "Asian", "Black", "Hispanic", "Other", "White",
    ]);
    expect(["U", "", null, undefined, "None"].map((code) => row("race", code))).toEqual([
      null, null, null, null, null,
    ]);
    expect(row("race", "X")).toBe("X");
    expect(["F", "M", "U", "", "x"].map((code) => row("sex", code))).toEqual([
      "Female", "Male", null, null, "x",
    ]);
  });

  it("survives a record with no date, an odd date and no tract", () => {
    const bare = readIncident({});
    expect(bare).toEqual({
      city: null,
      date: "Date not recorded",
      time: null,
      outcome: "unknown",
      rows: [
        { label: "Race, sex, age", value: null },
        { label: "Census tract", value: null },
      ],
    });
    expect(readIncident({ datetime: "2024-02-29T00:05:09" })).toMatchObject({
      date: "Feb 29, 2024",
      time: "Thursday, 12:05 AM",
    });
    expect(readIncident({ datetime: "2025-07-04" })).toMatchObject({
      date: "Jul 4, 2025",
      time: null,
    });
    expect(readIncident({ datetime: "2023-13-45 99:99:00" }).date).toBe("Date not recorded");
    expect(readIncident({ datetime: "yesterday" }).date).toBe("Date not recorded");
    expect(readIncident({ datetime: "2023-12-21 12:00:00" }).time).toBe("Thursday, 12:00 PM");
    expect(readIncident({ datetime: "2023-12-21 23:59:00" }).time).toBe("Thursday, 11:59 PM");
  });
});

describe("the incident card", () => {
  it("leads with the date and the outcome in words, with a close button", () => {
    const html = card({ ...philadelphia, fatal: "1" });
    expect(html).toContain('<article class="incident" aria-label="Shooting incident">');
    expect(html).toContain('<p class="eyebrow">Shooting incident</p>');
    expect(html).toContain("<h3>Dec 21, 2023</h3>");
    expect(html).toContain('<p class="incident-time">Thursday, 10:53 AM</p>');
    expect(html).toMatch(
      /<div class="incident-o"><p class="incident-outcome fatal"><i aria-hidden="true"><\/i>Fatal<\/p><span>Philadelphia<\/span><\/div>/
    );
    expect(html).toMatch(/<button type="button" class="incident-x" aria-label="Close">/);
    expect(html).toContain("<dt>Race</dt><dd>Black</dd>");
    expect(html).toContain("<dt>Census tract</dt><dd>8.01<small>GEOID 42101000801</small></dd>");
    expect(html).not.toMatch(/Unknown|style="/);
  });

  it("says in words when an incident was not fatal or has no outcome", () => {
    expect(card(philadelphia)).toMatch(/incident-outcome not-fatal"><i aria-hidden="true"><\/i>Not fatal</);
    const nyc = card({ ...philadelphia, source_city: "nyc", race: "U", sex: "U", age: "" });
    expect(nyc).toMatch(/incident-outcome unknown"><i aria-hidden="true"><\/i>Outcome not recorded</);
    expect(nyc).toContain('<dt>Race, sex, age</dt><dd class="none">Not recorded</dd>');
  });

  it("shows a value of the data as text, never as markup", () => {
    const html = card({ ...philadelphia, race: '<img src=x onerror="alert(1)">', source_city: "<b>" });
    expect(html).not.toMatch(/<img|<b>/);
    expect(html).toContain("<span>&lt;b&gt;</span>");
    expect(card({ ...philadelphia, source_city: "" })).toMatch(/Not fatal<\/p><\/div>/);
    expect(html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
  });
});
