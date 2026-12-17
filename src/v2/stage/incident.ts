import { CITIES } from "../../config/cities";
import { formatCensusTractId } from "../../utils/census";

/** One line of the card. A null value is a field that the record does not hold. */
export interface IncidentRow {
  label: string;
  value: string | null;
  detail?: string;
}

export interface IncidentFacts {
  city: string | null;
  date: string;
  time: string | null;
  outcome: "fatal" | "not-fatal" | "unknown";
  rows: IncidentRow[];
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const RACES: Record<string, string> = {
  A: "Asian",
  B: "Black",
  H: "Hispanic",
  O: "Other",
  W: "White",
};
const SEXES: Record<string, string> = { F: "Female", M: "Male" };
// Chicago records an age range. The data holds the middle of the range.
const CHICAGO_AGES: Record<number, string> = {
  10: "0 to 19",
  25: "20 to 29",
  35: "30 to 39",
  45: "40 to 49",
  55: "50 to 59",
  65: "60 to 69",
  75: "70 to 79",
  85: "80 or older",
};
const WHEN = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/;

const text = (value: unknown) =>
  value === null || value === undefined ? "" : String(value).trim();

const own = (table: Record<string, string>, key: string) =>
  Object.prototype.hasOwnProperty.call(table, key) ? table[key] : null;

/** A code of the data in words. "U" and an empty field mean not recorded. */
function named(value: unknown, names: Record<string, string>) {
  const code = text(value);
  if (!code || /^(u|none|null|unknown)$/i.test(code)) return null;
  return own(names, code.toUpperCase()) ?? code;
}

/**
 * The stored time is the local time of the incident. It is read from the text,
 * not through a Date in the reader's time zone, which would move it.
 */
function when(value: unknown): Pick<IncidentFacts, "date" | "time"> {
  const none = { date: "Date not recorded", time: null };
  const match = WHEN.exec(text(value));
  if (!match) return none;
  const [year, month, dayOfMonth] = match.slice(1, 4).map(Number);
  const at = new Date(Date.UTC(year, month - 1, dayOfMonth));
  if (at.getUTCMonth() !== month - 1 || at.getUTCDate() !== dayOfMonth) return none;
  const date = `${MONTHS[month - 1]} ${dayOfMonth}, ${year}`;
  if (match[4] === undefined) return { date, time: null };
  const [hour, minute] = [Number(match[4]), Number(match[5])];
  if (hour > 23 || minute > 59) return none;
  const clock = `${hour % 12 || 12}:${match[5]} ${hour < 12 ? "AM" : "PM"}`;
  return { date, time: `${DAYS[at.getUTCDay()]}, ${clock}` };
}

function outcomeOf(value: unknown, sourceCity: string): IncidentFacts["outcome"] {
  // New York's records have no fatal flag: every row holds 0.
  if (sourceCity === "nyc") return "unknown";
  const flag = text(value).toLowerCase();
  if (["1", "1.0", "true"].includes(flag)) return "fatal";
  if (["0", "0.0", "false"].includes(flag)) return "not-fatal";
  return "unknown";
}

function ageOf(value: unknown, sourceCity: string) {
  const raw = text(value);
  const age = Number(raw);
  if (!raw || !Number.isFinite(age) || age < 0) return null;
  const years = Math.trunc(age);
  return sourceCity === "chicago" && CHICAGO_AGES[years] ? CHICAGO_AGES[years] : String(years);
}

function tractOf(properties: Record<string, unknown>): IncidentRow {
  const geoid = text(properties.geoid);
  const code = geoid || text(properties.census_tract) || text(properties.tract_code);
  if (!code) return { label: "Census tract", value: null };
  return {
    label: "Census tract",
    value: formatCensusTractId(code),
    ...(/^\d{11}$/.test(geoid) ? { detail: `GEOID ${geoid}` } : {}),
  };
}

/** Reads the properties of one incident point of the map into the words of its card. */
export function readIncident(properties: Record<string, unknown> | null | undefined): IncidentFacts {
  const record = properties ?? {};
  const sourceCity = text(record.source_city).toLowerCase();
  const city = sourceCity
    ? (CITIES.find((item) => item.sourceCity === sourceCity)?.name ?? text(record.source_city))
    : null;
  const victim: IncidentRow[] = [
    { label: "Race", value: named(record.race, RACES) },
    { label: "Sex", value: named(record.sex, SEXES) },
    { label: "Age", value: ageOf(record.age, sourceCity) },
  ];
  return {
    city,
    ...when(record.datetime),
    outcome: outcomeOf(record.fatal, sourceCity),
    rows: [
      ...(victim.every((row) => row.value === null)
        ? [{ label: "Race, sex, age", value: null }]
        : victim),
      tractOf(record),
    ],
  };
}
