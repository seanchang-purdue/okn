import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useStore } from "@nanostores/react";
import { ChevronUp, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import useChat from "../../hooks/useChat";
import useWebsocketState from "../../hooks/useWebsocketState";
import InsightPanel from "../insight/InsightPanel";
import RecentsList from "./RecentsList";
import ArtifactModal from "../blocks/ArtifactModal";
import { MAX_CHARACTERS, MAX_QUESTIONS } from "../../types/chat";
import { wsActions } from "../../stores/websocketStore";
import { insightState } from "../../stores/insightStore";
import {
  DEFAULT_FILTER_VALUES,
  filtersStore,
  dateRangeStore,
} from "../../stores/filterStore";
import usePersistedStore from "../../hooks/usePersistedStore";
import { selectedCensusBlocks } from "../../stores/censusStore";
import AgentStepsPanel from "../status/AgentStepsPanel";
import StatusIndicator from "../status/StatusIndicator";
import ErrorDisplay from "../errors/ErrorDisplay";
import { AGENT_ENABLED, type ModelType } from "../../config/ws";
import {
  catalogCityKey,
  subscribeAgentSuggestions,
  type AgentSuggestionsState,
} from "../../services/agentSuggestions";

interface ChatBoxProps {
  selectedQuestion: string;
  onQuestionSent: () => void;
  setShowQuestions: React.Dispatch<React.SetStateAction<boolean>>;
  onChatStateChange?: (isEmpty: boolean) => void;
  onResetChat?: (resetFn: () => void) => void;
}

type ContextSuggestion = {
  label: string;
  query: string;
};

const isNonEmptyString = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0;

const humanizeTaxonomy = (value: string) =>
  value
    .split("_")
    .join(" ")
    .replace(/\b\w/g, (char) => char.toUpperCase());

const extractDateToken = (value: unknown): string | null => {
  if (typeof value === "string" && value.trim().length > 0) {
    return value;
  }
  if (
    value &&
    typeof value === "object" &&
    "toString" in value &&
    typeof value.toString === "function"
  ) {
    const token = value.toString().trim();
    if (token && token !== "[object Object]") {
      return token;
    }
  }
  return null;
};

const NO_CENSUS_BLOCKS: string[] = [];

const buildDateLabel = (dateRangeValue: unknown) => {
  if (!dateRangeValue || typeof dateRangeValue !== "object") {
    return "Default date range";
  }

  const rawRange = dateRangeValue as Record<string, unknown>;
  const start = extractDateToken(rawRange.start);
  const end = extractDateToken(rawRange.end);

  if (start && end) {
    const startYear = start.slice(0, 4);
    const endYear = end.slice(0, 4);
    if (/^\d{4}$/.test(startYear) && /^\d{4}$/.test(endYear)) {
      return `${startYear}-${endYear}`;
    }
    return `${start} to ${end}`;
  }
  return "Default date range";
};

const buildTaxonomyLabel = (taxonomyValue: unknown) => {
  if (!Array.isArray(taxonomyValue)) {
    return "All incident types";
  }

  const normalized = taxonomyValue
    .map((item) => String(item).trim())
    .filter((item) => item.length > 0);

  if (normalized.length === 0) {
    return "All incident types";
  }

  if (normalized.length === 1) {
    return humanizeTaxonomy(normalized[0]);
  }

  const [first, second] = normalized;
  const extra = normalized.length - 2;
  if (extra <= 0) {
    return `${humanizeTaxonomy(first)}, ${humanizeTaxonomy(second)}`;
  }
  return `${humanizeTaxonomy(first)}, ${humanizeTaxonomy(second)} +${extra}`;
};

const buildContextSuggestions = ({
  geography,
  taxonomyValue,
  selectedTracts,
}: {
  geography: string | null;
  taxonomyValue: unknown;
  selectedTracts: number;
}): ContextSuggestion[] => {
  if (selectedTracts > 0) {
    return [
      {
        label: "Compare selected tracts",
        query: `Compare the selected ${selectedTracts} census tract${selectedTracts === 1 ? "" : "s"} and summarize key incident differences.`,
      },
      {
        label: "Show 5-year trend",
        query: "Show the 5-year incident trend for the selected census tracts.",
      },
      {
        label: "Analyze demographics",
        query:
          "Analyze demographic context and incident patterns for the selected census tracts.",
      },
    ];
  }

  if (isNonEmptyString(geography)) {
    return [
      {
        label: "Explain local trend",
        query: `Explain the recent incident trend in ${geography}.`,
      },
      {
        label: "Compare to city average",
        query: `Compare incident patterns in ${geography} to the city-wide average.`,
      },
      {
        label: "Demographic context",
        query: `Analyze demographic context and incident patterns in ${geography}.`,
      },
    ];
  }

  const taxonomy = Array.isArray(taxonomyValue)
    ? taxonomyValue
        .map((item) => String(item).trim())
        .filter((item) => item.length > 0)
    : [];

  if (taxonomy.length > 0) {
    const firstCategory = humanizeTaxonomy(taxonomy[0]);
    return [
      {
        label: "Trend by time",
        query: `How has ${firstCategory.toLowerCase()} changed over time in the current scope?`,
      },
      {
        label: "Map concentration",
        query: `Where are ${firstCategory.toLowerCase()} incidents most concentrated?`,
      },
      {
        label: "Compare neighborhoods",
        query: `Compare ${firstCategory.toLowerCase()} across neighborhoods and highlight outliers.`,
      },
    ];
  }

  return [
    {
      label: "Hotspots overview",
      query: "Where are incident hotspots over the last 3 years?",
    },
    {
      label: "Trend by neighborhood",
      query:
        "Compare incident trends by neighborhood for the current date range.",
    },
  ];
};

const ChatBox = ({
  selectedQuestion,
  onQuestionSent,
  setShowQuestions,
  onChatStateChange,
  onResetChat,
}: ChatBoxProps) => {
  const {
    messages,
    streamingMessages,
    sendMessage,
    isConnected,
    loading,
    error,
    remainingQuestions,
    resetChat,
    currentStatus,
  } = useChat();

  const wsSnapshot = useWebsocketState();
  const { blocks } = useStore(insightState);
  // These three come from localStorage. The scope line shows them, so the first
  // client render must use what the server used (see usePersistedStore).
  const filtersValue = usePersistedStore(filtersStore, DEFAULT_FILTER_VALUES);
  const dateRangeValue = usePersistedStore(dateRangeStore, null);
  const censusBlocks = usePersistedStore(selectedCensusBlocks, NO_CENSUS_BLOCKS);

  const [draft, setDraft] = useState("");
  const [panelExpanded, setPanelExpanded] = useState(true);
  const [catalogSuggestions, setCatalogSuggestions] =
    useState<AgentSuggestionsState | null>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);

  const recents = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (m.type !== "user") continue;
      const q = m.content.trim();
      if (!q || seen.has(q)) continue;
      seen.add(q);
      out.push(q);
      if (out.length === 8) break;
    }
    return out;
  }, [messages]);

  const handleSendMessage = useCallback(
    (message: string) => {
      const trimmedMessage = message.trim();
      if (!trimmedMessage || remainingQuestions <= 0) return;
      sendMessage(trimmedMessage);
      setDraft("");
      setShowQuestions(false);
      setPanelExpanded(true);
    },
    [remainingQuestions, sendMessage, setShowQuestions],
  );

  const handleSuggestionClick = useCallback(
    (question: string) => {
      setDraft(question);
      handleSendMessage(question);
    },
    [handleSendMessage],
  );

  const hasActiveContent = blocks.length > 0 || streamingMessages.size > 0;
  const isAgent = wsSnapshot.currentEndpoint === "AGENT";
  const catalogCity = catalogCityKey(filtersValue.city);
  useEffect(() => {
    if (!isAgent || hasActiveContent) {
      setCatalogSuggestions(null);
      return;
    }
    return subscribeAgentSuggestions(catalogCity, setCatalogSuggestions);
  }, [isAgent, hasActiveContent, catalogCity]);
  // Hide the old scope synchronously; effect cleanup alone would leave a frame
  // where a city change could expose a stale, clickable suggestion.
  const currentCatalog =
    catalogSuggestions?.scope === catalogCity ? catalogSuggestions : null;
  // needs_clarification means the backend is waiting for the user to rephrase,
  // not that a query is in flight — keep the input enabled in that state.
  const isProcessing =
    loading ||
    (currentStatus !== null && currentStatus.stage !== "needs_clarification");
  const geographyLabel = isNonEmptyString(filtersValue.geography)
    ? filtersValue.geography
    : isNonEmptyString(filtersValue.city)
      ? filtersValue.city
      : null;
  const contextLabel = useMemo(() => {
    const location = geographyLabel ?? "All geography";
    const date = buildDateLabel(dateRangeValue);
    const taxonomy = buildTaxonomyLabel(filtersValue.incidentTaxonomy);
    const tractSelection =
      censusBlocks.length > 0
        ? `${censusBlocks.length} tract${censusBlocks.length === 1 ? "" : "s"} selected`
        : null;

    return [location, date, taxonomy, tractSelection]
      .filter((part): part is string => Boolean(part))
      .join(" | ");
  }, [
    geographyLabel,
    dateRangeValue,
    filtersValue.incidentTaxonomy,
    censusBlocks.length,
  ]);
  const legacySuggestions = useMemo(
    () =>
      buildContextSuggestions({
        geography: geographyLabel,
        taxonomyValue: filtersValue.incidentTaxonomy,
        selectedTracts: censusBlocks.length,
      }),
    [geographyLabel, filtersValue.incidentTaxonomy, censusBlocks.length],
  );
  const contextualSuggestions = isAgent
    ? (currentCatalog?.suggestions ?? [])
    : legacySuggestions;
  const connectionState = useMemo<
    "connected" | "reconnecting" | "offline"
  >(() => {
    if (isConnected) return "connected";
    if (error.trim().length > 0 && wsSnapshot.retryable === false) {
      return "offline";
    }
    return "reconnecting";
  }, [error, isConnected, wsSnapshot.retryable]);
  const connectionLabel =
    connectionState === "connected"
      ? "Connected"
      : connectionState === "offline"
        ? "Offline"
        : "Reconnecting...";
  const connectionDotClass =
    connectionState === "connected"
      ? "bg-emerald-500"
      : connectionState === "offline"
        ? "bg-muted-foreground"
        : "bg-amber-500";
  const displayContextLabel = contextLabel.split(" | ").join(" · ");

  useEffect(() => {
    if (!selectedQuestion) return;
    setDraft(selectedQuestion);
    handleSendMessage(selectedQuestion);
    onQuestionSent();
  }, [selectedQuestion, handleSendMessage, onQuestionSent]);

  useEffect(() => {
    setShowQuestions(!hasActiveContent);
  }, [hasActiveContent, setShowQuestions]);

  useEffect(() => {
    if (onChatStateChange) {
      onChatStateChange(!hasActiveContent);
    }
  }, [hasActiveContent, onChatStateChange]);

  useEffect(() => {
    if (onResetChat) {
      onResetChat(resetChat);
    }
  }, [resetChat, onResetChat]);

  useEffect(() => {
    if (hasActiveContent) {
      setPanelExpanded(true);
    }
  }, [hasActiveContent]);

  // When the backend asks for clarification, put the cursor back in the
  // composer so the user can rephrase immediately. The store re-enables the
  // input on needs_clarification and clears currentStatus on the next send,
  // so the banner self-dismisses.
  const needsClarification = currentStatus?.stage === "needs_clarification";
  useEffect(() => {
    if (needsClarification) {
      composerRef.current?.focus();
    }
  }, [needsClarification]);

  return (
    <section className="relative flex h-full min-h-0 flex-col overflow-hidden">
      <ArtifactModal />

      <div className="flex h-9 shrink-0 items-center gap-2 border-b border-border px-4 text-xs text-muted-foreground">
        {AGENT_ENABLED ? (
          <select
            aria-label="Analysis engine"
            value={wsSnapshot.currentEndpoint}
            onChange={(event) =>
              wsActions.changeEndpoint(event.target.value as ModelType)
            }
            className="max-w-32 bg-transparent text-xs text-foreground"
          >
            <option value="CHAT">OKN AI</option>
            <option value="SPARQL">OKN AI (beta)</option>
            <option value="AGENT">Analyst agent</option>
          </select>
        ) : (
          <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            OKN
          </span>
        )}
        <span className={`h-2 w-2 rounded-full ${connectionDotClass}`} />
        <span>{connectionLabel}</span>
        <span aria-hidden="true">·</span>
        <span className="min-w-0 flex-1 truncate">{displayContextLabel}</span>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={() => setPanelExpanded((expanded) => !expanded)}
          aria-expanded={panelExpanded}
          aria-label="Toggle answer panel"
        >
          <ChevronUp
            className={cn(
              "size-4 transition-transform",
              !panelExpanded && "rotate-180",
            )}
          />
        </Button>
      </div>

      {/* System feedback zone — renders exactly one of, by precedence:
          error banner > clarification banner > reconnect row > status rail.
          Lives outside panelExpanded so it stays visible when collapsed. */}
      <div className="shrink-0">
        {error.trim() !== "" ? (
          <div className="px-3 py-2">
            <ErrorDisplay
              error={error}
              errorCode={wsSnapshot.errorCode}
              retryable={wsSnapshot.retryable}
              onDismiss={wsActions.clearError}
            />
          </div>
        ) : needsClarification ? (
          <div className="mx-3 my-2 flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-xs text-amber-600 dark:text-amber-500">
            <AlertTriangle
              className="mt-0.5 size-3.5 shrink-0"
              aria-hidden="true"
            />
            <span>
              {currentStatus?.message ||
                "Could you rephrase or add more detail to your question?"}
            </span>
          </div>
        ) : connectionState !== "connected" ? (
          <div className="mx-3 my-2 flex items-center justify-between gap-3 rounded-lg border border-border bg-muted px-3 py-2">
            <div className="flex min-w-0 items-center gap-2">
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${connectionDotClass} ${
                  connectionState === "reconnecting" ? "chat-dot" : ""
                }`}
              />
              <span className="truncate text-xs text-muted-foreground">
                {connectionState === "reconnecting"
                  ? "Connecting…"
                  : "Connection lost — your analysis is preserved."}
              </span>
            </div>
            <Button
              type="button"
              size="sm"
              onClick={() => wsActions.reconnect()}
              className="shrink-0"
            >
              Reconnect
            </Button>
          </div>
        ) : (
          <StatusIndicator status={currentStatus} />
        )}
      </div>

      {panelExpanded && (
        <>
          <RecentsList items={recents} onSelect={(q) => handleSendMessage(q)} />

          <AgentStepsPanel />

          <div className="relative z-10 min-h-0 flex-1 overflow-hidden">
            <InsightPanel
              onSendMessage={handleSendMessage}
              disabled={!isConnected || isProcessing}
              loading={isProcessing}
              connectionState={connectionState}
              contextLabel={contextLabel}
              contextualSuggestions={contextualSuggestions}
              catalogStatus={
                isAgent ? (currentCatalog?.status ?? "loading") : undefined
              }
              onSelectContextSuggestion={handleSuggestionClick}
            />
          </div>
        </>
      )}
    </section>
  );
};

export default ChatBox;
