// What each chat streams right now, kept outside the store's state (B177.0.2): a token
// changes only its own chat's stream, so only what shows that chat renders again, never
// the rest of the app. Tokens draw at most once a frame (B177.8.2), and the chats on screen
// are the ones whose streaming the daemon sends.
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

/** The token events, drawn once a frame however many arrive. */
const TOKENS: ReadonlySet<string> = new Set([
  "session.delta",
  "session.thinking_delta",
  "session.subagent_delta",
]);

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

/** What streamed while the daemon sent nothing is gone; whether it thinks still holds. */
function withoutText(stream: ChatStream): ChatStream {
  const empty = stream.live === "" && stream.thought === "";
  return empty && Object.keys(stream.agents).length === 0
    ? stream
    : { ...stream, live: "", thought: "", agents: {} };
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
      // A chat that came on screen gets its reply so far whole (B177.8.2).
      if (p.replace === true) return text === stream.live ? stream : { ...stream, live: text };
      return text === "" ? stream : { ...stream, live: stream.live + text };
    case "session.thinking":
      return p.active === true
        ? { ...stream, thinkingSince: event.ts, thought: "" }
        : withoutThinking(stream);
    case "session.thinking_delta": {
      // A subagent's thinking shows once its message arrives.
      if (parent !== null) return stream;
      const thought = p.replace === true ? text : stream.thought + text;
      return thought === stream.thought ? stream : { ...stream, thought };
    }
    case "session.subagent_delta": {
      if (parent === null) return stream;
      const before = stream.agents[parent] ?? "";
      const agent = p.replace === true ? text : before + text;
      return agent === before
        ? stream
        : { ...stream, agents: { ...stream.agents, [parent]: agent } };
    }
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

/** Runs a callback before the next frame is drawn. */
export type Frame = (draw: () => void) => void;

const nextFrame: Frame = (draw) => {
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(draw);
  else setTimeout(draw, 16);
};

/** Every chat's stream, with a subscription per chat. */
export class Streams {
  private readonly chats = new Map<string, ChatStream>();
  private readonly listeners = new Map<string, Set<() => void>>();
  // Chats with tokens not drawn yet, drawn on the next frame.
  private readonly due = new Set<string>();
  private framed = false;
  private readonly frame: Frame;
  // Told the chats on screen when they change; set when the daemon sends only theirs.
  private watcher: ((ids: readonly string[]) => void) | null = null;
  private told: ReadonlySet<string> = new Set();
  private telling = false;

  constructor(frame: Frame = nextFrame) {
    this.frame = frame;
  }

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
    if (next === now) return;
    if (TOKENS.has(event.type)) this.store(id, next);
    else this.set(id, next);
  }

  private leftScreen(id: string): void {
    const stream = this.chats.get(id);
    if (stream !== undefined) this.set(id, withoutText(stream));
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
    this.watchersChanged();
    return () => {
      set.delete(listener);
      if (set.size === 0) {
        this.listeners.delete(id);
        this.watchersChanged();
      }
    };
  }

  /**
   * From now on the daemon sends only the streaming of the chats on screen (B177.8.2):
   * `watcher` hears which they are now and after each change. A chat that leaves the
   * screen drops its streamed text, as its tokens stop, and keeps whether it thinks; it
   * gets its text so far when it is back.
   */
  watchOnScreen(watcher: (ids: readonly string[]) => void): void {
    this.watcher = watcher;
    this.told = new Set(this.listeners.keys());
    watcher([...this.told]);
  }

  private watchersChanged(): void {
    if (this.watcher === null || this.telling) return;
    this.telling = true;
    // Once the screen settled, so a view that moves tells nothing in between.
    queueMicrotask(() => {
      this.telling = false;
      const now = new Set(this.listeners.keys());
      const same = now.size === this.told.size && [...now].every((id) => this.told.has(id));
      if (same || this.watcher === null) return;
      for (const id of this.told) if (!now.has(id)) this.leftScreen(id);
      this.told = now;
      this.watcher([...now]);
    });
  }

  /** Keeps a token's stream, drawn on the next frame. */
  private store(id: string, stream: ChatStream): void {
    this.chats.set(id, stream);
    this.due.add(id);
    if (this.framed) return;
    this.framed = true;
    this.frame(() => {
      this.framed = false;
      const due = [...this.due];
      this.due.clear();
      for (const chat of due) this.notify(chat);
    });
  }

  private set(id: string, stream: ChatStream): void {
    if (stream === NO_STREAM) this.chats.delete(id);
    else this.chats.set(id, stream);
    this.due.delete(id);
    this.notify(id);
  }

  private notify(id: string): void {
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
