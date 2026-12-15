"use client";

import { Icon } from "../Icon";

function incidentCount(count: number | null) {
  return count === null ? "" : ` · ${count.toLocaleString("en-US")} incidents`;
}

export function MapBadge({
  label,
  count,
  onReset,
}: {
  label: string;
  count: number | null;
  onReset(): void;
}) {
  return (
    <div className="float mapbadge" id="mapbadge">
      <Icon name="pin" size={14} />
      <span>
        <b>{label}</b>
        {incidentCount(count)}
      </span>
      <button
        className="link"
        type="button"
        data-action="map-reset"
        onClick={onReset}
      >
        Reset map
      </button>
    </div>
  );
}

export function Legend({
  title,
  period,
  count,
}: {
  title: string;
  period: string;
  count: number | null;
}) {
  return (
    <div className="bl">
      <div className="float legend" id="legend">
        <b>{title}</b>
        <span className="ramp">
          fewer
          <i
            style={{
              background:
                "linear-gradient(90deg, rgb(105,169,255), rgb(30,220,175), rgb(255,218,71), rgb(255,131,0), rgb(220,0,0))",
            }}
          />
          more
        </span>
        <span className="muted">
          {period}
          {incidentCount(count)}
        </span>
      </div>
    </div>
  );
}

export function ZoomButtons({ onZoom }: { onZoom(delta: 1 | -1): void }) {
  return (
    <div className="float zoom">
      {([1, -1] as const).map((delta) => (
        <button
          key={delta}
          className="iconbtn"
          type="button"
          data-action="zoom"
          data-d={delta}
          aria-label={delta === 1 ? "Zoom in" : "Zoom out"}
          onClick={() => onZoom(delta)}
        >
          <Icon name={delta === 1 ? "plus" : "minus"} size={15} />
        </button>
      ))}
    </div>
  );
}

export function LoadingBadge({ text }: { text: string }) {
  return (
    <div className="float loading" id="loading">
      {text}
    </div>
  );
}

export function OpenPanelButton({ onOpen }: { onOpen(): void }) {
  return (
    <button
      className="float tb open-ins"
      type="button"
      data-action="panel"
      onClick={onOpen}
    >
      <Icon name="panel" size={15} />
      Insights
    </button>
  );
}
