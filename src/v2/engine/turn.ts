// One answer in progress: how the engine's status frames become the steps of a
// chat message, and how the engine's state becomes the message itself. Pure
// functions; the wiring to the socket stores is in engine.ts.

import type { StatusPayload, StatusStage } from "../../types/chat";
import type { AnswerParts } from "../answer";
import type {
  AssistantMessage,
  Depth,
  PartialReason,
  Step,
} from "../contracts";

export interface TurnTrace {
  steps: Step[];
  /** The stage of the last step, or null before the first status. */
  stage: StatusStage | null;
  /** When the last step started, in ms. */
  stepStartedAt: number;
  /** The engine's check rejected the answer at least once in this turn. */
  validationFailed: boolean;
  /** The server said it finishes this answer with partial results, and why. */
  degradedReason: string | null;
  /** The engine asked the reader a question back instead of answering. */
  askedBack: boolean;
}

export const emptyTrace = (now: number): TurnTrace => ({
  steps: [],
  stage: null,
  stepStartedAt: now,
  validationFailed: false,
  degradedReason: null,
  askedBack: false,
});

// The agent sends this stage every 20 s as a heartbeat. It is a step only when
// nothing else has been said yet.
const HEARTBEAT: StatusStage = "agent_thinking";

/** The time between two clock readings, in seconds with one decimal. */
export const seconds = (from: number, to: number) =>
  Math.max(0, Math.round((to - from) / 100) / 10);

// The agent's lifecycle arrives as events. Its one direct status frame with this
// stage says "Finishing with partial results (<reason>)": the answer that
// follows is not a full answer. The legacy engine uses the stage for ordinary
// work, so the rule holds on the agent route only.
const DEGRADED_STAGE: StatusStage = "processing_results";
const DEGRADED_LABEL = "Finishing with partial results";

const degradedReasonOf = (message: string): string => {
  const inBrackets = /\(([^()]+)\)\s*$/.exec(message);
  return inBrackets ? inBrackets[1].trim() : "degraded";
};

/** Add one status frame to the trace. A run of frames with the same stage is
 *  one step. `agent` is true on the agent route. */
export function traceStatus(
  trace: TurnTrace,
  status: StatusPayload | null,
  label: (stage: StatusStage) => string,
  now: number,
  agent = false
): TurnTrace {
  if (!status || status.stage === "complete") return trace;
  const { stage } = status;
  if (stage === trace.stage) return trace;
  if (stage === HEARTBEAT && trace.steps.length > 0) return trace;
  const degraded = agent && stage === DEGRADED_STAGE;

  const closed = trace.steps.map((step, index) =>
    index === trace.steps.length - 1 && step.state === "running"
      ? { ...step, state: "done" as const, secs: seconds(trace.stepStartedAt, now) }
      : step
  );
  const failed = stage === "validation_failed" || degraded;
  return {
    steps: [
      ...closed,
      {
        id: `s${closed.length + 1}`,
        label: degraded ? DEGRADED_LABEL : label(stage),
        state: failed ? "failed" : "running",
        secs: 0,
      },
    ],
    stage,
    stepStartedAt: now,
    validationFailed: trace.validationFailed || stage === "validation_failed",
    degradedReason: degraded
      ? degradedReasonOf(status.message)
      : trace.degradedReason,
    askedBack: trace.askedBack || stage === "needs_clarification",
  };
}

/** End the trace: the step that still runs is done, or failed when the turn
 *  failed. */
export function closeTrace(
  trace: TurnTrace,
  now: number,
  failed: boolean
): TurnTrace {
  return {
    ...trace,
    steps: trace.steps.map((step, index) =>
      index === trace.steps.length - 1 && step.state === "running"
        ? {
            ...step,
            state: failed ? ("failed" as const) : ("done" as const),
            secs: seconds(trace.stepStartedAt, now),
          }
        : step
    ),
  };
}

/** The message fields while the answer is still being written. */
export function runningPatch(
  parts: AnswerParts,
  trace: TurnTrace,
  startedAt: number,
  now: number
): Partial<AssistantMessage> {
  return {
    text: parts.text,
    sources: parts.sources,
    notes: parts.notes,
    steps: trace.steps,
    secs: seconds(startedAt, now),
  };
}

export interface TurnEnd {
  parts: AnswerParts;
  trace: TurnTrace;
  depth: Depth;
  startedAt: number;
  now: number;
  /** Set when the engine reported an error. */
  failure: PartialReason | null;
  /** The figure opens by itself for this question. */
  figureIsTheAnswer: boolean;
  /** The server's completion frame says the answer is clean: not degraded, no
   *  listed problem, and an answer, not a question back. False when the turn
   *  had no completion frame. */
  serverClean: boolean;
}

/** The message fields at the end of an answer. "Checked" is a positive
 *  statement: the Full depth, no error, and the server's completion frame says
 *  the answer is clean. The status frames can only take it away. */
export function finishedPatch(end: TurnEnd): Partial<AssistantMessage> {
  const failed = end.failure !== null;
  const trace = closeTrace(end.trace, end.now, failed);
  return {
    text: end.parts.text,
    sources: end.parts.sources,
    notes: end.parts.notes,
    figure: end.parts.figure,
    figureAuto: !failed && end.figureIsTheAnswer,
    figureOpen: !failed && end.figureIsTheAnswer,
    map: failed ? null : end.parts.map,
    followUps: failed ? [] : end.parts.followUps,
    steps: trace.steps,
    secs: seconds(end.startedAt, end.now),
    checked:
      !failed &&
      end.depth === "full" &&
      end.serverClean &&
      !trace.validationFailed &&
      !trace.askedBack,
    ...(end.failure ? { reason: end.failure } : {}),
  };
}
