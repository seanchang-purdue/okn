// src/stores/websocketStore.ts
import { atom, computed } from "nanostores";
import { WebSocketManager } from "../utils/websocket";
import {
  MAX_QUESTIONS,
  type Message,
  type StatusPayload,
  type ErrorCode,
  type StreamPayload,
  type ResponseBlockPayload,
  type AgentCompletion,
} from "../types/chat";
import type { FilterState } from "../types/filters";
import { validateMessage, createUserMessage } from "../utils/chat";
import { selectedCensusBlocks } from "./censusStore";
import { filtersStore, dateRangeStore } from "./filterStore";
import type { ModelType } from "../config/ws";
import { DEFAULT_MODEL, MAP_FILTER_MODEL, getWsUrl } from "../config/ws";
import { insightActions, insightState } from "./insightStore";
import { queryModeStore } from "./chatLayoutStore";
import type {
  InsightBlock,
  InsightBlockType,
  TextInsightBlock,
} from "../types/insight";

export const initialWsState = {
  isConnected: false,
  error: "",
  errorCode: "" as ErrorCode | "",
  retryable: false,
  messages: [] as Message[],
  streamingMessages: new Map<string, Message>(), // Map of messageId to streaming message
  geoJSONData: null as GeoJSON.FeatureCollection | null,
  loading: false,
  mapLoading: false,
  mapStatusMessage: "",
  remainingQuestions: MAX_QUESTIONS,
  currentFilters: {} as FilterState,
  currentEndpoint: DEFAULT_MODEL as ModelType,
  updateMap: true,
  currentStatus: null as StatusPayload | null,
};

export const wsState = atom(initialWsState);

// Narrow derived views — computed() only notifies subscribers when the
// selected value's identity changes, so components reading just these
// fields stop re-rendering on every per-token stream update.
export const wsGeoJSON = computed(wsState, (s) => s.geoJSONData);
export const wsMapLoading = computed(wsState, (s) => s.mapLoading);
export const wsMapStatusMessage = computed(wsState, (s) => s.mapStatusMessage);
export const wsCurrentStatus = computed(wsState, (s) => s.currentStatus);

// The number of turns the server has ended on the chat connection. On both
// routes the last frame of a turn is a "complete" status or an error, and the
// store counts it only after it has written everything that frame carries. A
// reader of this count can tell the end of a turn from the `loading` flag,
// which the store also clears earlier (before it writes a reply) and for other
// reasons.
export const wsTurnEnds = atom(0);

// What the agent's completion frame said about the turn in progress, or null
// when that turn has had no such frame. A question clears it.
export const wsAgentCompletion = atom<AgentCompletion | null>(null);
const countTurnEnd = () => wsTurnEnds.set(wsTurnEnds.get() + 1);

let wsManager: WebSocketManager | null = null;

// Map filter updates. The engine's own connection carries them when its route
// answers them. For every other engine they go on a connection of their own to
// the route that does, opened at the first update.
let mapFilterManager: WebSocketManager | null = null;
// The newest filters, held until that connection is open.
let waitingMapFilters: FilterState | null = null;
// True from an update sent on that connection until its points, its last
// status or its error arrive. A chat turn must not end the map's wait then.
let mapFilterInFlight = false;

const engineCarriesMapFilters = () =>
  wsState.get().currentEndpoint === MAP_FILTER_MODEL;

/** The map's loading state after an event on the chat connection. */
const mapWaitAfterChatEvent = (state: typeof initialWsState) =>
  mapFilterInFlight
    ? { mapLoading: state.mapLoading, mapStatusMessage: state.mapStatusMessage }
    : { mapLoading: false, mapStatusMessage: "" };

const closeMapFilterChannel = () => {
  waitingMapFilters = null;
  mapFilterInFlight = false;
  mapFilterManager?.close();
  mapFilterManager = null;
};

