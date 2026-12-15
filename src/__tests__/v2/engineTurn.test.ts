// How one answer in progress becomes the steps and the fields of a chat message.
import { describe, expect, it } from "vitest";
import type { StatusPayload, StatusStage } from "../../types/chat";
import type { AnswerParts } from "../../v2/answer";
import {
  closeTrace,
  emptyTrace,
  finishedPatch,
  runningPatch,
  traceStatus,
} from "../../v2/engine/turn";

const label = (stage: StatusStage) => `label:${stage}`;
const status = (stage: StatusStage): StatusPayload => ({ stage, message: "" });

const PARTS: AnswerParts = {
  text: "Chicago recorded [[n]] incidents.",
  sources: {
    n: {
      id: "n",
      value: "4,512",
      measure: "Incidents",
      dataset: null,
      cities: null,
      period: null,
      filter: null,
      groupedBy: null,
      rows: null,
    },
  },
  notes: [{ tone: "warn", title: "2025 is a partial year", text: "…" }],
  figure: { kind: "table", title: "t", columns: ["a"], rows: [[1]] },
  map: {
    label: "Chicago · 2021",
    action: { action: "flyTo", params: { center: [-87.6, 41.8] } },
  },
  followUps: ["Which month had the most?"],
};

describe("the steps of an answer", () => {
  it("makes one step for each run of the same stage", () => {
    let trace = emptyTrace(0);
    trace = traceStatus(trace, status("plan_started"), label, 1_000);
    trace = traceStatus(trace, status("plan_started"), label, 2_000);
    trace = traceStatus(trace, status("tool_started"), label, 4_500);

    expect(trace.steps).toEqual([
      { id: "s1", label: "label:plan_started", state: "done", secs: 3.5 },
      { id: "s2", label: "label:tool_started", state: "running", secs: 0 },
    ]);
  });

  it("does not turn the agent's heartbeat into a step once work has a name", () => {
    let trace = emptyTrace(0);
    trace = traceStatus(trace, status("agent_thinking"), label, 100);
    expect(trace.steps.map((step) => step.label)).toEqual([
      "label:agent_thinking",
    ]);
    trace = traceStatus(trace, status("tool_started"), label, 200);
    trace = traceStatus(trace, status("agent_thinking"), label, 20_200);
    trace = traceStatus(trace, status("tool_started"), label, 20_300);

    expect(trace.steps.map((step) => step.label)).toEqual([
      "label:agent_thinking",
      "label:tool_started",
    ]);
    expect(trace.steps[1].state).toBe("running");
  });

  it("ignores no status and the complete status", () => {
    const trace = traceStatus(emptyTrace(0), status("tool_started"), label, 10);
    expect(traceStatus(trace, null, label, 20)).toBe(trace);
    expect(traceStatus(trace, status("complete"), label, 20)).toBe(trace);
  });

  it("marks a rejected check as a failed step and remembers it", () => {
    let trace = emptyTrace(0);
    trace = traceStatus(trace, status("synthesis_started"), label, 10);
    trace = traceStatus(trace, status("validation_failed"), label, 1_010);
    trace = traceStatus(trace, status("synthesis_started"), label, 2_010);

    expect(trace.steps.map((step) => step.state)).toEqual([
      "done",
      "failed",
      "running",
    ]);
    expect(trace.validationFailed).toBe(true);
  });

  it("reads the agent's partial-results status as a degraded answer, with its reason", () => {
    const partial: StatusPayload = {
      stage: "processing_results",
      message: "Finishing with partial results (validation_failed)",
    };
    const onAgent = traceStatus(emptyTrace(0), partial, label, 10, true);
    expect(onAgent.degradedReason).toBe("validation_failed");
    expect(onAgent.steps).toEqual([
      { id: "s1", label: "Finishing with partial results", state: "failed", secs: 0 },
    ]);
    // A later status does not clear it.
    const later = traceStatus(onAgent, status("synthesis_started"), label, 20, true);
    expect(later.degradedReason).toBe("validation_failed");
    // No reason in the message still counts as degraded.
    const bare = traceStatus(
      emptyTrace(0),
      { stage: "processing_results", message: "Finishing" },
      label,
      10,
      true
    );
    expect(bare.degradedReason).toBe("degraded");
    // The legacy engine uses the same stage for ordinary work.
    const onLegacy = traceStatus(emptyTrace(0), partial, label, 10, false);
    expect(onLegacy.degradedReason).toBeNull();
    expect(onLegacy.steps[0]).toMatchObject({
      label: "label:processing_results",
      state: "running",
    });
  });

  it("closes the running step as done, or as failed when the turn failed", () => {
    const trace = traceStatus(emptyTrace(0), status("tool_started"), label, 0);
    expect(closeTrace(trace, 2_000, false).steps[0]).toMatchObject({
      state: "done",
      secs: 2,
    });
    expect(closeTrace(trace, 2_000, true).steps[0].state).toBe("failed");
    // A step that already ended keeps its state.
    const twice = closeTrace(closeTrace(trace, 2_000, true), 9_000, false);
    expect(twice.steps[0]).toMatchObject({ state: "failed", secs: 2 });
  });
});

