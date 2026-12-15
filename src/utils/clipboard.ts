/** Clipboard denial is an expected browser condition, not a console error. */
export async function copyText(text: string): Promise<boolean> {
  if (typeof document === "undefined" || !document.hasFocus() || !navigator.clipboard) return false;
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
