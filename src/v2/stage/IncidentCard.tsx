"use client";

import { Icon } from "../Icon";
import type { IncidentFacts } from "./incident";

const OUTCOMES: Record<IncidentFacts["outcome"], string> = {
  fatal: "Fatal",
  "not-fatal": "Not fatal",
  unknown: "Outcome not recorded",
};

/**
 * The card of one incident point on the map. The outcome is a word with a
 * mark of its own shape, so it does not depend on a colour.
 */
export function IncidentCard({
  incident,
  onClose,
}: {
  incident: IncidentFacts;
  onClose(): void;
}) {
  const { city, date, time, outcome, rows } = incident;
  return (
    <article className="incident" aria-label="Shooting incident">
      <header className="incident-h">
        <div>
          <p className="eyebrow">Shooting incident</p>
          <h3>{date}</h3>
          {time && <p className="incident-time">{time}</p>}
        </div>
        <button type="button" className="incident-x" aria-label="Close" onClick={onClose}>
          <Icon name="x" size={14} />
        </button>
      </header>
      <div className="incident-o">
        <p className={`incident-outcome ${outcome}`}>
          <i aria-hidden="true" />
          {OUTCOMES[outcome]}
        </p>
        {city && <span>{city}</span>}
      </div>
      <dl className="incident-facts">
        {rows.map((row) => (
          <div key={row.label}>
            <dt>{row.label}</dt>
            <dd className={row.value === null ? "none" : undefined}>
              {row.value ?? "Not recorded"}
              {row.detail && <small>{row.detail}</small>}
            </dd>
          </div>
        ))}
      </dl>
    </article>
  );
}