const openMapFilterChannel = (): WebSocketManager => {
  const manager = new WebSocketManager(
    getWsUrl(MAP_FILTER_MODEL),
    // No conversation runs on this connection.
    () => {},
    (connected: boolean) => {
      if (connected && waitingMapFilters) {
        const filters = waitingMapFilters;
        waitingMapFilters = null;
        manager.sendFilterUpdate(filters);
      }
    },
    (error: string, code?: string, retryable?: boolean) => {
      // The reader sees this update fail, so it must not run later by itself
      // when the connection comes back.
      waitingMapFilters = null;
      mapFilterInFlight = false;
      wsState.set({
        ...wsState.get(),
        error,
        errorCode: (code as ErrorCode) || "",
        retryable: retryable || false,
        mapLoading: false,
        mapStatusMessage: "",
      });
    },
    (data: GeoJSON.FeatureCollection) => {
      mapFilterInFlight = false;
      wsState.set({
        ...wsState.get(),
        geoJSONData: data,
        mapLoading: false,
        mapStatusMessage: "",
      });
    },
    (status: StatusPayload) => {
      if (!mapFilterInFlight) return;
      const currentState = wsState.get();
      if (status.stage === "complete") {
        mapFilterInFlight = false;
        wsState.set({ ...currentState, mapLoading: false, mapStatusMessage: "" });
        return;
      }
      wsState.set({
        ...currentState,
        mapStatusMessage: status.message || currentState.mapStatusMessage,
      });
    },
    undefined,
    undefined,
    { hasPendingRequest: () => mapFilterInFlight }
  );
  manager.connect();
  return manager;
};
let pendingInsightBlockId: string | null = null;
const structuredResponseMessageIds = new Set<string>();

/** Build a live FilterState snapshot from the persistent filter stores. */
const getCurrentFilters = (): FilterState => {
  const vals = filtersStore.get();
  const dr = dateRangeStore.get();
  return {
    ...vals,
    dateRange: dr
      ? [new Date(dr.start.toString()), new Date(dr.end.toString())]
      : undefined,
  } as FilterState;
};

