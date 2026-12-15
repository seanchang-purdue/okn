"use client";

import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

export function menuPosition(
  trigger: Pick<DOMRect, "left" | "top" | "bottom">,
  menuWidth: number,
  width: number,
  height: number
) {
  const left = Math.max(8, Math.min(trigger.left, width - menuWidth - 8));
  return trigger.top > height * 0.6
    ? { left, bottom: height - trigger.top + 6 }
    : { left, top: trigger.bottom + 6 };
}

export function listenForDismissal(
  target: EventTarget,
  inside: (event: Event) => boolean,
  close: (restoreFocus: boolean) => void
) {
  function dismiss(event: Event) {
    if (event.type === "keydown") {
      const key = event as KeyboardEvent;
      if (key.key === "Escape" && !key.isComposing) close(true);
    } else if (!inside(event)) {
      // When Tab moves away, keep focus on the new control.
      close(event.type === "pointerdown");
    }
  }

  const events = ["pointerdown", "focusin", "keydown"];
  const options = { capture: true };
  events.forEach((name) => target.addEventListener(name, dismiss, options));
  return () =>
    events.forEach((name) =>
      target.removeEventListener(name, dismiss, options)
    );
}

export function FloatingMenu({
  anchor,
  onClose,
  children,
  id,
}: {
  anchor: HTMLButtonElement | HTMLInputElement;
  onClose(): void;
  children: ReactNode;
  id?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const menu = ref.current!;
    function position() {
      const { left, top, bottom } = menuPosition(
        anchor.getBoundingClientRect(),
        menu.offsetWidth,
        window.innerWidth,
        window.innerHeight
      );
      menu.style.left = left + "px";
      menu.style.top = top === undefined ? "" : top + "px";
      menu.style.bottom = bottom === undefined ? "" : bottom + "px";
    }
    position();
    window.addEventListener("resize", position);
    const resize = new ResizeObserver(position);
    resize.observe(anchor);
    const stage = anchor.closest(".stage");
    if (stage) resize.observe(stage);
    // Search stays in the input so typing can refine the results.
    if (anchor instanceof HTMLButtonElement) {
      const first =
        menu.querySelector<HTMLElement>('input[type="radio"]:checked') ??
        menu.querySelector<HTMLElement>("input, select, button");
      first?.focus({ preventScroll: true });
    }

    const remove = listenForDismissal(
      document,
      (event) =>
        event.composedPath().includes(anchor) ||
        event.composedPath().includes(menu),
      (restoreFocus) => {
        if (restoreFocus) anchor.focus({ preventScroll: true });
        onClose();
      }
    );
    return () => {
      remove();
      resize.disconnect();
      window.removeEventListener("resize", position);
    };
  }, [anchor, onClose]);

  // The transformed ask box would otherwise contain the fixed menu.
  return createPortal(
    <div className="menu" ref={ref} id={id}>
      {children}
    </div>,
    anchor.closest(".okn2") ?? document.body
  );
}

export function Menu({
  action,
  label,
  button,
  children,
  disabled,
}: {
  action: "tools" | "filters" | "depth";
  label: string;
  button: ReactNode;
  children(close: () => void): ReactNode;
  disabled?: boolean;
}) {
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const close = useCallback(() => setAnchor(null), []);
  if (disabled && anchor) close();

  function finish() {
    anchor?.focus({ preventScroll: true });
    close();
  }

  return (
    <>
      <button
        className={action === "depth" ? "depth" : "tb"}
        id={action === "depth" ? "depth" : undefined}
        type="button"
        data-action={action}
        aria-label={label}
        aria-haspopup="true"
        aria-expanded={!!anchor}
        disabled={disabled}
        onClick={(event) => {
          if (anchor) finish();
          else setAnchor(event.currentTarget);
        }}
      >
        {button}
      </button>
      {anchor && (
        <FloatingMenu anchor={anchor} onClose={close}>
          {children(finish)}
        </FloatingMenu>
      )}
    </>
  );
}
