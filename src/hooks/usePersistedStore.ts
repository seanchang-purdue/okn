import { useSyncExternalStore } from "react";
import type { ReadableAtom } from "nanostores";

/**
 * Read a store that the browser restores from localStorage.
 *
 * The server never sees the stored value, so the first client render must show
 * what the server showed, or React reports a hydration mismatch and rebuilds the
 * tree. During hydration this returns `serverValue`; after it, the live value.
 * `serverValue` must be the store's initial value and a stable reference.
 */
export default function usePersistedStore<T>(
  store: ReadableAtom<T>,
  serverValue: T
): T {
  return useSyncExternalStore(
    (notify) => store.listen(notify),
    () => store.get(),
    () => serverValue
  );
}
