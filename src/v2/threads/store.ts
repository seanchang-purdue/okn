import { atom } from "nanostores";
import {
  THREADS_STORAGE_KEY,
  type AssistantMessage,
  type Depth,
  type PartialReason,
  type Thread,
  type ThreadsState,
} from "../contracts";
import { emptyLedger, remember, titleFrom } from "./memory";
import {
  emptyThread,
  panelWidth,
  parseThreads,
  serializeThreads,
  unassigned,
} from "./storage";

export { estimateTokens, remember, titleFrom } from "./memory";
export { parseThreads, serializeThreads } from "./storage";

export const threadsStore = atom<ThreadsState>(parseThreads(null));

export function newConversationId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(
    ""
  );
}

function withConversation(thread: Thread): Thread {
  if (thread.conversationId !== unassigned) return thread;
  const createdAt = thread.createdAt || Date.now();
  return {
    ...thread,
    conversationId: newConversationId(),
    createdAt,
    updatedAt: Math.max(createdAt, thread.updatedAt),
  };
}

let hydrated = false;

export function hydrateThreads(): void {
  if (hydrated) return;
  let raw = null;
  try {
    raw = localStorage.getItem(THREADS_STORAGE_KEY);
  } catch {
    // Storage can be disabled even for reads.
  }
  const state = parseThreads(raw);
  hydrated = true;
  threadsStore.set({ ...state, threads: state.threads.map(withConversation) });
  threadsStore.listen((next) => {
    try {
      localStorage.setItem(THREADS_STORAGE_KEY, serializeThreads(next));
    } catch {
      // Keep the live chat usable if storage is blocked or full.
    }
  });
}

function active(state: ThreadsState): Thread {
  return state.threads.find((thread) => thread.id === state.activeId)!;
}

function updateThread(
  id: string,
  edit: (thread: Thread) => Thread,
  openPanel = false
): void {
  const state = threadsStore.get();
  const index = state.threads.findIndex((thread) => thread.id === id);
  if (index < 0) return;
  const previous = state.threads[index];
  const next = edit(previous);
  if (next === previous) return;
  const threads = state.threads.slice();
  // Several streaming updates can arrive within the same millisecond.
  threads[index] = {
    ...next,
    updatedAt: Math.max(Date.now(), previous.updatedAt + 1),
  };
  threadsStore.set({
    ...state,
    threads,
    panelOpen: openPanel || state.panelOpen,
  });
}

function createThread(): Thread {
  return emptyThread(
    "t" + newConversationId(),
    newConversationId(),
    Date.now()
  );
}

export function newThread(): string {
  const state = threadsStore.get();
  if (!active(state).messages.length) return state.activeId;
  const thread = createThread();
  threadsStore.set({
    ...state,
    threads: [...state.threads, thread],
    activeId: thread.id,
  });
  return thread.id;
}

export function switchThread(id: string): void {
  const state = threadsStore.get();
  if (
    state.activeId === id ||
    !state.threads.some((thread) => thread.id === id)
  )
    return;
  threadsStore.set({ ...state, activeId: id });
}

export function deleteThread(id: string): void {
  const state = threadsStore.get();
  const index = state.threads.findIndex((thread) => thread.id === id);
  if (index < 0) return;
  const threads = state.threads.filter((thread) => thread.id !== id);
  if (!threads.length) threads.push(createThread());
  const activeId =
    state.activeId === id
      ? (threads[index] ?? threads[index - 1]).id
      : state.activeId;
  threadsStore.set({ ...state, threads, activeId });
}

export function setDepth(depth: Depth): void {
  threadsStore.set({ ...threadsStore.get(), depth });
}

export function setPanelOpen(open: boolean): void {
  threadsStore.set({ ...threadsStore.get(), panelOpen: open });
}

export function setPanelWidth(px: number): void {
  threadsStore.set({ ...threadsStore.get(), panelWidth: panelWidth(px) });
}

