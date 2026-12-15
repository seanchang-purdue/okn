// src/hooks/useChat.ts
import useWebsocketState from "./useWebsocketState";
import type { ChatHook } from "../types/chat";
import { wsActions } from "../stores/websocketStore";

const useChat = (): ChatHook => {
  const state = useWebsocketState();

  return {
    messages: state.messages,
    streamingMessages: state.streamingMessages,
    sendMessage: wsActions.sendMessage,
    isConnected: state.isConnected,
    loading: state.loading,
    mapLoading: state.mapLoading,
    mapStatusMessage: state.mapStatusMessage,
    error: state.error,
    remainingQuestions: state.remainingQuestions,
    resetChat: wsActions.resetChat,
    updateFilters: wsActions.updateFilters,
    updateCensusTracts: wsActions.updateCensusTracts,
    generateSummary: wsActions.generateSummary,
    currentStatus: state.currentStatus,
  };
};

export default useChat;
