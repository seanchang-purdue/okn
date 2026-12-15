import { useSyncExternalStore } from "react";
import { initialWsState, wsState } from "../stores/websocketStore";

const subscribe = (notify: () => void) => wsState.listen(notify);
const getSnapshot = () => wsState.get();
const getServerSnapshot = () => initialWsState;

// Hydration must use the same initial snapshot as SSR, even if a sibling has
// already opened the socket. React reads the live snapshot after hydration.
export default function useWebsocketState() {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
