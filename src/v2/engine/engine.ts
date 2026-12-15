// The engine adapter: it runs a question on the existing socket stores and
// mirrors the answer into the active thread.
//
// The socket stores (websocketStore, insightStore) already turn frames into
// blocks, buffer the stream and reconnect. They hold one conversation at a
// time; the threads hold the history. So this module owns three things only:
// which route a depth uses, the one answer in progress, and what happens to
// the connection when the reader changes thread.

import { atom } from "nanostores";
import { getStageInfo } from "../../components/status/StatusIndicator";
import type { ModelType } from "../../config/ws";
import { insightState } from "../../stores/insightStore";
import { mapActionActions } from "../../stores/mapActionStore";
import {
  wsActions,
  wsState,
  wsTurnEnds,
} from "../../stores/websocketStore";
import { CONNECTION_LOST_MESSAGE } from "../../utils/websocket";
import { answerFromBlocks, figureOpens, partialReason } from "../answer";
import type {
  AssistantMessage,
  ConnectionState,
  Depth,
  EngineActions,
  PartialReason,
} from "../contracts";
import {
  addQuestion,
  clearMemory,
  finishAssistant,
  patchAssistant,
  runningMessage,
  threadsStore,
} from "../threads/store";
import {
  emptyTrace,
  finishedPatch,
  runningPatch,
  traceStatus,
  type TurnTrace,
} from "./turn";

/** Full is the analyst agent. Quick is the legacy engine, which runs no check. */
export const ROUTE_OF_DEPTH: Record<Depth, ModelType> = {
  full: "AGENT",
  quick: "CHAT",
};

interface ActiveTurn {
  threadId: string;
  messageId: string;
  question: string;
  depth: Depth;
  startedAt: number;
  trace: TurnTrace;
  /** waiting: for an open connection on the right route. sending: the socket
   *  store is taking the question; it updates two stores in turn, and the state
   *  between the two updates says nothing about the answer. sent: the answer
   *  is the store's state from here on. */
  phase: "waiting" | "sending" | "sent";
  /** The socket store's count of questions when this one was sent. */
  turn: number;
  /** The store's count of ended turns when this question was sent. The answer
   *  is over when the count is higher. */
  endsAtSend: number;
}

let active: ActiveTurn | null = null;
let stopListening: (() => void) | null = null;
// True while the socket store replaces its connection. It does that in several
// updates; between them the state still says "connected" for the socket that
// is being closed, and a question sent then would go to the old route.
let changingConnection = false;
// The connection state at the last look, to see a socket that came back.
let wasConnected = false;

export const connectionState = atom<ConnectionState>("connecting");
/** The message whose scope the map shows now, or null. */
export const mapShownFor = atom<string | null>(null);

const stageLabel = (stage: Parameters<typeof getStageInfo>[0]) =>
  getStageInfo(stage).text;

const partsNow = (turn: ActiveTurn) => {
  const insight = insightState.get();
  return answerFromBlocks(
    insight.blocks.filter((block) => block.turn === turn.turn),
    turn.question
  );
};

/** End the answer in progress. `refusal` is the socket store's own reason for
 *  not sending the question; the server's error text is never copied into a
 *  message. */
const end = (failure: PartialReason | null, refusal = "") => {
  if (!active) return;
  const turn = active;
  active = null;
  const now = Date.now();
  const parts = partsNow(turn);
  const patch = finishedPatch({
    parts,
    trace: turn.trace,
    depth: turn.depth,
    startedAt: turn.startedAt,
    now,
    failure,
    figureIsTheAnswer: figureOpens(turn.question, parts.figure),
  });
  patchAssistant(turn.threadId, turn.messageId, {
    ...patch,
    text: patch.text || refusal,
  });
  finishAssistant(
    turn.threadId,
    turn.messageId,
    failure ? "partial" : "done",
    failure ?? undefined
  );
  if (!failure && parts.map) {
    mapActionActions.execute(parts.map.action);
    mapShownFor.set(turn.messageId);
  }
};

const send = (turn: ActiveTurn) => {
  turn.phase = "sending";
  turn.endsAtSend = wsTurnEnds.get();
  wsActions.sendMessage(turn.question);
  turn.turn = insightState.get().turn;
  turn.phase = "sent";
  const ws = wsState.get();
  if (!ws.loading) {
    // The store refused the question (too long, or the limit of questions on
    // one connection) and said why.
    end("server_error", ws.error);
    return;
  }
  sync();
};

