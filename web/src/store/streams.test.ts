import { describe, expect, it, vi } from "vitest";
import { SIDE_CHAT_DELTA, SIDE_CHAT_UPDATED } from "../api/events.ts";
import type { JsonObject, SideChatView } from "../api/types.ts";
import { event } from "../test/fixtures.ts";
import { fakeApi } from "../test/fakeApi.ts";
import { memoryStorage } from "../test/render.tsx";
import { createActions } from "./actions.ts";
import { reduce } from "./reducer.ts";
import { initialState } from "./state.ts";
import { Streams } from "./streams.ts";

const delta = (type: string, text: string, parent: string | null = null, session = "s1") =>
  event({ id: null, type, session_id: session, payload: { text, parent_tool_use_id: parent } });

const thinking = (active: boolean) =>
  event({ id: null, type: "session.thinking", ts: "2026-01-01T12:00:05Z", payload: { active } });

describe("a chat's stream", () => {
  it("streams the reply until its message or the result arrives", () => {
    const streams = new Streams();
    streams.apply(delta("session.delta", "He"));
    streams.apply(delta("session.delta", "llo"));
    expect(streams.of("s1").live).toBe("Hello");

    streams.apply(event({ type: "session.message", payload: { blocks: [] } }));
    expect(streams.of("s1").live).toBe("");
    streams.apply(delta("session.delta", "Again"));
    streams.apply(event({ type: "session.result" }));
    expect(streams.of("s1").live).toBe("");
  });

  it("marks thinking and streams its text until the block, the turn or the state ends it", () => {
    const streams = new Streams();
    streams.apply(thinking(true));
    streams.apply(delta("session.thinking_delta", "Let me check "));
    streams.apply(delta("session.thinking_delta", "the test"));
    // A subagent's thinking is not the main agent's.
    streams.apply(delta("session.thinking_delta", "sub", "a1"));
    expect(streams.of("s1")).toMatchObject({
      thinkingSince: "2026-01-01T12:00:05Z",
      thought: "Let me check the test",
    });

    streams.apply(event({ type: "session.state", payload: { state: "idle" } }));
    expect(streams.of("s1")).toMatchObject({ thinkingSince: null, thought: "" });
    streams.apply(thinking(true));
    streams.apply(thinking(false));
    expect(streams.of("s1").thinkingSince).toBeNull();
  });

  it("streams each subagent under its call, apart from the main reply", () => {
    const streams = new Streams();
    streams.apply(delta("session.subagent_delta", "Found 3 ", "a1"));
    streams.apply(delta("session.subagent_delta", "call sites", "a1"));
    streams.apply(delta("session.subagent_delta", "Other", "a2"));
    streams.apply(delta("session.delta", "Main"));
    expect(streams.of("s1").agents).toEqual({ a1: "Found 3 call sites", a2: "Other" });

    // A subagent's message replaces only its own text.
    streams.apply(event({ type: "session.message", payload: { parent_tool_use_id: "a1" } }));
    expect(streams.of("s1")).toMatchObject({ live: "Main", agents: { a2: "Other" } });
    // Running keeps them; leaving running drops them all.
    streams.apply(event({ type: "session.state", payload: { state: "running" } }));
    expect(streams.of("s1").agents).toEqual({ a2: "Other" });
    streams.apply(event({ type: "session.state", payload: { state: "idle" } }));
    expect(streams.of("s1").agents).toEqual({});
  });

  it("goes with its chat, and only its own subscribers hear of it", () => {
    const frames: (() => void)[] = [];
    const streams = new Streams((draw) => frames.push(draw));
    const mine = vi.fn();
    const other = vi.fn();
    streams.subscribe("s1", mine);
    streams.subscribe("s2", other);
    streams.apply(delta("session.delta", "Hi"));
    for (const draw of frames.splice(0)) draw();
    expect(mine).toHaveBeenCalledTimes(1);
    expect(other).not.toHaveBeenCalled();

    const before = streams.of("s1");
    streams.apply(event({ type: "session.result", session_id: "s2" }));
    expect(streams.of("s1")).toBe(before);

    streams.apply(
      event({ type: "session.deleted", session_id: null, payload: { session_id: "s1" } }),
    );
    expect(streams.of("s1").live).toBe("");
  });
});

