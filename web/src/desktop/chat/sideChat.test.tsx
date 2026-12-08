// Side chats on web desktop (B177.8): reducer events, streaming, bring-back, discard.
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SIDE_CHAT_CLOSED, SIDE_CHAT_DELTA, SIDE_CHAT_UPDATED } from "../../api/events.ts";
import type { JsonObject, SideChatView } from "../../api/types.ts";
import { applyEvent, reduce } from "../../store/reducer.ts";
import { initialState } from "../../store/state.ts";
import { StoreProvider } from "../../store/StoreProvider.tsx";
import { fakeApi } from "../../test/fakeApi.ts";
import { socketFactory } from "../../test/fakeSocket.ts";
import { event, NOW, session } from "../../test/fixtures.ts";
import { memoryStorage } from "../../test/render.tsx";
import { SideChatPanel } from "./SideChatPanel.tsx";

const VIEW: SideChatView = {
  session_id: "s1",
  state: "idle",
  messages: [
    {
      id: "u1",
      role: "user",
      text: "What does this file do?",
      created_at: NOW,
      brought_back: false,
    },
    {
      id: "a1",
      role: "assistant",
      text: "It parses the workspace layout.",
      created_at: NOW,
      brought_back: false,
    },
  ],
  streaming_text: "",
  error: null,
};

describe("side chat reducer", () => {
  it("applies updated, delta, closed, and clears on session removal", () => {
    let state = reduce(initialState, { type: "session", session: session({ id: "s1" }) });
    state = applyEvent(
      state,
      event({
        id: null,
        type: SIDE_CHAT_UPDATED,
        session_id: "s1",
        payload: { side_chat: { ...VIEW, state: "running" } as unknown as JsonObject },
      }),
    );
    expect(state.sideChats.s1?.messages).toHaveLength(2);
    expect(state.sideChats.s1?.state).toBe("running");

    state = applyEvent(
      state,
      event({ id: null, type: SIDE_CHAT_DELTA, session_id: "s1", payload: { text: "Hello " } }),
    );
    state = applyEvent(
      state,
      event({ id: null, type: SIDE_CHAT_DELTA, session_id: "s1", payload: { text: "world" } }),
    );
    expect(state.sideChats.s1?.streaming_text).toBe("Hello world");

    state = applyEvent(
      state,
      event({ id: null, type: SIDE_CHAT_CLOSED, session_id: "s1", payload: { session_id: "s1" } }),
    );
    expect(state.sideChats.s1).toBeUndefined();

    state = applyEvent(
      state,
      event({
        id: null,
        type: SIDE_CHAT_UPDATED,
        session_id: "s1",
        payload: { side_chat: VIEW as unknown as JsonObject },
      }),
    );
    state = reduce(state, { type: "sessionRemoved", id: "s1" });
    expect(state.sideChats.s1).toBeUndefined();
  });
});

describe("desktop SideChatPanel", () => {
  it("loads, sends, brings an answer back, and discards cleanly", async () => {
    const api = fakeApi();
    api.sideChat.mockResolvedValueOnce(VIEW);
    const sockets = socketFactory();
    const storage = memoryStorage();
    const onClose = vi.fn();

    render(
      <StoreProvider api={api} connect={sockets.connect} storage={() => storage}>
        <SideChatPanel sessionId="s1" onClose={onClose} />
      </StoreProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText("It parses the workspace layout.")).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: "Bring to chat" }));
    await waitFor(() => {
      expect(api.bringSideChatBack).toHaveBeenCalledWith("s1", { message_id: "a1" });
    });

    const input = screen.getByLabelText("Side chat message");
    fireEvent.change(input, { target: { value: "Any edge cases?" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => {
      expect(api.sendSideChat).toHaveBeenCalledWith("s1", "Any edge cases?");
    });

    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    await waitFor(() => {
      expect(api.closeSideChat).toHaveBeenCalledWith("s1");
      expect(onClose).toHaveBeenCalled();
    });
  });
});