export function addQuestion(
  text: string,
  depth: Depth
): {
  threadId: string;
  userId: string;
  assistantId: string;
} {
  const threadId = threadsStore.get().activeId;
  const userId = "m" + newConversationId();
  const assistantId = "m" + newConversationId();
  const question = text.trim();
  const at = Date.now();
  const assistant: AssistantMessage = {
    id: assistantId,
    role: "asst",
    question,
    depth,
    state: "running",
    at,
    steps: [],
    secs: 0,
    text: "",
    sources: {},
    checked: false,
    notes: [],
    figure: null,
    figureOpen: false,
    figureAuto: false,
    map: null,
    followUps: [],
    stepsOpen: false,
  };
  updateThread(
    threadId,
    (thread) => ({
      ...withConversation(thread),
      title: thread.messages.some((m) => m.role === "user")
        ? thread.title
        : titleFrom(question),
      messages: [
        ...thread.messages,
        { id: userId, role: "user", text: question, at },
        assistant,
      ],
    }),
    true
  );
  return { threadId, userId, assistantId };
}

function updateAssistant(
  threadId: string,
  messageId: string,
  edit: (m: AssistantMessage) => AssistantMessage,
  saveMemory = false
): void {
  updateThread(threadId, (thread) => {
    const index = thread.messages.findIndex(
      (message) => message.id === messageId
    );
    const message = thread.messages[index];
    if (message?.role !== "asst") return thread;
    const next = { ...edit(message), id: message.id, role: message.role };
    const messages = thread.messages.slice();
    messages[index] = next;
    const ledger =
      saveMemory && index >= thread.memoryFrom
        ? remember(thread.ledger, next)
        : thread.ledger;
    return { ...thread, messages, ledger };
  });
}

export function patchAssistant(
  threadId: string,
  messageId: string,
  patch: Partial<AssistantMessage> | ((m: AssistantMessage) => AssistantMessage)
): void {
  updateAssistant(threadId, messageId, (m) =>
    typeof patch === "function" ? patch(m) : { ...m, ...patch }
  );
}

export function finishAssistant(
  threadId: string,
  messageId: string,
  state: "done" | "partial" | "stopped",
  reason?: PartialReason
): void {
  updateAssistant(
    threadId,
    messageId,
    (message) => {
      const next = { ...message, state };
      if (state === "partial") next.reason = reason ?? "server_error";
      else delete next.reason;
      return next;
    },
    state === "done"
  );
}

function toggle(messageId: string, key: "stepsOpen" | "figureOpen"): void {
  const thread = threadsStore
    .get()
    .threads.find((t) => t.messages.some((m) => m.id === messageId));
  if (thread)
    patchAssistant(thread.id, messageId, (m) => ({ ...m, [key]: !m[key] }));
}

export function toggleSteps(messageId: string): void {
  toggle(messageId, "stepsOpen");
}

export function toggleFigure(messageId: string): void {
  toggle(messageId, "figureOpen");
}

export const MEMORY_CLEARED_NOTE = "Memory cleared. The chat stays.";

/** Start the thread's memory again from here. `note` is the line the thread
 *  shows; the caller gives another one when the memory ended for a reason the
 *  reader did not choose. */
export function clearMemory(
  threadId: string,
  note: string = MEMORY_CLEARED_NOTE
): void {
  updateThread(threadId, (thread) => ({
    ...thread,
    conversationId: newConversationId(),
    memoryFrom: thread.messages.length,
    ledger: emptyLedger(),
    messages: [
      ...thread.messages,
      {
        id: "m" + newConversationId(),
        role: "note",
        at: Date.now(),
        text: note,
      },
    ],
  }));
}

export function runningMessage(
  state: ThreadsState
): { threadId: string; message: AssistantMessage } | null {
  for (const thread of state.threads) {
    for (const message of thread.messages) {
      if (message.role === "asst" && message.state === "running")
        return { threadId: thread.id, message };
    }
  }
  return null;
}
