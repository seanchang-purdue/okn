import {
  NEW_THREAD_TITLE,
  type AssistantMessage,
  type MemoryFact,
  type MemoryLedger,
  type Thread,
} from "../contracts";

const places = [
  ["Chicago", /\bchicago\b/i],
  ["New York", /\b(new york|nyc|brooklyn|bronx|queens|manhattan)\b/i],
  ["Philadelphia", /\b(philadelphia|philly)\b/i],
  ["Cincinnati", /\bcincinnati\b/i],
] as const;

export function titleFrom(question: string): string {
  const text = question.trim().replace(/\s+/g, " ");
  if (!text) return NEW_THREAD_TITLE;

  // Only use a scope the reader named. The map and answer aren't available yet.
  const cities = places
    .filter(([, pattern]) => pattern.test(text))
    .map(([name]) => name);
  const years = [...new Set(text.match(/\b20\d{2}\b/g))].sort();
  if (cities.length && years.length) {
    const where =
      cities.length === places.length ? "All 4 cities" : cities.join(", ");
    const when =
      years.length === 1 ? years[0] : years[0] + "–" + years[years.length - 1];
    const fatal =
      /\b((fatal|deadly) (shootings?|incidents?)|only fatal|fatal only)\b/i.test(
        text
      );
    return where + " · " + when + (fatal ? " · fatal only" : "");
  }
  const chars = Array.from(text);
  return chars.length <= 48
    ? text
    : chars.slice(0, 47).join("").trimEnd() + "…";
}

export function emptyLedger(): MemoryLedger {
  return { scope: null, facts: [], caveats: [] };
}

export function remember(
  ledger: MemoryLedger,
  message: AssistantMessage
): MemoryLedger {
  return rememberAll(ledger, [message]);
}

// When storage needs repair, index the facts once for the entire history.
export function rememberAll(
  ledger: MemoryLedger,
  messages: AssistantMessage[]
): MemoryLedger {
  const facts = new Map<string, MemoryFact>();
  const caveats = new Set(ledger.caveats);
  let scope = ledger.scope;
  function put(fact: MemoryFact) {
    facts.set(JSON.stringify([fact.label, fact.where, fact.when]), fact);
  }
  ledger.facts.forEach(put);
  for (const message of messages) {
    scope = message.map?.label ?? scope;
    for (const source of Object.values(message.sources)) {
      put({
        label: source.measure,
        where: source.cities?.join(", ") ?? "",
        when: source.period ?? "",
        value: source.value,
        messageId: message.id,
        sourceId: source.id,
      });
    }
    for (const note of message.notes) {
      if (note.tone === "warn") caveats.add(note.title);
    }
  }
  return {
    scope,
    facts: [...facts.values()],
    caveats: [...caveats],
  };
}

export function estimateTokens(thread: Thread): {
  memory: number;
  full: number;
} {
  const { facts, caveats, scope } = thread.ledger;
  const memory =
    40 + facts.length * 28 + caveats.length * 20 + (scope ? 20 : 0);
  let full = 0;
  for (const m of thread.messages) {
    full += m.text.length / 4;
    if (m.role !== "asst" || !m.steps.length) continue;
    full += 900;
    // The client has source rows but no list of server queries.
    for (const source of Object.values(m.sources)) {
      full += 120 + 14 * (source.rows ?? 0);
    }
  }
  return { memory, full: Math.round(full) };
}
