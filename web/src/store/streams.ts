// What each chat streams right now, kept outside the store's state (B177.0.2): a token
// changes only its own chat's stream, so only what shows that chat renders again, never
// the rest of the app. Tokens draw at most once a frame (B177.8.2), and the chats on screen
// are the ones whose streaming the daemon sends.
//
// Side chat text, the screenshots of a chat's app and a dev server's output come as fast, so
// they live here too (B177.8.15), each with its own subscription.
import { useCallback, useSyncExternalStore } from "react";
import {
  COMPUTER_FRAME,
  SIDE_CHAT_CLOSED,
  SIDE_CHAT_DELTA,
  SIDE_CHAT_UPDATED,
} from "../api/events.ts";
import type { NestEvent, SideChatView } from "../api/types.ts";
import { KeyedStore, nextFrame, type Frame } from "./keyedStore.ts";
import { lastLines } from "./runs.ts";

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

/** A side chat's answer as it streams in; its other facts are in the store's state. */
interface SideStream {
  text: string;
  running: boolean;
}

/** A chat's newest screenshot from `computer.frame` (B150); its PNG is fetched by `seq`. */
export interface ComputerFrame {
  target: string;
  label: string;
  seq: number;
}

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
  COMPUTER_FRAME,
  SIDE_CHAT_DELTA,
  "run.output",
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

/** Every chat's stream, with a subscription per chat. */
export class Streams {
  private readonly chats: KeyedStore<ChatStream>;
  private readonly sideChats: KeyedStore<SideStream>;
  private readonly frames: KeyedStore<ComputerFrame>;
  // The output of the runs on screen, by folder, raw.
  private readonly outputs: KeyedStore<string>;
  // Told the chats on screen when they change; set when the daemon sends only theirs.
  private watcher: ((ids: readonly string[]) => void) | null = null;
  private told: ReadonlySet<string> = new Set();
  private telling = false;

  constructor(frame: Frame = nextFrame) {
    this.chats = new KeyedStore(frame);
    this.sideChats = new KeyedStore(frame);
    this.frames = new KeyedStore(frame);
    this.outputs = new KeyedStore(frame);
  }

  /**
   * A live event from the socket; replayed ones never stream. True when the store's state
   * needs a streaming event too: a side chat it does not know to be answering.
   */
  apply(event: NestEvent): boolean {
    const p = event.payload;
    const id = event.session_id;
    switch (event.type) {
      case "session.deleted": {
        const deleted = str(p.session_id);
        if (deleted !== null) this.clear(deleted);
        return false;
      }
      case "run.output": {
        const folder = str(p.folder) ?? "";
        const known = this.outputs.get(folder);
        const chunk = str(p.text) ?? "";
        // Kept only for a folder whose output is open.
        if (known !== undefined && chunk !== "") {
          this.outputs.setNextFrame(folder, lastLines(known + chunk));
        }
        return false;
      }
      case COMPUTER_FRAME: {
        const { target, label, seq } = p;
        if (id === null || typeof target !== "string" || typeof seq !== "number") return false;
        this.frames.setNextFrame(id, { target, label: str(label) ?? "", seq });
        return false;
      }
      case SIDE_CHAT_DELTA: {
        const chunk = str(p.text) ?? "";
        if (id === null || chunk === "") return false;
        const before = this.sideChats.get(id);
        this.sideChats.setNextFrame(id, { text: (before?.text ?? "") + chunk, running: true });
        return before?.running !== true;
      }
      case SIDE_CHAT_UPDATED: {
        const view = p.side_chat as unknown as SideChatView | undefined;
        if (typeof view?.session_id === "string") this.setSideChat(view);
        return false;
      }
      case SIDE_CHAT_CLOSED:
        if (id !== null) this.closeSideChat(id);
        return false;
    }
    if (id === null) return false;
    const now = this.of(id);
    const next = applyStream(now, event);
    if (next === now) return false;
    if (TOKENS.has(event.type)) this.chats.setNextFrame(id, next);
    else this.set(id, next);
    return false;
  }

