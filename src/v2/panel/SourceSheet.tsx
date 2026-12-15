"use client";

import type { AssistantMessage, NumberSource } from "../contracts";
import { Icon } from "../Icon";
import type { InsightsPanelProps } from "./InsightsPanel";

type SourceSheetProps = Pick<
  InsightsPanelProps,
  "onCloseSource" | "onShowSourceOnMap"
> & {
  message: AssistantMessage;
  source: NumberSource;
};

const missing = "Not sent by the server yet";

export function SourceSheet({
  message,
  source,
  onCloseSource,
  onShowSourceOnMap,
}: SourceSheetProps) {
  const { rows } = source;
  const check = message.checked ? (
    <span className="pill ok">
      <Icon name="check" size={12} />
      Checked against the rows
    </span>
  ) : message.depth === "quick" ? (
    <span className="pill info">
      <Icon name="info" size={12} />
      Not checked · Quick runs no check
    </span>
  ) : (
    <span className="pill warn">
      <Icon name="alert" size={12} />
      Unverified
    </span>
  );

  return (
    <div
      className="srcsheet"
      id="srcsheet"
      role="dialog"
      aria-label="Source of this number"
    >
      <div className="src-head">
        <div>
          <p className="eyebrow">Source of this number</p>
          <b>{source.value}</b>
        </div>
        <button
          className="iconbtn"
          data-action="src-close"
          aria-label="Close the source"
          onClick={onCloseSource}
        >
          <Icon name="x" size={15} />
        </button>
      </div>
      <dl>
        <dt>Measure</dt>
        <dd>{source.measure}</dd>
        <dt>Data</dt>
        <dd>{source.dataset ?? missing}</dd>
        <dt>Cities</dt>
        <dd>{source.cities?.join(", ") ?? missing}</dd>
        <dt>Period</dt>
        <dd>{source.period ?? missing}</dd>
        <dt>Filter</dt>
        <dd>{source.filter ?? missing}</dd>
        <dt>Grouped by</dt>
        <dd>{source.groupedBy ?? missing}</dd>
        <dt>Result</dt>
        <dd>
          {rows === null
            ? missing
            : `${rows.toLocaleString("en-US")} row${rows === 1 ? "" : "s"}`}
        </dd>
        <dt>Check</dt>
        <dd>{check}</dd>
      </dl>
      <p className="src-note">
        <Icon name="lock" size={13} />
        <span>
          No query text is shown. The server reads these fields from the query
          that ran, and sends only the fields.
        </span>
      </p>
      {message.map && (
        <button
          className="btn sm"
          data-action="src-map"
          data-m={message.id}
          data-ev={source.id}
          onClick={() => onShowSourceOnMap(message.id, source.id)}
        >
          Show this scope on the map
        </button>
      )}
    </div>
  );
}
