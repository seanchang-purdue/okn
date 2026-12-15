"use client";

import { PANEL_MAX_WIDTH, PANEL_MIN_WIDTH } from "../contracts";

export function Resizer({
  width,
  onResize,
}: {
  width: number;
  onResize(px: number): void;
}) {
  function resize(px: number, viewport: number) {
    if (viewport <= 860) return;
    const max = Math.min(PANEL_MAX_WIDTH, viewport - 380);
    onResize(Math.max(PANEL_MIN_WIDTH, Math.min(max, Math.round(px))));
  }

  return (
    <div
      className="resizer"
      id="resizer"
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize the Insights panel"
      tabIndex={0}
      aria-valuemin={PANEL_MIN_WIDTH}
      aria-valuemax={PANEL_MAX_WIDTH}
      aria-valuenow={width}
      onPointerDown={(event) => {
        if (event.button === 0)
          event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        // The browser releases capture on pointerup and pointercancel.
        if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
        const viewport = window.innerWidth;
        resize(viewport - event.clientX - 3, viewport);
      }}
      onKeyDown={(event) => {
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        resize(
          width + (event.key === "ArrowLeft" ? 24 : -24),
          window.innerWidth
        );
      }}
    />
  );
}
