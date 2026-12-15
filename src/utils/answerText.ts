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
  /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;

/** The digits of a finite number as plain decimal text, with no exponent. */
function plainDigits(size: number): { whole: string; fraction: string } {
  // String() gives the shortest text that reads back as the same number, which is
  // what the backend rounds too (Python's repr). It uses an exponent for a very
  // small or a very large number.
  const [mantissa, exponentText] = String(size).split("e");
  const [whole, fraction = ""] = mantissa.split(".");
  const exponent = exponentText ? Number(exponentText) : 0;
  if (exponent === 0) return { whole, fraction };
  const digits = whole + fraction;
  const point = whole.length + exponent;
  if (point <= 0) return { whole: "0", fraction: "0".repeat(-point) + digits };
  if (point >= digits.length) return { whole: digits + "0".repeat(point - digits.length), fraction: "" };
  return { whole: digits.slice(0, point), fraction: digits.slice(point) };
}

/** Add one to a string of decimal digits. */
function addOne(digits: string): string {
  const out = digits.split("");
  for (let i = out.length - 1; i >= 0; i -= 1) {
    if (out[i] !== "9") {
      out[i] = String(Number(out[i]) + 1);
      return out.join("");
    }
    out[i] = "0";
  }
  return "1" + out.join("");
}

function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return MISSING;
  if (value === 0) return "0";
  const { whole, fraction } = plainDigits(Math.abs(value));
  const sign = value < 0 ? "-" : "";
  if (/^0*$/.test(fraction)) return sign + whole;
  // Two decimal places from 1 up. Below 1, two significant digits, so that a small
  // rate does not become 0.
  const places = whole !== "0" ? 2 : fraction.length - fraction.replace(/^0+/, "").length + 2;
  if (fraction.length <= places) return sign + whole + "." + fraction.replace(/0+$/, "");
  // Round half up on the decimal text. Number.toFixed rounds the binary value
  // ((2.675).toFixed(2) is "2.67"), and the sentence above a stat would then show a
  // different figure from the stat.
  let digits = whole + fraction.slice(0, places);
  if (fraction.charCodeAt(places) >= 53 /* "5" */) digits = addOne(digits);
  const roundedWhole = digits.slice(0, digits.length - places) || "0";
  const roundedFraction = digits.slice(digits.length - places).replace(/0+$/, "");
  return sign + roundedWhole + (roundedFraction ? "." + roundedFraction : "");
}

interface FormatOptions {
  /** Use the short month name ("Sep 19, 2025"). For a table cell in a narrow panel. */
  compact?: boolean;
}

function formatStoredDate(text: string, compact: boolean): string | null {
  const match = STORED_DATE.exec(text);
  if (!match) return null;
  const [, yearText, monthText, dayText, hour = "00", minute = "00", second = "00"] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  // A text that only looks like a date ("2022-02-30", "24:99") is left as it is.
  if (month < 1 || month > 12 || day < 1 || day > new Date(Date.UTC(year, month, 0)).getUTCDate()) return null;
  if (Number(hour) > 23 || Number(minute) > 59 || Number(second) > 59) return null;
  const monthName = compact ? MONTHS[month - 1].slice(0, 3) : MONTHS[month - 1];
  const date = `${monthName} ${day}, ${yearText}`;
  // The clock time as stored, shown when it is not midnight. An offset is not applied.
  const hasTime = hour !== "00" || minute !== "00" || second !== "00";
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
  turn?: number;
}

/**
 * The reading order of a thread's blocks.
 *
 * The blocks of one answer do not arrive in reading order. The summary is either
 * the first block (it fills the placeholder of the question) or the last one (the
 * backend streams it after the structure), and the caveats come before it. A
 * reader needs: summary, body, follow-ups, caveats.
 *
 * Each answer is ordered on its own. An answer is the run of blocks with one
 * `turn`, which the store stamps on a block when it is added. The query text is
 * the fallback for a block with no turn; it cannot tell two answers to the same
 * question apart. Inside each part the arrival order is kept.
 */
export function orderAnswerBlocks<T extends OrderableBlock>(blocks: T[]): T[] {
  const ordered: T[] = [];
  let lead: T[] = [];
  let body: T[] = [];
  let tail: T[] = [];
  let previous: T | undefined;

  const flush = () => {
    ordered.push(...lead, ...body, ...tail);
    lead = [];
    body = [];
    tail = [];
  };

  for (const block of blocks) {
    if (previous) {
      const byTurn = block.turn !== undefined && previous.turn !== undefined;
      const newAnswer = byTurn
        ? block.turn !== previous.turn
        : Boolean(block.query && previous.query && block.query !== previous.query);
      if (newAnswer) flush();
    }
    if (block.summary) lead.push(block);
    else if (block.id.startsWith("analysis_caveats") || block.type === "follow-up") tail.push(block);
    else body.push(block);
    // A block with no query (and no turn) belongs to the answer before it.
    if (block.turn !== undefined || block.query) previous = block;
  }
  flush();
  return ordered;
}
