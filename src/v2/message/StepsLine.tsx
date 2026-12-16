"use client";

import type { ReactNode } from "react";
import type { AssistantMessage } from "../contracts";
import { Icon } from "../Icon";
import type { MessageListProps } from "./MessageList";

function workLabel(message: AssistantMessage) {
  if (message.state === "stopped") return "Stopped";
  const scope = message.map?.label ? ` · ${message.map.label}` : "";
  if (message.state === "partial") {
    return `Stopped at step ${message.steps.length}${scope}`;
  }
  const count = Object.keys(message.sources).length;
  const numbers = `${count} number${count === 1 ? "" : "s"}`;
  return (
    // An answer with no linked number must not read "Checked 0 numbers": the
    // prose may still state a number that the server did not link.
    (count === 0
      ? message.checked
        ? "Checked by the engine"
        : "Not checked"
      : message.checked
        ? `Checked ${numbers}`
        : `${numbers}, not checked`) + scope
  );
}

type StepsLineProps = Pick<MessageListProps, "onToggleSteps"> & {
  message: AssistantMessage;
  children?: ReactNode;
};

export function StepsLine({
  message,
  onToggleSteps,
  children,
}: StepsLineProps) {
  const { id, steps, stepsOpen, map, secs, notes } = message;
  if (message.state === "running") {
    return (
      <p className="live">
        <span className="dots">
          <i />
          <i />
          <i />
        </span>
        <span className="live-t">
          {steps.at(-1)?.label ?? "Reading the question"}
        </span>
        <span className="live-s">{Math.round(secs)} s</span>
      </p>
    );
  }
  if (!steps.length && !notes.length) return null;
  return (
    <>
      <button
        className="work"
        data-action="steps"
        data-m={id}
        aria-expanded={stepsOpen}
        title="How this answer was made"
        onClick={() => onToggleSteps(id)}
      >
        {workLabel(message)}
        <Icon name={stepsOpen ? "down" : "chev"} size={12} />
      </button>
      {stepsOpen && (
        <div className="steps">
          {map?.label && (
            <div className="step" data-state="done">
              <span>
                <Icon name="pin" size={12} />
              </span>
              <span>Scope used: {map.label}</span>
              <span>{Math.round(secs)} s</span>
            </div>
          )}
          {steps.map((step) => (
            <div className="step" data-state={step.state} key={step.id}>
              <span>
                {step.state === "running" ? (
                  <span className="spin" />
                ) : (
                  <Icon
                    name={step.state === "done" ? "check" : "x"}
                    size={12}
                  />
                )}
              </span>
              <span>
                {step.state === "failed" && <b>Failed · </b>}
                {step.label}
                {step.note && (
                  <>
                    {" "}
                    <i>· {step.note}</i>
                  </>
                )}
              </span>
              <span>{Math.round(step.secs)} s</span>
            </div>
          ))}
          {/* The server sends its routine notes with most answers. They are
              part of how the answer was made, not a warning above it. */}
          {notes.map((note, index) => (
            <div className="step-note" key={index}>
              <b>{note.title}</b>
              {note.text
                .split(/\n{2,}/)
                .filter(Boolean)
                .map((line, at) => (
                  <span key={at}>{line}</span>
                ))}
            </div>
          ))}
          {children}
        </div>
      )}
    </>
  );
}