const makePendingInsightBlockId = () =>
  `pending-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

const getInsightBlock = (id: string) =>
  insightState.get().blocks.find((block) => block.id === id);

const getTextBlock = (id: string): TextInsightBlock | undefined => {
  const block = getInsightBlock(id);
  return block?.type === "text" ? (block as TextInsightBlock) : undefined;
};

const toTextBlockData = (content: string): TextInsightBlock["data"] => ({
  markdown: content,
});

const getBlockTextContent = (data: unknown): string => {
  if (typeof data === "string") return data;
  if (!data || typeof data !== "object") return "";
  const record = data as Record<string, unknown>;
  if (typeof record["markdown"] === "string") return record["markdown"];
  if (typeof record["message"] === "string") return record["message"];
  if (typeof record["summary"] === "string") return record["summary"];
  return "";
};

const appendPendingTextBlock = (query: string) => {
  pendingInsightBlockId = makePendingInsightBlockId();
  insightActions.appendBlock({
    id: pendingInsightBlockId,
    type: "text",
    data: toTextBlockData(""),
    timestamp: Date.now(),
    streaming: true,
    query,
    // When this block stays, the answer's summary fills it.
    summary: true,
  });
};

const appendFollowUpBlockIfMissing = (
  messageId: string,
  quickActions: NonNullable<Message["quickActions"]>
) => {
  const followUpBlockId = `${messageId}:follow-up`;
  if (getInsightBlock(followUpBlockId)) return;

  insightActions.appendBlock({
    id: followUpBlockId,
    type: "follow-up",
    data: {
      suggestions: quickActions.map((action) => ({
        label: action.label,
        query: action.query,
        icon: action.icon,
      })),
    },
    timestamp: Date.now(),
    streaming: false,
    query: insightState.get().currentQuery ?? undefined,
  });
};

const VALID_BLOCK_TYPES: InsightBlockType[] = [
  "text",
  "stat",
  "chart",
  "table",
  "comparison",
  "map-action",
  "source",
  "follow-up",
  "section",
  "row",
  "callout",
];

const isInsightBlockType = (value: string): value is InsightBlockType =>
  VALID_BLOCK_TYPES.includes(value as InsightBlockType);

/**
 * Detect whether an emitted block tree carries any prose (text/callout)
 * content, descending into section/row containers. Used to decide when the
 * pending placeholder text block should be retired in favour of the resolved
 * report tree.
 */
const treeHasProse = (blocks: ResponseBlockPayload[]): boolean =>
  blocks.some((block) => {
    const type = String(block.type);
    if (type === "text" || type === "callout") return true;
    if (type === "section" || type === "row") {
      const children = (block.data as { children?: ResponseBlockPayload[] })
        ?.children;
      return Array.isArray(children) ? treeHasProse(children) : false;
    }
    return false;
  });

const appendStructuredBlocks = (
  messageId: string,
  blocks: ResponseBlockPayload[]
) => {
  if (blocks.length === 0) return;

  structuredResponseMessageIds.add(messageId);
  // The resolved report tree owns the prose now — retire the placeholder when
  // the emitted tree contains any prose (text/callout), even nested in a
  // section/row container.
  const hasTextBlock = treeHasProse(blocks);

  if (hasTextBlock) {
    insightActions.removeBlock(messageId);
    if (pendingInsightBlockId) {
      insightActions.removeBlock(pendingInsightBlockId);
      pendingInsightBlockId = null;
    }
  }

  blocks.forEach((block, index) => {
    const blockType = String(block.type);
    if (!isInsightBlockType(blockType)) return;

    const rawId =
      typeof block.id === "string" && block.id.trim().length > 0
        ? block.id
        : `${messageId}:block:${index}`;

    const existing = getInsightBlock(rawId);

    const nextBlock: InsightBlock = {
      id: rawId,
      type: blockType,
      data: block.data as InsightBlock["data"],
      timestamp: block.timestamp ?? Date.now(),
      streaming: block.streaming ?? false,
      query:
        block.query ??
        insightState.get().currentQuery ??
        undefined,
      semanticType: block.semanticType,
      role: block.role,
      meta: block.meta,
    } as InsightBlock;

    if (existing) {
      insightActions.updateBlock(rawId, nextBlock);
    } else {
      insightActions.appendBlock(nextBlock);
    }

    if (
      nextBlock.type === "text" &&
      (nextBlock.semanticType === "failure" || nextBlock.role === "failure")
    ) {
      const message = getBlockTextContent(nextBlock.data);
      if (message.trim().length > 0) {
        const currentState = wsState.get();
        wsState.set({
          ...currentState,
          error: message,
          errorCode: "PROCESSING_ERROR",
          retryable: true,
          loading: false,
        });
      }
    }
  });
};

const finalizeTextInsightBlock = (message: Message) => {
  const messageTextBlock = getTextBlock(message.id);

  if (messageTextBlock) {
    const nextContent =
      message.content && message.content.trim().length > 0
        ? message.content
        : messageTextBlock.data.markdown;

    insightActions.updateBlock(message.id, {
      data: toTextBlockData(nextContent),
      streaming: false,
      timestamp: message.timestamp || Date.now(),
      query: messageTextBlock.query ?? insightState.get().currentQuery ?? undefined,
    });
    return;
  }

  if (pendingInsightBlockId) {
    const pendingBlock = getTextBlock(pendingInsightBlockId);
    if (pendingBlock) {
      insightActions.updateBlock(pendingInsightBlockId, {
        id: message.id,
        data: toTextBlockData(message.content || pendingBlock.data.markdown),
        streaming: false,
        timestamp: message.timestamp || Date.now(),
        query: pendingBlock.query ?? insightState.get().currentQuery ?? undefined,
        summary: true,
      } as Partial<InsightBlock>);
      pendingInsightBlockId = null;
      return;
    }
    pendingInsightBlockId = null;
  }

  insightActions.appendBlock({
    id: message.id,
    type: "text",
    data: toTextBlockData(message.content || ""),
    timestamp: message.timestamp || Date.now(),
    streaming: false,
    query: insightState.get().currentQuery ?? undefined,
    summary: true,
  });
};

const applyStreamPayload = (streamPayload: StreamPayload): void => {
  const chunk = streamPayload.chunk ?? "";

  // BLOCK-DELTA path (structured composed report): if the id targets a prose
  // (text) or callout block anywhere in the report tree, grow ONLY that block's
  // markdown and return. Block ids are a separate namespace from the turn
  // summary's messageId, so this must NOT touch the chat-bubble streaming state
  // (doing so was leaking accumulated prose into wsState.messages on complete).
  const proseBlock = insightActions.getBlockById(streamPayload.messageId);

  if (
    proseBlock &&
    (proseBlock.type === "text" || proseBlock.type === "callout")
  ) {
    const currentMarkdown =
      (proseBlock.data as { markdown?: string }).markdown ?? "";
    insightActions.updateBlockInTree(streamPayload.messageId, {
      data: { ...proseBlock.data, markdown: `${currentMarkdown}${chunk}` },
      streaming: !streamPayload.isComplete,
    } as Partial<InsightBlock>);
    return;
  }

  // SUMMARY / legacy path: the id is the turn summary's own messageId (or a
  // legacy non-structured stream). Accumulate into the chat-bubble streaming
  // message; on completion, move it into the messages array.
  const currentState = wsState.get();
  const streamingMessages = new Map(currentState.streamingMessages);

  // Get or create the streaming message
  let streamingMessage = streamingMessages.get(streamPayload.messageId);

  if (!streamingMessage) {
    // Create new streaming message
    streamingMessage = {
      id: streamPayload.messageId,
      type: "system",
      content: "",
      timestamp: Date.now(),
      isComplete: false,
    };
  }

  // Append chunk to content
  streamingMessage = {
    ...streamingMessage,
    content: streamingMessage.content + chunk,
    isComplete: streamPayload.isComplete,
  };

  // Update the map
  streamingMessages.set(streamPayload.messageId, streamingMessage);

  // If streaming is complete, move to messages array
  if (streamPayload.isComplete) {
    // Remove from streaming messages
    streamingMessages.delete(streamPayload.messageId);

    // Get fresh state and check if message already exists
    const latestState = wsState.get();
    const alreadyExists = latestState.messages.some(
      (m) => m.id === streamPayload.messageId
    );

    if (!alreadyExists) {
      // Add to messages array with isComplete=false
      // The response handler will set isComplete=true and add chart/quickActions
      wsState.set({
        ...latestState,
        messages: [...latestState.messages, { ...streamingMessage, isComplete: false }],
        streamingMessages,
      });
    } else {
      // Just clear the streaming messages
      wsState.set({
        ...latestState,
        streamingMessages,
      });
    }
  } else {
    // Update streaming messages
    wsState.set({
      ...currentState,
      streamingMessages,
    });
  }

  // Legacy non-structured streaming: grow the pending placeholder, then fall
  // back to creating a top-level text block.
  if (pendingInsightBlockId) {
    const pendingBlock = getTextBlock(pendingInsightBlockId);
    if (pendingBlock) {
      insightActions.updateBlock(pendingInsightBlockId, {
        id: streamPayload.messageId,
        data: toTextBlockData(`${pendingBlock.data.markdown}${chunk}`),
        streaming: !streamPayload.isComplete,
        summary: true,
      } as Partial<InsightBlock>);
    }
    pendingInsightBlockId = null;
    return;
  }

  if (chunk.length > 0 || !streamPayload.isComplete) {
    // This text arrives on the turn's own message id: it is the answer's summary.
    // The structure of the answer is already in the list, so the mark lets the
    // renderer show the summary first.
    insightActions.appendBlock({
      id: streamPayload.messageId,
      type: "text",
      data: toTextBlockData(chunk),
      timestamp: Date.now(),
      streaming: !streamPayload.isComplete,
      query: insightState.get().currentQuery ?? undefined,
      summary: true,
    });
  }
};

// Coalesce per-chunk stream updates into a single store write every
// STREAM_FLUSH_MS. Map insertion order preserves cross-message ordering;
// string concat preserves per-message chunk order.
const streamBuffers = new Map<string, { payload: StreamPayload; chunk: string }>();
let streamFlushTimer: ReturnType<typeof setTimeout> | null = null;
const STREAM_FLUSH_MS = 33;

const flushStreamBuffers = () => {
  if (streamFlushTimer) {
    clearTimeout(streamFlushTimer);
    streamFlushTimer = null;
  }
  if (streamBuffers.size === 0) return;
  const pending = Array.from(streamBuffers.values());
  streamBuffers.clear();
  for (const { payload, chunk } of pending) {
    applyStreamPayload({ ...payload, chunk, isComplete: false });
  }
};

const createWebSocketManager = (endpoint: ModelType) => {
  // Disconnect existing connection if any
  if (wsManager) {
    wsManager.disconnect();
  }

  // Create new WebSocket manager with selected endpoint
  wsManager = new WebSocketManager(
    getWsUrl(endpoint),
    (message: Message) => {
      flushStreamBuffers();
      // Get fresh state to avoid race conditions with streaming
      const currentState = wsState.get();

      // Check if this message already exists (from streaming)
      const existingIndex = currentState.messages.findIndex(
        (m) => m.id === message.id
      );

      if (existingIndex >= 0) {
        // Update existing message with chart and quickActions
        const updatedMessages = [...currentState.messages];
        updatedMessages[existingIndex] = {
          ...updatedMessages[existingIndex],
          // Only update content if the incoming message has content
          ...(message.content && { content: message.content }),
          chart: message.chart || updatedMessages[existingIndex].chart,
          quickActions: message.quickActions || updatedMessages[existingIndex].quickActions,
          isComplete: true,
        };

        wsState.set({
          ...currentState,
          messages: updatedMessages,
          loading: false,
        });
      } else {
        // Message doesn't exist, add it
        wsState.set({
          ...currentState,
          messages: [...currentState.messages, { ...message, isComplete: true }],
          loading: false,
        });
      }

      const hasStructuredBlocks = structuredResponseMessageIds.has(message.id);

      if (hasStructuredBlocks) {
        const hasTextBlock = insightState
          .get()
          .blocks.some(
            (block) =>
              block.type === "text" &&
              (block.id === message.id ||
                block.id.startsWith(`${message.id}:block:`))
          );

        if (!hasTextBlock && message.content.trim().length > 0) {
          finalizeTextInsightBlock(message);
        }
        if (pendingInsightBlockId) {
          insightActions.removeBlock(pendingInsightBlockId);
          pendingInsightBlockId = null;
        }
      } else {
        // Structured blocks are the single source of truth for report content.
        // The legacy chart/artifact duplication paths are retired; only the
        // plain-text fallback and follow-up suggestions remain for
        // non-structured responses.
        finalizeTextInsightBlock(message);
        if (message.quickActions && message.quickActions.length > 0) {
          appendFollowUpBlockIfMissing(message.id, message.quickActions);
        }
      }

      structuredResponseMessageIds.delete(message.id);
      insightActions.setLoading(false);
    },
    (status: boolean) => {
      const currentState = wsState.get();
      wsState.set({ ...currentState, isConnected: status });
    },
    (error: string, code?: string, retryable?: boolean) => {
      flushStreamBuffers();
      const currentState = wsState.get();
      wsState.set({
        ...currentState,
        error,
        errorCode: (code as ErrorCode) || "",
        retryable: retryable || false,
        loading: false,
        ...mapWaitAfterChatEvent(currentState),
        currentStatus: null,
      });
      if (pendingInsightBlockId) {
        const pendingBlock = getTextBlock(pendingInsightBlockId);
        if (pendingBlock) {
          insightActions.updateBlock(pendingInsightBlockId, {
            data: toTextBlockData(
              pendingBlock.data.markdown || "Request failed. Please try again."
            ),
            streaming: false,
          });
        }
      }
      pendingInsightBlockId = null;
      structuredResponseMessageIds.clear();
      insightActions.setLoading(false);
      countTurnEnd();
    },
    (data: GeoJSON.FeatureCollection) => {
      const currentState = wsState.get();
      wsState.set({
        ...currentState,
        geoJSONData: data,
        mapLoading: false,
        mapStatusMessage: "",
      });
    },
    (status: StatusPayload) => {
      flushStreamBuffers();
      const currentState = wsState.get();
      wsState.set({
        ...currentState,
        currentStatus: status,
        // Backend is asking the user to rephrase — stop the loading spinner so
        // the input is re-enabled and they can type a follow-up.
        ...(status.stage === "needs_clarification" && {
          loading: false,
        }),
        ...(status.stage === "generating_map" && {
          mapLoading: true,
          mapStatusMessage: status.message || "Updating map...",
        }),
        // Clear status when complete
        ...(status.stage === "complete" && {
          currentStatus: null,
          loading: false,
          mapLoading: false,
          mapStatusMessage: "",
        }),
      });
      if (status.stage === "complete") {
        insightActions.setLoading(false);
        countTurnEnd();
      }
    },
    (streamPayload: StreamPayload) => {
      if (streamPayload.isComplete) {
        flushStreamBuffers();
        applyStreamPayload(streamPayload);
        return;
      }
      const existing = streamBuffers.get(streamPayload.messageId);
      streamBuffers.set(streamPayload.messageId, {
        payload: streamPayload,
        chunk: (existing?.chunk ?? "") + (streamPayload.chunk ?? ""),
      });
      if (!streamFlushTimer) {
        streamFlushTimer = setTimeout(flushStreamBuffers, STREAM_FLUSH_MS);
      }
    },
    (messageId: string, blocks: ResponseBlockPayload[]) => {
      flushStreamBuffers();
      appendStructuredBlocks(messageId, blocks);
    },
    {
      // A chat reply or a map (filter) update the UI is still waiting on.
      hasPendingRequest: () => {
        const { loading, mapLoading } = wsState.get();
        return loading || (mapLoading && !mapFilterInFlight);
      },
      onAgentCompletion: (completion) => wsAgentCompletion.set(completion),
    }
  );

  wsManager.connect();
  return wsManager;
};

// Initialize with default endpoint, in the browser only: Next also renders
// client components on the server, where Node's global WebSocket would open
// (and keep reconnecting) a socket from the server process.
if (typeof window !== "undefined") {
  createWebSocketManager(DEFAULT_MODEL);
}

// WebSocket actions
export const wsActions = {
  changeEndpoint: (endpoint: ModelType) => {
    const currentState = wsState.get();
    wsState.set({
      ...currentState,
      currentEndpoint: endpoint,
      messages: [], // Clear messages when switching endpoints
      streamingMessages: new Map<string, Message>(),
      error: "",
      errorCode: "",
      retryable: false,
      currentStatus: null,
      loading: false,
      mapLoading: false,
      mapStatusMessage: "",
      remainingQuestions: MAX_QUESTIONS,
    });
    pendingInsightBlockId = null;
    structuredResponseMessageIds.clear();
    streamBuffers.clear();
    if (streamFlushTimer) {
      clearTimeout(streamFlushTimer);
      streamFlushTimer = null;
    }
    insightActions.clearBlocks();
    closeMapFilterChannel();
    createWebSocketManager(endpoint);
  },

  sendMessage: (message: string) => {
    const currentState = wsState.get();
    const validationError = validateMessage(message);

    if (validationError) {
      wsState.set({ ...currentState, error: validationError });
      return;
    }

    if (currentState.remainingQuestions <= 0) {
      wsState.set({
        ...currentState,
        error: "Maximum questions reached",
      });
      return;
    }

    if (currentState.isConnected && wsManager) {
      wsAgentCompletion.set(null);
      insightActions.setCurrentQuery(message);
      insightActions.setLoading(true);
      appendPendingTextBlock(message);

      wsState.set({
        ...currentState,
        loading: true,
        // The previous request's error would otherwise keep covering the
        // status indicator for this one.
        error: "",
        errorCode: "",
        retryable: false,
        // Clear any lingering clarification status so the indicator resets
        // before the backend sends the first status of the new request.
        currentStatus: null,
        ...mapWaitAfterChatEvent(currentState),
        messages: [...currentState.messages, createUserMessage(message)],
        remainingQuestions: currentState.remainingQuestions - 1,
      });
      const filters = getCurrentFilters();
      const outMessage = filters.geography
        ? `${message} (Location: ${filters.geography})`
        : message;
      wsManager.sendChatMessage(
        outMessage,
        currentState.updateMap,
        true,
        queryModeStore.get(),
        filters
      );
    }
  },

  updateFilters: (filters: FilterState) => {
    const currentState = wsState.get();
    const waiting = {
      ...currentState,
      currentFilters: filters,
      mapLoading: true,
      mapStatusMessage: "Updating map...",
    };
    if (engineCarriesMapFilters()) {
      if (currentState.isConnected && wsManager) {
        wsState.set(waiting);
        wsManager.sendFilterUpdate(filters);
      }
      return;
    }
    wsState.set(waiting);
    mapFilterInFlight = true;
    if (mapFilterManager?.isConnected) {
      mapFilterManager.sendFilterUpdate(filters);
      return;
    }
    waitingMapFilters = filters;
    if (!mapFilterManager) {
      mapFilterManager = openMapFilterChannel();
    }
  },

  updateCensusTracts: (tracts: string[]) => {
    const currentState = wsState.get();
    if (currentState.isConnected && wsManager) {
      selectedCensusBlocks.set(tracts);
      wsManager.sendCensusUpdate(tracts);
    }
  },

  toggleMapUpdate: (value: boolean) => {
    const currentState = wsState.get();
    wsState.set({
      ...currentState,
      updateMap: value,
    });
  },

  generateSummary: () => {
    const currentState = wsState.get();
    if (currentState.isConnected && wsManager) {
      const selectedTracts = selectedCensusBlocks.get();
      const filters = currentState.currentFilters;

      let summaryPrompt = `Generate an analytical summary`;

      // Only add census tracts if there are selections
      if (selectedTracts && selectedTracts.length > 0) {
        summaryPrompt += `\nSelected Census Tracts: ${selectedTracts.join(", ")}`;
      }

      // Only add filters if they exist and aren't empty
      if (filters && Object.keys(filters).length > 0) {
        summaryPrompt += `\nApplied Filters: ${JSON.stringify(filters)}`;
      }

      wsState.set({
        ...currentState,
        loading: true,
        error: "",
        errorCode: "",
        retryable: false,
        messages: [
          ...currentState.messages,
          createUserMessage(
            "Generate an analytical summary for my selections."
          ),
        ],
        remainingQuestions: currentState.remainingQuestions - 1,
      });
      insightActions.setCurrentQuery(
        "Generate an analytical summary for my selections."
      );
      insightActions.setLoading(true);
      appendPendingTextBlock("Generate an analytical summary for my selections.");

      wsManager.sendChatMessage(summaryPrompt, undefined, false);
    }
  },

  setMapLoading: (loading: boolean) => {
    const currentState = wsState.get();
    wsState.set({
      ...currentState,
      mapLoading: loading,
      mapStatusMessage: loading
        ? currentState.mapStatusMessage || "Updating map..."
        : "",
    });
  },

  clearError: () => {
    wsState.set({ ...wsState.get(), error: "", errorCode: "", retryable: false });
  },

  reconnect: () => {
    // createWebSocketManager disconnects any prior manager and does NOT clear
    // messages/blocks/remainingQuestions, so the analysis survives a reconnect.
    createWebSocketManager(wsState.get().currentEndpoint);
  },

  resetChat: () => {
    wsState.set({
      ...wsState.get(),
      messages: [],
      streamingMessages: new Map<string, Message>(),
      remainingQuestions: MAX_QUESTIONS,
      error: "",
      loading: false,
      mapLoading: false,
      mapStatusMessage: "",
    });
    pendingInsightBlockId = null;
    structuredResponseMessageIds.clear();
    streamBuffers.clear();
    if (streamFlushTimer) {
      clearTimeout(streamFlushTimer);
      streamFlushTimer = null;
    }
    insightActions.clearBlocks();
  },
};

// Export the singleton instance getter
export const getWebSocketManager = () => wsManager;
