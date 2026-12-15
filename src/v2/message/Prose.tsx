"use client";

import { Fragment } from "react";
import type { AssistantMessage } from "../contracts";
import type { MessageListProps } from "./MessageList";

type ProseProps = Pick<MessageListProps, "openSource" | "onOpenSource"> & {
  message: AssistantMessage;
  text: string;
};

/** Inline text is shared by answer paragraphs and table cells. */
export function Prose({ message, text, openSource, onOpenSource }: ProseProps) {
  const pieces = text.split("**");
  return pieces.map((piece, index) => {
    const content = piece.split(/(\[\[[^\[\]\r\n]+\]\])/).map((token, i) => {
      if (i % 2 === 0) return token;
      const id = token.slice(2, -2);
      if (!Object.hasOwn(message.sources, id)) return token;
      return (
        <button
          key={i}
          className="num"
          data-action="src"
          data-m={message.id}
          data-ev={id}
          data-unv={message.checked ? 0 : 1}
          aria-pressed={
            openSource?.messageId === message.id && openSource.sourceId === id
          }
          title="Where this number comes from"
          onClick={() => onOpenSource(message.id, id)}
        >
          {message.sources[id].value}
        </button>
      );
    });
    if (index % 2 === 0) return <Fragment key={index}>{content}</Fragment>;
    // A streamed answer can still be waiting for the closing delimiter.
    return index === pieces.length - 1 ? (
      <Fragment key={index}>**{content}</Fragment>
    ) : (
      <b key={index}>{content}</b>
    );
  });
}
