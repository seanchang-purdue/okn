// The icon set of the redesigned interface. The paths come from the approved prototype
// (docs/redesign/prototype-v2/kit.js in the workspace); they are fixed strings, never user text.
const PATHS = {
  "search": "<circle cx=\"11\" cy=\"11\" r=\"7\"/><path d=\"m21 21-4.3-4.3\"/>",
  "hash": "<path d=\"M5 9h14M5 15h14M10 4 8 20M16 4l-2 16\"/>",
  "compare": "<path d=\"M4 8h13M13 4l4 4-4 4M20 16H7M11 12l-4 4 4 4\"/>",
  "calendar": "<rect x=\"4\" y=\"5\" width=\"16\" height=\"15\" rx=\"2.5\"/><path d=\"M4 10h16M9 3v4M15 3v4\"/>",
  "target": "<circle cx=\"12\" cy=\"12\" r=\"8.5\"/><circle cx=\"12\" cy=\"12\" r=\"4.5\"/><circle cx=\"12\" cy=\"12\" r=\".6\"/>",
  "help": "<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M9.5 9.5a2.5 2.5 0 1 1 3.6 2.2c-.7.4-1.1.9-1.1 1.8M12 17v.5\"/>",
  "bolt": "<path d=\"M13 3 5 14h6l-1 7 8-11h-6z\"/>",
  "shield": "<path d=\"M12 3 5 6v5.5c0 4.2 2.9 7.6 7 9.5 4.1-1.9 7-5.3 7-9.5V6z\"/><path d=\"m9 12 2.2 2.2L15 10.5\"/>",
  "layers": "<path d=\"m12 3 9 5-9 5-9-5z\"/><path d=\"m3 13 9 5 9-5\"/>",
  "filter": "<path d=\"M4 6h16M7 12h10M10 18h4\"/>",
  "chart": "<path d=\"M4 20V10M10 20V4M16 20v-7M22 20H2\"/>",
  "grid": "<rect x=\"3\" y=\"3\" width=\"7\" height=\"7\" rx=\"1\"/><rect x=\"14\" y=\"3\" width=\"7\" height=\"7\" rx=\"1\"/><rect x=\"3\" y=\"14\" width=\"7\" height=\"7\" rx=\"1\"/><rect x=\"14\" y=\"14\" width=\"7\" height=\"7\" rx=\"1\"/>",
  "up": "<path d=\"M12 19V5M5 12l7-7 7 7\"/>",
  "right": "<path d=\"M5 12h14M13 6l6 6-6 6\"/>",
  "down": "<path d=\"m6 9 6 6 6-6\"/>",
  "chev": "<path d=\"m9 6 6 6-6 6\"/>",
  "ext": "<path d=\"M7 17 17 7M8 7h9v9\"/>",
  "x": "<path d=\"M18 6 6 18M6 6l12 12\"/>",
  "check": "<path d=\"m5 12 5 5 9-10\"/>",
  "alert": "<path d=\"M12 4 2.5 20h19z\"/><path d=\"M12 10v4M12 17.5v.5\"/>",
  "info": "<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M12 11v5M12 7.5v.5\"/>",
  "lock": "<rect x=\"5\" y=\"11\" width=\"14\" height=\"9\" rx=\"2\"/><path d=\"M8 11V8a4 4 0 0 1 8 0v3\"/>",
  "pin": "<path d=\"M12 21s7-6.2 7-11a7 7 0 0 0-14 0c0 4.8 7 11 7 11z\"/><circle cx=\"12\" cy=\"10\" r=\"2.5\"/>",
  "reset": "<path d=\"M3 12a9 9 0 1 0 3-6.7L3 8\"/><path d=\"M3 3v5h5\"/>",
  "plus": "<path d=\"M12 5v14M5 12h14\"/>",
  "minus": "<path d=\"M5 12h14\"/>",
  "stop": "<rect x=\"7\" y=\"7\" width=\"10\" height=\"10\" rx=\"1.5\"/>",
  "panel": "<rect x=\"3\" y=\"4\" width=\"18\" height=\"16\" rx=\"2\"/><path d=\"M15 4v16\"/>",
  "gear": "<circle cx=\"12\" cy=\"12\" r=\"3\"/><path d=\"M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2\"/>",
  "brain": "<path d=\"M9 4a3 3 0 0 0-3 3 3 3 0 0 0-2 5 3 3 0 0 0 2 5 3 3 0 0 0 6 0V7a3 3 0 0 0-3-3zM15 4a3 3 0 0 1 3 3 3 3 0 0 1 2 5 3 3 0 0 1-2 5 3 3 0 0 1-6 0\"/>",
  "doc": "<path d=\"M6 3h9l4 4v14H6z\"/><path d=\"M9 12h7M9 16h7M9 8h3\"/>",
  "msgs": "<path d=\"M4 5h16v11H9l-5 4z\"/>"
} as const;

export type IconName = keyof typeof PATHS;

export const ICON_NAMES = Object.keys(PATHS) as IconName[];

export function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  return (
    <svg
      className="ic"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: PATHS[name] }}
    />
  );
}
