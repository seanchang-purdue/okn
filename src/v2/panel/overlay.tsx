"use client";

interface ThreadPopup {
  trigger: HTMLButtonElement;
  menu: HTMLDivElement;
}

// Only the topmost view listens for Escape. The source sheet stays open
// when the reader clicks elsewhere, including on another number.
export function attachPanelOverlay(dismiss: () => void, popup?: ThreadPopup) {
  function escape(event: KeyboardEvent) {
    if (event.key === "Escape" && !event.defaultPrevented) {
      event.preventDefault();
      dismiss();
    }
  }
  document.addEventListener("keydown", escape);
  if (!popup) return () => document.removeEventListener("keydown", escape);

  const { trigger, menu } = popup;
  function place() {
    const rect = trigger.getBoundingClientRect();
    const up = rect.top > window.innerHeight * 0.6;
    const left = Math.max(
      8,
      Math.min(rect.left, window.innerWidth - menu.offsetWidth - 8)
    );
    menu.style.left = left + "px";
    menu.style.top = up ? "" : rect.bottom + 6 + "px";
    menu.style.bottom = up ? window.innerHeight - rect.top + 6 + "px" : "";
  }
  function outside(event: Event) {
    const path = event.composedPath();
    if (!path.includes(trigger) && !path.includes(menu)) dismiss();
  }
  place();
  menu.querySelector<HTMLButtonElement>('[aria-current="true"]')?.focus();
  document.addEventListener("pointerdown", outside);
  document.addEventListener("click", outside);
  window.addEventListener("resize", place);
  return () => {
    document.removeEventListener("keydown", escape);
    document.removeEventListener("pointerdown", outside);
    document.removeEventListener("click", outside);
    window.removeEventListener("resize", place);
    if (trigger.isConnected) trigger.focus();
  };
}
