import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { attachPanelOverlay } from "@/v2/panel/overlay";

beforeEach(() => {
  vi.stubGlobal("document", new EventTarget());
  vi.stubGlobal(
    "window",
    Object.assign(new EventTarget(), { innerWidth: 900, innerHeight: 800 })
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function key(key: string) {
  document.dispatchEvent(Object.assign(new Event("keydown"), { key }));
}

it("places the menu, focuses the active thread, dismisses on Escape or an outside press and restores focus", () => {
  const rect = { left: 700, top: 24, bottom: 44 };
  const trigger = {
    getBoundingClientRect: () => rect,
    isConnected: true,
    focus: vi.fn(),
  };
  const active = { focus: vi.fn() };
  const menu = {
    style: { left: "", top: "", bottom: "" },
    offsetWidth: 320,
    querySelector: vi.fn(() => active),
  };
  const dismiss = vi.fn();
  const open = () =>
    attachPanelOverlay(dismiss, {
      trigger: trigger as unknown as HTMLButtonElement,
      menu: menu as unknown as HTMLDivElement,
    });
  const close = open();
  expect(menu.style).toEqual({ left: "572px", top: "50px", bottom: "" });
  expect(menu.querySelector).toHaveBeenCalledWith('[aria-current="true"]');
  expect(active.focus).toHaveBeenCalledOnce();
  function press(target: object) {
    document.dispatchEvent(
      Object.assign(new Event("pointerdown"), {
        composedPath: () => [target, document],
      })
    );
  }
  press(trigger);
  press(menu);
  key("Enter");
  expect(dismiss).not.toHaveBeenCalled();
  key("Escape");
  expect(dismiss).toHaveBeenCalledOnce();
  close();
  expect(trigger.focus).toHaveBeenCalledOnce();
  rect.left = 1;
  rect.top = 600;
  const closeAgain = open();
  expect(menu.style).toEqual({ left: "8px", top: "", bottom: "206px" });
  press(document);
  expect(dismiss).toHaveBeenCalledTimes(2);
  closeAgain();
  key("Escape");
  press(document);
  expect(dismiss).toHaveBeenCalledTimes(2);
  expect(trigger.focus).toHaveBeenCalledTimes(2);
});

it("leaves the source sheet open on an outside press and dismisses it on Escape", () => {
  const dismiss = vi.fn();
  const close = attachPanelOverlay(dismiss);
  document.dispatchEvent(new Event("pointerdown"));
  expect(dismiss).not.toHaveBeenCalled();
  key("Escape");
  close();
  key("Escape");
  expect(dismiss).toHaveBeenCalledOnce();
});