  /** The side chat as the daemon has it: its text replaces what streamed here. */
  setSideChat(view: SideChatView): void {
    this.sideChats.set(view.session_id, {
      text: view.streaming_text,
      running: view.state === "running",
    });
  }

  closeSideChat(id: string): void {
    this.sideChats.delete(id);
  }

  /** The side chat's answer so far. */
  sideChatText(id: string): string {
    return this.sideChats.get(id)?.text ?? "";
  }

  subscribeSideChat(id: string, listener: () => void): () => void {
    return this.sideChats.subscribe(id, listener);
  }

  computerFrame(id: string): ComputerFrame | null {
    return this.frames.get(id) ?? null;
  }

  subscribeComputerFrame(id: string, listener: () => void): () => void {
    return this.frames.subscribe(id, listener);
  }

  /** A folder's output as loaded; `run.output` adds to it until it closes. */
  openRunOutput(folder: string, text: string): void {
    this.outputs.set(folder, lastLines(text));
  }

  closeRunOutput(folder: string): void {
    this.outputs.delete(folder);
  }

  runOutput(folder: string): string {
    return this.outputs.get(folder) ?? "";
  }

  subscribeRunOutput(folder: string, listener: () => void): () => void {
    return this.outputs.subscribe(folder, listener);
  }

  private leftScreen(id: string): void {
    const stream = this.chats.get(id);
    if (stream !== undefined) this.set(id, withoutText(stream));
  }

  /** Drops a chat's main stream, as when a reload made it stale. */
  clearReply(id: string): void {
    this.chats.delete(id);
  }

  /** Drops everything a chat streams, as when the chat went. */
  clear(id: string): void {
    this.clearReply(id);
    this.sideChats.delete(id);
    this.frames.delete(id);
  }

  of(id: string): ChatStream {
    return this.chats.get(id) ?? NO_STREAM;
  }

  subscribe(id: string, listener: () => void): () => void {
    const stop = this.chats.subscribe(id, listener);
    this.watchersChanged();
    return () => {
      stop();
      this.watchersChanged();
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
    this.told = new Set(this.chats.watched());
    watcher([...this.told]);
  }

  private watchersChanged(): void {
    if (this.watcher === null || this.telling) return;
    this.telling = true;
    // Once the screen settled, so a view that moves tells nothing in between.
    queueMicrotask(() => {
      this.telling = false;
      const now = new Set(this.chats.watched());
      const same = now.size === this.told.size && [...now].every((id) => this.told.has(id));
      if (same || this.watcher === null) return;
      for (const id of this.told) if (!now.has(id)) this.leftScreen(id);
      this.told = now;
      this.watcher([...now]);
    });
  }

  private set(id: string, stream: ChatStream): void {
    if (stream === NO_STREAM) this.chats.delete(id);
    else this.chats.set(id, stream);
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

/** The answer a chat's side chat streams now, rendering again only when it grows. */
export function useSideChatText(streams: Streams, id: string): string {
  const subscribe = useCallback(
    (listener: () => void) => streams.subscribeSideChat(id, listener),
    [streams, id],
  );
  return useSyncExternalStore(subscribe, () => streams.sideChatText(id));
}

/** The latest screenshot of what a chat uses; null before the first. */
export function useComputerFrame(streams: Streams, id: string): ComputerFrame | null {
  const subscribe = useCallback(
    (listener: () => void) => streams.subscribeComputerFrame(id, listener),
    [streams, id],
  );
  return useSyncExternalStore(subscribe, () => streams.computerFrame(id));
}

/** A folder's run output while it is open. */
export function useRunOutput(streams: Streams, folder: string): string {
  const subscribe = useCallback(
    (listener: () => void) => streams.subscribeRunOutput(folder, listener),
    [streams, folder],
  );
  return useSyncExternalStore(subscribe, () => streams.runOutput(folder));
}
