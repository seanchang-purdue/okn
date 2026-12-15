"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import type { Depth } from "../contracts";
import { Icon } from "../Icon";
import { Menu } from "./Menu";

interface AskBoxProps {
  value: string;
  onChange(v: string): void;
  onSubmit(): void;
  onStop(): void;
  busy: boolean;
  depth: Depth;
  onDepth(d: Depth): void;
  placeholder: string;
  disabled?: boolean;
}

export function askKeyAction(
  event: { key: string; shiftKey: boolean; isComposing?: boolean },
  value: string,
  busy: boolean
): "send" | "newline" | "none" {
  if (event.key !== "Enter" || event.isComposing) return "none";
  if (event.shiftKey) return "newline";
  return !busy && value.trim() ? "send" : "none";
}

export function submitQuestion({
  busy,
  disabled,
  value,
  onStop,
  onSubmit,
  onChange,
}: AskBoxProps) {
  if (busy) {
    onStop();
  } else if (!disabled && value.trim()) {
    onSubmit();
    onChange("");
  }
}

export function questionHeight(value: string, scrollHeight: number) {
  return value ? Math.min(120, scrollHeight) + "px" : "";
}

function fit(field: HTMLTextAreaElement) {
  field.style.height = "auto";
  field.style.height = questionHeight(field.value, field.scrollHeight);
}

const choices = {
  full: {
    label: "Full",
    detail: "Plans, queries and checks every number. About 30 s.",
    icon: "shield",
  },
  quick: {
    label: "Quick",
    detail: "Queries and writes. No check. About 5 s.",
    icon: "bolt",
  },
} as const;

export function DepthMenu({
  depth,
  onDepth,
}: Pick<AskBoxProps, "depth" | "onDepth">) {
  return (
    <>
      <p className="menu-h">How deep the assistant goes</p>
      {(["full", "quick"] as const).map((key) => (
        <label className="opt" key={key}>
          <input
            type="radio"
            name="depth"
            value={key}
            checked={depth === key}
            onChange={() => onDepth(key)}
          />
          <span>
            {choices[key].label}
            <small>{choices[key].detail}</small>
          </span>
        </label>
      ))}
    </>
  );
}

export function AskBox(props: AskBoxProps) {
  const { value, onChange, busy, depth, onDepth, placeholder, disabled } =
    props;
  const input = useRef<HTMLTextAreaElement>(null);
  const choice = choices[depth];

  useLayoutEffect(() => {
    if (input.current) fit(input.current);
  }, [value]);

  useLayoutEffect(() => {
    const field = input.current!;
    // Resizing the Insights panel can rewrap the question without changing it.
    let width = field.clientWidth;
    const resize = new ResizeObserver(() => {
      if (field.clientWidth !== width) {
        width = field.clientWidth;
        fit(field);
      }
    });
    resize.observe(field);
    return () => resize.disconnect();
  }, []);

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey
      )
        return;
      if (
        event.target instanceof HTMLElement &&
        (event.target.isContentEditable ||
          event.target.closest("input, textarea, select"))
      )
        return;
      if (event.key === "/" && input.current && !input.current.disabled) {
        event.preventDefault();
        input.current.focus();
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);

  return (
    <form
      className="ask"
      id="ask"
      autoComplete="off"
      onSubmit={(event) => {
        event.preventDefault();
        submitQuestion(props);
      }}
    >
      <textarea
        id="q"
        ref={input}
        rows={1}
        aria-label="Your question"
        placeholder={placeholder}
        disabled={disabled}
        value={value}
        onChange={(event) => onChange(event.currentTarget.value)}
        onKeyDown={(event) => {
          const key = event.nativeEvent;
          if (key.isComposing) return;
          if (key.key === "Escape") event.currentTarget.blur();
          const action = askKeyAction(key, value, busy);
          if (key.key !== "Enter" || action === "newline") return;
          event.preventDefault();
          if (action === "send") event.currentTarget.form?.requestSubmit();
        }}
      />
      <Menu
        action="depth"
        label={`Depth: ${choice.label}. Change the depth`}
        disabled={disabled}
        button={
          <>
            <Icon name={choice.icon} size={14} />
            {choice.label}
            <Icon name="down" size={12} />
          </>
        }
      >
        {(close) => (
          <DepthMenu
            depth={depth}
            onDepth={(next) => {
              onDepth(next);
              close();
            }}
          />
        )}
      </Menu>
      <button
        className="send"
        id="send"
        type="submit"
        aria-label={busy ? "Stop the answer" : "Send the question"}
        data-mode={busy ? "stop" : "ask"}
        disabled={disabled && !busy}
      >
        <Icon name={busy ? "stop" : "up"} />
      </button>
    </form>
  );
}