const sync = () => {
  if (changingConnection) return;
  const ws = wsState.get();
  // The socket manager retries for ever, so a closed socket is "connecting"
  // unless the browser itself reports no network.
  const noNetwork =
    typeof navigator !== "undefined" && navigator.onLine === false;
  connectionState.set(
    ws.isConnected ? "connected" : noNetwork ? "offline" : "connecting"
  );
  // Every new connection is a new conversation on the server, also one that
  // opened by itself after a drop.
  if (ws.isConnected && !wasConnected) markConversationRestart();
  wasConnected = ws.isConnected;
  if (!active) return;
  const turn = active;

  if (turn.phase === "sending") return;
  if (turn.phase === "waiting") {
    if (ws.isConnected && ws.currentEndpoint === ROUTE_OF_DEPTH[turn.depth]) {
      send(turn);
    }
    return;
  }

  const now = Date.now();
  turn.trace = traceStatus(
    turn.trace,
    ws.currentStatus,
    stageLabel,
    now,
    turn.depth === "full"
  );

  // The answer is over on the last frame of its turn, not when the store
  // stops loading: the store clears that flag before it writes the reply.
  if (wsTurnEnds.get() === turn.endsAtSend) {
    if (!ws.isConnected) {
      // The socket that carried the question is gone, so its last frame can
      // never come. The store reports a loss only while it is loading, and it
      // stops loading on the reply, before the last frame.
      end("connection_lost");
      return;
    }
    patchAssistant(
      turn.threadId,
      turn.messageId,
      runningPatch(partsNow(turn), turn.trace, turn.startedAt, now)
    );
    return;
  }
  if (ws.error) {
    end(
      ws.error === CONNECTION_LOST_MESSAGE
        ? "connection_lost"
        : partialReason(ws.errorCode || undefined)
    );
    return;
  }
  // The server finished, but said first that the result is partial.
  end(
    turn.trace.degradedReason
      ? partialReason(undefined, turn.trace.degradedReason)
      : null
  );
};

/** Start mirroring the socket stores. Returns the function that stops it. */
export function startEngine(): () => void {
  if (stopListening) return stopListening;
  const offWs = wsState.listen(sync);
  const offInsight = insightState.listen(sync);
  const offEnds = wsTurnEnds.listen(sync);
  sync();
  stopListening = () => {
    offWs();
    offInsight();
    offEnds();
    stopListening = null;
  };
  return stopListening;
}

export const RESTART_NOTE =
  "The assistant started a new conversation here. It does not remember the answers above.";

/** The server keeps one conversation for each connection and cannot continue
 *  an old one. When a thread with finished answers gets a new connection, the
 *  thread says so and its memory starts again, so the memory bar stays true. */
export function markConversationRestart(threadId?: string): void {
  const state = threadsStore.get();
  const thread = state.threads.find(
    (candidate) => candidate.id === (threadId ?? state.activeId)
  );
  if (!thread) return;
  const remembered = thread.messages
    .slice(thread.memoryFrom)
    .some((message) => message.role === "asst" && message.state === "done");
  if (remembered) clearMemory(thread.id, RESTART_NOTE);
}

/** Drop the server conversation: a new connection, and no blocks or messages
 *  of the old one. The threads keep the history. */
function freshConnection(route: ModelType) {
  changingConnection = true;
  try {
    if (wsState.get().currentEndpoint !== route) {
      wsActions.changeEndpoint(route);
    } else {
      wsActions.resetChat();
      wsActions.reconnect();
    }
  } finally {
    changingConnection = false;
  }
  sync();
}

/** The reader opened another thread. A running answer is stopped first; the
 *  server keeps one conversation for each connection, so the thread starts a
 *  new one. */
export function activateThread(): void {
  engine.stop();
  mapShownFor.set(null);
  freshConnection(ROUTE_OF_DEPTH[threadsStore.get().depth]);
  markConversationRestart();
}

const findAssistant = (messageId: string): AssistantMessage | null => {
  for (const thread of threadsStore.get().threads) {
    const found = thread.messages.find((message) => message.id === messageId);
    if (found && found.role === "asst") return found;
  }
  return null;
};

export const engine: EngineActions = {
  ask(question, options = {}) {
    const text = question.trim();
    if (!text || active || runningMessage(threadsStore.get())) return;
    const depth = options.depth ?? threadsStore.get().depth;
    const route = ROUTE_OF_DEPTH[depth];
    const ws = wsState.get();
    const changesRoute = ws.currentEndpoint !== route;
    // The question will go out on a new connection when the route changes or
    // the socket is down. The note goes above the question it applies to.
    if (changesRoute || !ws.isConnected) markConversationRestart();
    const ids = addQuestion(text, depth);
    const now = Date.now();
    active = {
      threadId: ids.threadId,
      messageId: ids.assistantId,
      question: text,
      depth,
      startedAt: now,
      trace: emptyTrace(now),
      phase: "waiting",
      turn: -1,
      endsAtSend: -1,
    };
    if (changesRoute) {
      // Another route means another connection. The question waits in `active`
      // and goes out when that connection is open (see sync).
      freshConnection(route);
    } else {
      sync();
    }
  },

  stop() {
    if (!active) return;
    const turn = active;
    active = null;
    const now = Date.now();
    patchAssistant(
      turn.threadId,
      turn.messageId,
      runningPatch(partsNow(turn), turn.trace, turn.startedAt, now)
    );
    finishAssistant(turn.threadId, turn.messageId, "stopped");
    // The server has no stop frame. Closing the connection ends its work on
    // this answer; the next question opens a new conversation.
    freshConnection(ROUTE_OF_DEPTH[turn.depth]);
    markConversationRestart(turn.threadId);
  },

  retry(messageId, depth) {
    const message = findAssistant(messageId);
    if (!message || message.state === "running") return;
    engine.ask(message.question, { depth: depth ?? message.depth });
  },

  showOnMap(messageId) {
    const message = findAssistant(messageId);
    if (!message?.map) return;
    mapActionActions.execute(message.map.action);
    mapShownFor.set(messageId);
  },
};
