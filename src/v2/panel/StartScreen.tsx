"use client";

import { Icon } from "../Icon";
import type { InsightsPanelProps } from "./InsightsPanel";

const starters = [
  [
    "Chicago in 2021",
    "How many shootings were recorded in Chicago in 2021, and what share were fatal?",
    "hash",
  ],
  [
    "Two cities, two years",
    "Compare New York and Chicago: incidents in 2019 and 2020",
    "compare",
  ],
  [
    "Peak month",
    "Which month had the most incidents in Philadelphia in 2022?",
    "calendar",
  ],
  ["Hotspots", "Top 5 tracts in Chicago in 2022", "target"],
  ["A city with no data", "How many incidents in Dallas in 2022?", "help"],
] as const;

type StartScreenProps = Pick<
  InsightsPanelProps,
  "coverage" | "totalIncidents" | "onAsk" | "onFlyToCity"
> & {
  busy?: boolean;
};

export function StartScreen({
  coverage,
  totalIncidents,
  onAsk,
  onFlyToCity,
  busy,
}: StartScreenProps) {
  const first = Math.min(...coverage.map((city) => city.firstYear));
  const last = Math.max(...coverage.map((city) => city.lastYear));
  // A city with one year of records still occupies a full year on the axis.
  const percent = (years: number) =>
    ((100 * years) / (last - first + 1)).toFixed(2) + "%";

  return (
    <div className="start">
      <h2 className="hello">What do you want to know?</h2>
      <p className="lead">
        Ask in your own words. I read the cities and the years from your
        question, and I say which ones I used.
      </p>
      <div className="cov">
        <div className="cov-head">
          <b>What the data covers</b>
          {totalIncidents !== null && (
            <span>{totalIncidents.toLocaleString("en-US")} incidents</span>
          )}
        </div>
        {coverage.length === 0 ? (
          <p className="muted">Coverage is not loaded yet.</p>
        ) : (
          <div className="cov-axis">
            <span>
              <i>{first}</i>
              <i>{last}</i>
            </span>
          </div>
        )}
        {coverage.map((city) => (
          <button
            key={city.id}
            className="cov-row"
            data-action="fly"
            data-city={city.id}
            title={`Show ${city.name} on the map`}
            onClick={() => onFlyToCity(city.id)}
          >
            <b>{city.name}</b>
            <span className="trk">
              <i
                style={{
                  left: percent(city.firstYear - first),
                  width: percent(city.lastYear - city.firstYear + 1),
                }}
              />
            </span>
            <span className="yrs">
              {city.firstYear}–{city.lastYear}
            </span>
            <span className="n">{city.incidents.toLocaleString("en-US")}</span>
            {city.missing && (
              <span className="miss">
                <Icon name="alert" size={11} />
                {city.missing}
              </span>
            )}
          </button>
        ))}
      </div>
      <p className="eyebrow try">Try one</p>
      <div className="starters">
        {starters.map(([title, question, icon]) => (
          <button
            key={title}
            className="starter"
            data-action="ask"
            data-q={question}
            disabled={busy}
            onClick={() => onAsk(question)}
          >
            <span className="chip">
              <Icon name={icon} size={17} />
            </span>
            <span>
              <b>{title}</b>
              <small>{question}</small>
            </span>
            <span className="go">
              <Icon name="right" size={16} />
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