describe("a streamed token", () => {
  it("never changes the store's state, so nothing else renders again", () => {
    const dispatch = vi.fn();
    const actions = createActions(fakeApi(), dispatch, () => memoryStorage());
    actions.receive(delta("session.delta", "Hi"));
    actions.receive(thinking(true));
    expect(dispatch).not.toHaveBeenCalled();
    expect(actions.streams.of("s1")).toMatchObject({ live: "Hi" });

    actions.receive(event({ type: "session.message", payload: { blocks: [] } }));
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "event" }));
    expect(actions.streams.of("s1").live).toBe("");
  });
});

describe("drawing streamed tokens (B177.8.2)", () => {
  it("draws a chat once a frame however many tokens came, and at once when it ends", () => {
    const frames: (() => void)[] = [];
    const streams = new Streams((draw) => frames.push(draw));
    const heard = vi.fn();
    streams.subscribe("s1", heard);
    for (const text of ["a", "b", "c"]) streams.apply(delta("session.delta", text));
    expect(heard).not.toHaveBeenCalled();
    expect(frames).toHaveLength(1);
    expect(streams.of("s1").live).toBe("abc");
    for (const draw of frames.splice(0)) draw();
    expect(heard).toHaveBeenCalledTimes(1);

    // The message drawing late would show its text twice, beside the reply.
    streams.apply(delta("session.delta", "d"));
    streams.apply(event({ type: "session.message", payload: { blocks: [] } }));
    expect(heard).toHaveBeenCalledTimes(2);
    expect(streams.of("s1").live).toBe("");
    for (const draw of frames.splice(0)) draw();
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it("takes a chat's text so far whole when it comes on screen", () => {
    const streams = new Streams((draw) => {
      draw();
    });
    const whole = (type: string, text: string, parent: string | null = null) =>
      event({ id: null, type, payload: { text, parent_tool_use_id: parent, replace: true } });
    streams.apply(delta("session.delta", "stale bit"));
    streams.apply(delta("session.subagent_delta", "old", "t1"));
    streams.apply(whole("session.delta", "Hello so far"));
    streams.apply(whole("session.thinking_delta", "Weighing it"));
    streams.apply(whole("session.subagent_delta", "Reading files", "t1"));
    streams.apply(delta("session.delta", "!"));
    streams.apply(delta("session.subagent_delta", ".", "t1"));
    expect(streams.of("s1")).toMatchObject({
      live: "Hello so far!",
      thought: "Weighing it",
      agents: { t1: "Reading files." },
    });
  });

  it("tells which chats are on screen once it settles, and forgets the ones that left", async () => {
    const streams = new Streams((draw) => {
      draw();
    });
    const told = vi.fn();
    const leaveFirst = streams.subscribe("s1", vi.fn());
    streams.watchOnScreen(told);
    expect(told).toHaveBeenLastCalledWith(["s1"]);

    streams.apply(delta("session.delta", "Hi", null, "s1"));
    streams.apply(thinking(true));
    // A view that moves leaves and comes back in one go: nothing to tell.
    leaveFirst();
    const leaveAgain = streams.subscribe("s1", vi.fn());
    await Promise.resolve();
    expect(told).toHaveBeenCalledTimes(1);
    expect(streams.of("s1").live).toBe("Hi");

    streams.subscribe("s2", vi.fn());
    leaveAgain();
    await Promise.resolve();
    expect(told).toHaveBeenLastCalledWith(["s2"]);
    // Its text stops coming, so it goes; that it thinks still holds, with its timer.
    expect(streams.of("s1")).toMatchObject({ live: "", thinkingSince: "2026-01-01T12:00:05Z" });
  });
});

const SIDE_VIEW: SideChatView = {
  session_id: "s1",
  state: "running",
  messages: [],
  streaming_text: "",
  error: null,
  unread: false,
};

const side = (text: string) =>
  event({ id: null, type: SIDE_CHAT_DELTA, session_id: "s1", payload: { text } });

const sideUpdated = (change: Partial<SideChatView>) =>
  event({
    id: null,
    type: SIDE_CHAT_UPDATED,
    session_id: "s1",
    payload: { side_chat: { ...SIDE_VIEW, ...change } as unknown as JsonObject },
  });

describe("a side chat's answer (B177.8.15)", () => {
  it("draws once a frame, outside the state, and ends with the daemon's own text", () => {
    const frames: (() => void)[] = [];
    const streams = new Streams((draw) => frames.push(draw));
    const heard = vi.fn();
    const chat = vi.fn();
    streams.subscribeSideChat("s1", heard);
    streams.subscribe("s1", chat);
    streams.setSideChat({ ...SIDE_VIEW, streaming_text: "So far" });
    heard.mockClear();
    for (const text of [", ", "a", "b"]) expect(streams.apply(side(text))).toBe(false);
    expect(heard).not.toHaveBeenCalled();
    expect(frames).toHaveLength(1);
    for (const draw of frames.splice(0)) draw();
    expect(heard).toHaveBeenCalledTimes(1);
    expect(chat).not.toHaveBeenCalled();
    expect(streams.sideChatText("s1")).toBe("So far, ab");

    // Done while a token still waits for its frame: the text goes at once, and stays gone.
    streams.apply(side("c"));
    streams.apply(sideUpdated({ state: "idle" }));
    expect(streams.sideChatText("s1")).toBe("");
    expect(heard).toHaveBeenCalledTimes(2);
    for (const draw of frames.splice(0)) draw();
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it("tells the state only that an answer began, and takes the whole text on a reconnect", async () => {
    const api = fakeApi();
    const dispatch = vi.fn();
    const actions = createActions(api, dispatch, () => memoryStorage());
    actions.receive(side("Hel"));
    actions.receive(side("lo"));
    expect(dispatch).toHaveBeenCalledTimes(1);
    const begun = reduce(initialState, { type: "event", event: side("Hel") });
    expect(begun.sideChats.s1?.state).toBe("running");

    // Read again after a gap that lost some of it.
    api.sideChat.mockResolvedValue({ ...SIDE_VIEW, streaming_text: "Hello there" });
    await actions.loadSideChat("s1");
    actions.receive(side("!"));
    expect(actions.streams.sideChatText("s1")).toBe("Hello there!");

    api.sideChat.mockResolvedValue(null);
    await actions.loadSideChat("s1");
    expect(actions.streams.sideChatText("s1")).toBe("");
  });
});

describe("a run's output (B177.8.15)", () => {
  const output = (payload: JsonObject) =>
    event({ id: null, type: "run.output", session_id: null, payload });

  it("grows only for an open folder, once a frame, and never through the state", () => {
    const frames: (() => void)[] = [];
    const streams = new Streams((draw) => frames.push(draw));
    const heard = vi.fn();
    streams.subscribeRunOutput("/w/s1", heard);
    streams.openRunOutput("/w/s1", "$ npm run dev\n");
    heard.mockClear();
    streams.apply(output({ folder: "/w/s1", text: "ready in " }));
    streams.apply(output({ folder: "/w/s1", text: "412 ms\n" }));
    streams.apply(output({ folder: "/w/other", text: "elsewhere" }));
    streams.apply(output({ text: "no folder" }));
    streams.apply(output({ folder: "/w/s1" }));
    expect(heard).not.toHaveBeenCalled();
    for (const draw of frames.splice(0)) draw();
    expect(heard).toHaveBeenCalledTimes(1);
    expect(streams.runOutput("/w/s1")).toBe("$ npm run dev\nready in 412 ms\n");
    expect(streams.runOutput("/w/other")).toBe("");

    streams.closeRunOutput("/w/s1");
    streams.apply(output({ folder: "/w/s1", text: "later" }));
    expect(streams.runOutput("/w/s1")).toBe("");

    const dispatch = vi.fn();
    createActions(fakeApi(), dispatch, () => memoryStorage()).receive(
      output({ folder: "/w/s1", text: "more" }),
    );
    expect(dispatch).not.toHaveBeenCalled();
  });
});
