export const MODEL_CONFIGS = {
  CHAT: "/chat",
  SPARQL: "/sparql",
  AGENT: "/agent",
} as const;

export const AGENT_ENABLED = process.env.NEXT_PUBLIC_AGENT_ENABLED === "true";

export type ModelType = keyof typeof MODEL_CONFIGS;

// The engine the page opens on. Where the agent is not offered, the selector is
// hidden and the server may not mount the agent route, so the page stays on the
// legacy engine.
export const DEFAULT_MODEL: ModelType = AGENT_ENABLED ? "AGENT" : "CHAT";

// The one route that answers a map filter update. The agent and SPARQL routes
// take chat turns only and refuse every other frame.
export const MAP_FILTER_MODEL: ModelType = "CHAT";

export const getWsUrl = (model: ModelType) => {
  const baseUrl =
    process.env.NEXT_PUBLIC_CHATBOT_URL || "ws://localhost:8000/api/v1/ws";
  return `${baseUrl.replace(/\/+$/, "")}${MODEL_CONFIGS[model]}`;
};