describe("the fields of a message", () => {
  const trace = traceStatus(emptyTrace(0), status("tool_started"), label, 0);

  it("shows prose, sources, caveats and steps while the answer is written", () => {
    const patch = runningPatch(PARTS, trace, 0, 3_000);
    expect(patch).toEqual({
      text: PARTS.text,
      sources: PARTS.sources,
      notes: PARTS.notes,
      steps: trace.steps,
      secs: 3,
    });
    // The figure, the map and the follow-ups wait for the end of the answer.
    expect(patch).not.toHaveProperty("figure");
    expect(patch).not.toHaveProperty("followUps");
  });

  const end = {
    parts: PARTS,
    trace,
    depth: "full" as const,
    startedAt: 0,
    now: 5_000,
    failure: null,
    figureIsTheAnswer: true,
    serverClean: true,
  };

  it("finishes a Full answer as checked, with its figure open when it is the answer", () => {
    expect(finishedPatch(end)).toMatchObject({
      checked: true,
      figure: PARTS.figure,
      figureOpen: true,
      figureAuto: true,
      map: PARTS.map,
      followUps: PARTS.followUps,
      secs: 5,
    });
    expect(finishedPatch(end).steps?.[0].state).toBe("done");
    expect(finishedPatch(end)).not.toHaveProperty("reason");
  });

  it("keeps the figure closed when the question did not ask for it", () => {
    expect(finishedPatch({ ...end, figureIsTheAnswer: false })).toMatchObject({
      figure: PARTS.figure,
      figureOpen: false,
      figureAuto: false,
    });
  });

  it("never calls a Quick answer checked", () => {
    expect(finishedPatch({ ...end, depth: "quick" }).checked).toBe(false);
  });

  it("calls an answer checked only when the server's completion says it is clean", () => {
    expect(finishedPatch({ ...end, serverClean: false })).toMatchObject({
      checked: false,
      figure: PARTS.figure,
    });
    expect(finishedPatch({ ...end, serverClean: true }).checked).toBe(true);
  });

  it("never calls a question back to the reader a checked answer", () => {
    const asked = traceStatus(trace, status("needs_clarification"), label, 10, true);
    expect(asked.askedBack).toBe(true);
    expect(finishedPatch({ ...end, trace: asked })).toMatchObject({ checked: false });
    expect(finishedPatch({ ...end, trace: asked }).steps?.at(-1)?.state).toBe("done");
  });

  it("never calls an answer checked after the check rejected it once", () => {
    const rejected = traceStatus(trace, status("validation_failed"), label, 10);
    expect(finishedPatch({ ...end, trace: rejected }).checked).toBe(false);
  });

  it("finishes a failed answer with its reason and without map, figure state or follow-ups", () => {
    const patch = finishedPatch({ ...end, failure: "query_failed" });
    expect(patch).toMatchObject({
      reason: "query_failed",
      checked: false,
      map: null,
      followUps: [],
      figureOpen: false,
      figureAuto: false,
      text: PARTS.text,
    });
    expect(patch.steps?.[0].state).toBe("failed");
  });
});
