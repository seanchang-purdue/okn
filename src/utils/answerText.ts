/**
 * How an answer's values, headings and blocks are shown to a reader.
 *
 * The backend sends stored values: a number with all its decimals, a timestamp,
 * the column names of the query. It formats the values inside a sentence itself
 * (`display_value` in okn-chatbot `okn/agent/report.py`). The rules here match that
 * function, so a figure reads the same in the sentence, in a stat and in a table.
 */

/** Shown in place of a value that does not exist. */
export const MISSING = "–";

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

// A date, or a date and a time, as the backend serialises a stored timestamp.
const STORED_DATE =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;

function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return MISSING;
  if (Number.isInteger(value)) return String(value);
  const size = Math.abs(value);
  // Two decimal places from 1 up. Below 1, two significant digits, so that a
  // small rate does not become 0. The cap keeps toFixed inside its valid range.
  const places = size >= 1 ? 2 : Math.min(20, 1 - Math.floor(Math.log10(size)));
  const text = value.toFixed(places);
  return text.includes(".") ? text.replace(/0+$/, "").replace(/\.$/, "") : text;
}

interface FormatOptions {
  /** Use the short month name ("Sep 19, 2025"). For a table cell in a narrow panel. */
  compact?: boolean;
}

function formatStoredDate(text: string, compact: boolean): string | null {
  const match = STORED_DATE.exec(text);
  if (!match) return null;
  const [, year, month, day, hour, minute] = match;
  const monthIndex = Number(month) - 1;
  const dayNumber = Number(day);
  if (monthIndex < 0 || monthIndex > 11 || dayNumber < 1 || dayNumber > 31) return null;
  const monthName = compact ? MONTHS[monthIndex].slice(0, 3) : MONTHS[monthIndex];
  const date = `${monthName} ${dayNumber}, ${year}`;
  const hasTime = hour !== undefined && (hour !== "00" || minute !== "00");
  return hasTime ? `${date}, ${hour}:${minute}` : date;
}

/**
 * The text of one value in a stat or a table cell.
 *
 * A whole number is written as stored, with no separators: a year and a census
 * tract id are whole numbers too, and this function cannot tell them from a count.
 */
export function formatValue(value: unknown, options: FormatOptions = {}): string {
  if (value === null || value === undefined || value === "") return MISSING;
  if (typeof value === "number") return formatNumber(value);
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "string") return formatStoredDate(value, options.compact === true) ?? value;
  return JSON.stringify(value);
}

/** A stat's value with its unit: "23.49%", "46 incidents". */
export function statText(value: unknown, unit?: string | null): string {
  const text = formatValue(value);
  if (text === MISSING || !unit) return text;
  return unit.trim() === "%" ? `${text}%` : `${text} ${unit.trim()}`;
}

const HEADING_WORDS: Record<string, string> = {
  pct: "%",
  id: "ID",
  geoid: "GEOID",
  avg: "average",
  min: "lowest",
  max: "highest",
  num: "number",
  nyc: "NYC",
};

/**
 * A table heading from a query column name: "fatal_pct" becomes "Fatal %".
 * A name that is already written for a reader (it has a space or a capital
 * letter) is returned as it is.
 */
export function columnLabel(name: string): string {
  if (!/^[a-z0-9_]+$/.test(name)) return name;
  const words = name
    .split("_")
    .filter(Boolean)
    .map((word) => HEADING_WORDS[word] ?? word);
  const text = words.join(" ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

interface OrderableBlock {
  id: string;
  type: string;
  query?: string;
  summary?: boolean;
}

/**
 * The reading order of a thread's blocks. The blocks of one answer arrive as:
 * the figures, the follow-ups and the caveats first, and the summary last,
 * because the backend streams it after the structure. A reader needs the
 * summary first and the caveats last. Each answer is ordered on its own; inside
 * each part the arrival order is kept. An answer ends where the `query` changes,
 * and also at its summary: the same question asked twice has one query text, and
 * the summary is the last block of an answer to arrive.
 */
export function orderAnswerBlocks<T extends OrderableBlock>(blocks: T[]): T[] {
  const ordered: T[] = [];
  let lead: T[] = [];
  let body: T[] = [];
  let tail: T[] = [];
  let groupQuery: string | undefined;

  const flush = () => {
    ordered.push(...lead, ...body, ...tail);
    lead = [];
    body = [];
    tail = [];
  };

  for (const block of blocks) {
    const queryChanged = Boolean(block.query && groupQuery && block.query !== groupQuery);
    if (queryChanged || lead.length > 0) flush();
    if (block.query) groupQuery = block.query;
    if (block.summary) lead.push(block);
    else if (block.id.startsWith("analysis_caveats") || block.type === "follow-up") tail.push(block);
    else body.push(block);
  }
  flush();
  return ordered;
}
