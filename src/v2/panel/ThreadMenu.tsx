"use client";

import type { Ref } from "react";
import { Icon } from "../Icon";
import type { InsightsPanelProps } from "./InsightsPanel";

type ThreadMenuProps = Pick<
  InsightsPanelProps,
  "state" | "onNewThread" | "onSwitchThread" | "onDeleteThread"
> & {
  ref?: Ref<HTMLDivElement>;
};

export function ThreadMenu({
  state,
  onNewThread,
  onSwitchThread,
  onDeleteThread,
  ref,
}: ThreadMenuProps) {
  return (
    <div className="menu" ref={ref}>
      <p className="menu-h">Threads</p>
      {state.threads
        .slice()
        .reverse()
        .map((thread) => {
          const active = thread.id === state.activeId;
          const questions = thread.messages.filter(
            (message) => message.role === "user"
          ).length;
          return (
            <div className="key" key={thread.id}>
              <button
                className="res"
                data-action="thread"
                data-t={thread.id}
                aria-current={active}
                onClick={() => onSwitchThread(thread.id)}
              >
                <Icon name={active ? "check" : "msgs"} size={14} />
                <span>
                  {thread.title}
                  <small>
                    {questions} question{questions === 1 ? "" : "s"} ·{" "}
                    {thread.ledger.facts.length} numbers remembered
                  </small>
                </span>
              </button>
              <button
                className="iconbtn"
                data-action="thread-delete"
                data-t={thread.id}
                aria-label={`Delete ${thread.title}`}
                onClick={() => onDeleteThread(thread.id)}
              >
                <Icon name="x" size={15} />
              </button>
            </div>
          );
        })}
      <button className="res" data-action="thread-new" onClick={onNewThread}>
        <Icon name="plus" size={14} />
        <span>
          New thread<small>Starts with an empty memory</small>
        </span>
      </button>
    </div>
  );
}
