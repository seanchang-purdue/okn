"use client";

import type {
  AssistantMessage,
  Depth,
  NoteMessage,
  PartialReason,
  Thread,
  UserMessage,
} from "../contracts";
import { Icon } from "../Icon";
import { FigureView } from "./FigureView";
import { Prose } from "./Prose";
import { StepsLine } from "./StepsLine";

export interface MessageListProps {
  thread: Thread;
  openSource: { messageId: string; sourceId: string } | null;
  mapShownFor: string | null;
  onAsk(question: string, followUp: boolean): void;
  onRetry(messageId: string, depth?: Depth): void;
  onToggleSteps(messageId: string): void;
  onToggleFigure(messageId: string): void;
  onShowOnMap(messageId: string): void;
  onOpenSource(messageId: string, sourceId: string): void;
}

export function MessageList({ thread, ...props }: MessageListProps) {
  return thread.messages.map((message, index) => {
    if (message.role === "user")
      return <UserBubble key={message.id} message={message} />;
    if (message.role === "note")
      return <NoteLine key={message.id} message={message} />;
    return (
      <AssistantMessageView
        key={message.id}
        message={message}
        isLast={index === thread.messages.length - 1}
        {...props}
      />
    );
  });
}

export function UserBubble({ message }: { message: UserMessage }) {
  return (
    <div className="msg user">
      <div className="bubble">{message.text}</div>
    </div>
  );
}

export function NoteLine({ message }: { message: NoteMessage }) {
  return (
    <div className="msg note">
      <Icon name="msgs" size={13} />
      <span>{message.text}</span>
    </div>
  );
}

const partialCopy: Record<PartialReason, [string, string]> = {
  check_failed: [
    "I could not verify this answer.",
    "The check rejected my numbers 3 times. These are the rows the queries returned. None of them is checked.",
  ],
  query_failed: [
    "One of my queries failed.",
    "The server logged the error. These rows come from the queries that finished first.",
  ],
  timeout: ["I ran out of time.", "Try again with fewer cities or years."],
  connection_lost: ["I lost the connection.", "Retry when you’re back online."],
  server_error: [
    "The server could not finish this answer.",
    "Try again in a moment.",
  ],
};

function PartialAnswer({ message }: { message: AssistantMessage }) {
  const reason = message.reason ?? "server_error";
  const [headline, detail] = partialCopy[reason];
  const hasRows =
    message.figureOpen &&
    message.figure?.kind === "table" &&
    message.figure.rows.length > 0;
  let explanation = detail;
  if (!hasRows && reason === "query_failed") {
    explanation =
      "The server logged the error. No query finished before it, so there are no rows.";
  } else if (!hasRows && reason === "check_failed") {
    explanation = "The check rejected my numbers 3 times.";
  }
  return (
    <p className="say">
      <b>{headline}</b> {explanation}
    </p>
  );
}

type AssistantMessageProps = Omit<MessageListProps, "thread"> & {
  message: AssistantMessage;
  isLast: boolean;
};

export function AssistantMessageView({
  message,
  isLast,
  openSource,
  mapShownFor,
  onAsk,
  onRetry,
  onToggleSteps,
  onToggleFigure,
  onShowOnMap,
  onOpenSource,
}: AssistantMessageProps) {
  const { id, state, figure, figureOpen, figureAuto, followUps } = message;
  const prose = { message, openSource, onOpenSource };
  const toggleFigure = state === "done" && figure && !figureAuto;
  const showMap = state === "done" && message.map && mapShownFor !== id;
  // Older answers keep their actions in the steps until the reader opens a figure.
  const keep = isLast || (figureOpen && !figureAuto);
  const actions = (toggleFigure || showMap) && (
    <div className="meta">
      {toggleFigure && (
        <button
          className="link act"
          data-action="fig"
          data-m={id}
          aria-expanded={figureOpen}
          onClick={() => onToggleFigure(id)}
        >
          {figureOpen ? "Hide" : "Show"} the{" "}
          {figure.kind === "table" ? "table" : "chart"}
        </button>
      )}
      {showMap && (
        <button
          className="link act"
          data-action="show-map"
          data-m={id}
          onClick={() => onShowOnMap(id)}
        >
          Show on map
        </button>
      )}
    </div>
  );

  return (
    <div className={isLast ? "msg asst last" : "msg asst"} id={`m-${id}`}>
      <div className="body">
        <StepsLine message={message} onToggleSteps={onToggleSteps}>
          {!keep && actions}
        </StepsLine>
        {message.notes.map((note, index) => (
          <div className={`callout ${note.tone}`} key={index}>
            <Icon name={note.tone === "warn" ? "alert" : "info"} size={15} />
            <div>
              <b>{note.title}</b>
              <span>{note.text}</span>
            </div>
          </div>
        ))}
        {state === "partial" ? (
          <PartialAnswer message={message} />
        ) : state === "stopped" ? (
          <p className="say muted">You stopped this answer.</p>
        ) : (
          message.text
            .split(/\r?\n(?:[ \t]*\r?\n)+/)
            .filter(Boolean)
            .map((paragraph, index) => (
              <p className="say" key={index}>
                <Prose {...prose} text={paragraph} />
              </p>
            ))
        )}
        {figure && figureOpen && state !== "running" && (
          <FigureView {...prose} figure={figure} />
        )}
        {keep && actions}
        {(state === "partial" || state === "stopped") && (
          <div className="meta">
            <button
              className="btn sm dark"
              data-action="retry"
              data-m={id}
              onClick={() => onRetry(id)}
            >
              <Icon name="reset" size={12} />
              Retry
            </button>
            {message.depth === "full" && (
              <button
                className="btn sm"
                data-action="retry"
                data-depth="quick"
                data-m={id}
                onClick={() => onRetry(id, "quick")}
              >
                Retry with Quick
              </button>
            )}
          </div>
        )}
        {isLast && state === "done" && followUps.length > 0 && (
          <div className="follow">
            {followUps.map((question, index) => (
              <button
                className="sugg"
                data-action="ask"
                data-follow="1"
                data-q={question}
                key={index}
                onClick={() => onAsk(question, true)}
              >
                {question}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
