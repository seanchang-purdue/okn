"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { CityCoverage, ConnectionState, ThreadsState } from "../contracts";
import { Icon } from "../Icon";
import { MemoryBar } from "./MemoryBar";
import { attachPanelOverlay } from "./overlay";
import { SourceSheet } from "./SourceSheet";
import { StartScreen } from "./StartScreen";
import { ThreadMenu } from "./ThreadMenu";

export interface InsightsPanelProps {
  state: ThreadsState;
  connection: ConnectionState;
  tokens: { memory: number; full: number };
  coverage: CityCoverage[];
  totalIncidents: number | null;
  openSource: { messageId: string; sourceId: string } | null;
  onNewThread(): void;
  onSwitchThread(id: string): void;
  onDeleteThread(id: string): void;
  onClosePanel(): void;
  onClearMemory(): void;
  onAsk(question: string): void;
  onFlyToCity(cityId: string): void;
  onOpenSource(messageId: string, sourceId: string): void;
  onCloseSource(): void;
  onShowSourceOnMap(messageId: string, sourceId: string): void;
  children: ReactNode;
}

const connectionTitle = {
  connected: "Connected to OKN AI",
  connecting: "Connecting to OKN AI",
  offline: "OKN AI is offline",
};

export function InsightsPanel({
  state,
  connection,
  tokens,
  coverage,
  totalIncidents,
  openSource,
  onNewThread,
  onSwitchThread,
  onDeleteThread,
  onClosePanel,
  onClearMemory,
  onAsk,
  onFlyToCity,
  onOpenSource,
  onCloseSource,
  onShowSourceOnMap,
  children,
}: InsightsPanelProps) {
  const thread = state.threads.find((t) => t.id === state.activeId)!;
  const [memoryOpen, setMemoryOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const message =
    openSource && thread.messages.find((m) => m.id === openSource.messageId);
  const source =
    openSource &&
    message?.role === "asst" &&
    Object.hasOwn(message.sources, openSource.sourceId)
      ? message.sources[openSource.sourceId]
      : null;
  const last = thread.messages.at(-1);
  const lastId = last?.id;
  const lastState = last?.role === "asst" ? last.state : null;

  useLayoutEffect(() => {
    if (state.panelOpen && list.current) {
      list.current.scrollTop = lastId ? list.current.scrollHeight : 0;
    }
  }, [state.panelOpen, thread.id, lastId, last?.text, lastState]);

  useLayoutEffect(() => {
    if (state.panelOpen && menuOpen && trigger.current && menu.current) {
      return attachPanelOverlay(() => setMenuOpen(false), {
        trigger: trigger.current,
        menu: menu.current,
      });
    }
  }, [state.panelOpen, menuOpen]);

  useLayoutEffect(() => {
    if (state.panelOpen && !menuOpen && source) {
      return attachPanelOverlay(onCloseSource);
    }
  }, [state.panelOpen, menuOpen, source, onCloseSource]);

  function resetThreadView() {
    setMemoryOpen(false);
    if (openSource) onCloseSource();
  }
  function newThread() {
    setMenuOpen(false);
    resetThreadView();
    onNewThread();
  }

  return (
    <aside className="ins" id="ins" aria-label="Insights">
      <div className="ins-head">
        <div className="ins-title">
          <div className="ins-kicker">
            <h1>Insights</h1>
            <span className="conn" title={connectionTitle[connection]}>
              <i />
              OKN AI · {connection}
            </span>
          </div>
          <button
            className="thread-btn"
            data-action="threads"
            aria-haspopup="true"
            aria-expanded={menuOpen}
            ref={trigger}
            onClick={() => setMenuOpen(!menuOpen)}
          >
            <span id="thread-name">{thread.title}</span>
            <span className="n" id="thread-n">
              {state.threads.length > 1 ? state.threads.length : ""}
            </span>
            <span>
              <Icon name="down" size={15} />
            </span>
          </button>
          {menuOpen && (
            <ThreadMenu
              ref={menu}
              state={state}
              onNewThread={newThread}
              onSwitchThread={(id) => {
                setMenuOpen(false);
                resetThreadView();
                onSwitchThread(id);
              }}
              onDeleteThread={(id) => {
                setMenuOpen(false);
                if (id === state.activeId) resetThreadView();
                onDeleteThread(id);
              }}
            />
          )}
        </div>
        <span className="spacer" />
        <button
          className="iconbtn"
          data-action="thread-new"
          aria-label="New thread"
          onClick={newThread}
        >
          <Icon name="plus" size={17} />
        </button>
        <button
          className="iconbtn"
          data-action="panel"
          aria-label="Collapse the panel"
          onClick={onClosePanel}
        >
          <Icon name="panel" size={17} />
        </button>
      </div>
      <MemoryBar
        thread={thread}
        tokens={tokens}
        open={memoryOpen}
        onToggle={() => setMemoryOpen(!memoryOpen)}
        openSource={openSource}
        onOpenSource={onOpenSource}
        onCloseSource={onCloseSource}
        onClearMemory={onClearMemory}
      />
      <div className="thread" id="thread" aria-live="polite" ref={list}>
        {!last && (
          <StartScreen
            coverage={coverage}
            totalIncidents={totalIncidents}
            onAsk={onAsk}
            onFlyToCity={(id) => {
              onFlyToCity(id);
              if (window.innerWidth <= 860) onClosePanel();
            }}
            busy={state.threads.some((t) =>
              t.messages.some((m) => m.role === "asst" && m.state === "running")
            )}
          />
        )}
        {children}
      </div>
      {source && message?.role === "asst" ? (
        <SourceSheet
          message={message}
          source={source}
          onCloseSource={onCloseSource}
          onShowSourceOnMap={onShowSourceOnMap}
        />
      ) : (
        <div
          className="srcsheet"
          id="srcsheet"
          hidden
          role="dialog"
          aria-label="Source of this number"
        />
      )}
    </aside>
  );
}
