"use client";

import type { Thread } from "../contracts";
import { Icon } from "../Icon";
import type { InsightsPanelProps } from "./InsightsPanel";

type MemoryBarProps = Pick<
  InsightsPanelProps,
  "tokens" | "openSource" | "onOpenSource" | "onCloseSource" | "onClearMemory"
> & {
  thread: Thread;
  open: boolean;
  onToggle(): void;
};

export function MemoryBar({
  thread,
  tokens,
  open,
  onToggle,
  openSource,
  onOpenSource,
  onCloseSource,
  onClearMemory,
}: MemoryBarProps) {
  const { scope, facts, caveats } = thread.ledger;
  const hasMemory = Boolean(scope || facts.length || caveats.length);
  const messages = open
    ? new Map(thread.messages.map((message) => [message.id, message]))
    : null;

  return (
    <div className="membar" id="membar">
      {(hasMemory || open) && (
        <button
          className="mem-btn"
          data-action="mem"
          aria-expanded={open}
          onClick={onToggle}
        >
          <Icon name="brain" size={14} />
          <span>
            {hasMemory ? (
              <>
                Remembers{" "}
                {scope && (
                  <>
                    <b>{scope}</b> ·{" "}
                  </>
                )}
                {facts.length} number{facts.length === 1 ? "" : "s"}
                {caveats.length > 0 &&
                  ` · ${caveats.length} caveat${caveats.length === 1 ? "" : "s"}`}
              </>
            ) : (
              "Nothing remembered yet in this thread"
            )}
          </span>
          <Icon name={open ? "down" : "chev"} size={13} />
        </button>
      )}
      {open && (
        <div className="mem">
          {hasMemory ? (
            <>
              <p className="muted">
                The next question gets this memory, not the whole chat: about{" "}
                <b>{tokens.memory.toLocaleString("en-US")}</b> tokens. The full
                transcript with its query results is about{" "}
                <b>{tokens.full.toLocaleString("en-US")}</b>. Both are
                estimates.
              </p>
              {scope && (
                <div className="mem-row">
                  <span>Scope in focus</span>
                  <b>{scope}</b>
                </div>
              )}
              {facts.map(
                ({ label, where, when, value, messageId, sourceId }) => {
                  const message = messages?.get(messageId);
                  const selected =
                    openSource?.messageId === messageId &&
                    openSource.sourceId === sourceId;
                  return (
                    <div
                      className="mem-row"
                      key={JSON.stringify([label, where, when])}
                    >
                      <span>
                        {[label, where, when].filter(Boolean).join(" · ")}
                      </span>
                      {message?.role === "asst" &&
                      Object.hasOwn(message.sources, sourceId) ? (
                        <button
                          className="num"
                          data-action="src"
                          data-m={messageId}
                          data-ev={sourceId}
                          data-unv={message.checked ? 0 : 1}
                          aria-pressed={selected}
                          title="Where this number comes from"
                          onClick={() =>
                            selected
                              ? onCloseSource()
                              : onOpenSource(messageId, sourceId)
                          }
                        >
                          {value}
                        </button>
                      ) : (
                        <b>{value}</b>
                      )}
                    </div>
                  );
                }
              )}
              {caveats.map((title) => (
                <div className="mem-row" key={title}>
                  <span>
                    <Icon name="alert" size={11} /> {title}
                  </span>
                  <small>said once</small>
                </div>
              ))}
              <button
                className="btn sm"
                data-action="mem-clear"
                onClick={onClearMemory}
              >
                Clear this memory
              </button>
            </>
          ) : (
            <p className="muted">
              After an answer, the cities, years and numbers it used are kept
              here. A follow-up then needs no restating, and some need no new
              query.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
