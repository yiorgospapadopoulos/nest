// What each chat streams right now, kept outside the store's state (B177.0.2): a token
// changes only its own chat's stream, so only what shows that chat renders again, never
// the rest of the app.
import { useCallback, useSyncExternalStore } from "react";
import type { NestEvent } from "../api/types.ts";

/** A chat's streaming output: never stored, and gone once its message arrives. */
export interface ChatStream {
  // The main agent's reply as it streams in.
  live: string;
  // When the agent started the thinking it is doing now (D045); null while it is not.
  thinkingSince: string | null;
  // That thinking's text as it streams in, until its block arrives (B59).
  thought: string;
  // Each subagent's reply as it streams in, by the tool call that started it.
  agents: Readonly<Record<string, string>>;
}

export const NO_STREAM: ChatStream = { live: "", thinkingSince: null, thought: "", agents: {} };

/** Events that only stream; the store's state never sees them. */
export const STREAM_EVENTS: ReadonlySet<string> = new Set([
  "session.delta",
  "session.thinking",
  "session.thinking_delta",
  "session.subagent_delta",
]);

const str = (value: unknown): string | null => (typeof value === "string" ? value : null);

function withoutThinking(stream: ChatStream): ChatStream {
  return stream.thinkingSince === null && stream.thought === ""
    ? stream
    : { ...stream, thinkingSince: null, thought: "" };
}

function withoutReply(stream: ChatStream): ChatStream {
  const thinking = withoutThinking(stream);
  return thinking.live === "" ? thinking : { ...thinking, live: "" };
}

function withoutAgent(stream: ChatStream, parent: string): ChatStream {
  if (!(parent in stream.agents)) return stream;
  const agents = Object.fromEntries(Object.entries(stream.agents).filter(([k]) => k !== parent));
  return { ...stream, agents };
}

/** One live event folded into its chat's stream; the same object when nothing changed. */
export function applyStream(stream: ChatStream, event: NestEvent): ChatStream {
  const p = event.payload;
  const text = str(p.text) ?? "";
  const parent = str(p.parent_tool_use_id);
  switch (event.type) {
    case "session.delta":
      return text === "" ? stream : { ...stream, live: stream.live + text };
    case "session.thinking":
      return p.active === true
        ? { ...stream, thinkingSince: event.ts, thought: "" }
        : withoutThinking(stream);
    case "session.thinking_delta":
      // A subagent's thinking shows once its message arrives.
      return parent !== null || text === ""
        ? stream
        : { ...stream, thought: stream.thought + text };
    case "session.subagent_delta":
      if (parent === null || text === "") return stream;
      return {
        ...stream,
        agents: { ...stream.agents, [parent]: (stream.agents[parent] ?? "") + text },
      };
    case "session.message":
      // A subagent's message replaces only its own streamed text.
      return parent === null ? withoutReply(stream) : withoutAgent(stream, parent);
    case "session.result":
      return withoutReply(stream);
    case "session.state": {
      const stopped = withoutThinking(stream);
      return p.state === "running" || Object.keys(stopped.agents).length === 0
        ? stopped
        : { ...stopped, agents: {} };
    }
    default:
      return stream;
  }
}

/** Every chat's stream, with a subscription per chat. */
export class Streams {
  private readonly chats = new Map<string, ChatStream>();
  private readonly listeners = new Map<string, Set<() => void>>();

  /** A live event from the socket; replayed ones never stream. */
  apply(event: NestEvent): void {
    if (event.type === "session.deleted") {
      const deleted = str(event.payload.session_id);
      if (deleted !== null) this.clear(deleted);
      return;
    }
    const id = event.session_id;
    if (id === null) return;
    const now = this.of(id);
    const next = applyStream(now, event);
    if (next !== now) this.set(id, next);
  }

  /** Drops a chat's stream, as when a reload made it stale or the chat went. */
  clear(id: string): void {
    if (this.chats.has(id)) this.set(id, NO_STREAM);
  }

  of(id: string): ChatStream {
    return this.chats.get(id) ?? NO_STREAM;
  }

  subscribe(id: string, listener: () => void): () => void {
    const set = this.listeners.get(id) ?? new Set();
    set.add(listener);
    this.listeners.set(id, set);
    return () => {
      set.delete(listener);
      if (set.size === 0) this.listeners.delete(id);
    };
  }

  private set(id: string, stream: ChatStream): void {
    if (stream === NO_STREAM) this.chats.delete(id);
    else this.chats.set(id, stream);
    for (const listener of [...(this.listeners.get(id) ?? [])]) listener();
  }
}

/** The chat's stream, rendering again only when it changes. */
export function useChatStream(streams: Streams, id: string): ChatStream {
  const subscribe = useCallback(
    (listener: () => void) => streams.subscribe(id, listener),
    [streams, id],
  );
  return useSyncExternalStore(subscribe, () => streams.of(id));
}
