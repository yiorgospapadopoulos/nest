// Phone PWA side-chat sheet (B177.8): renders messages and brings an answer back.
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { SideChatView } from "../../api/types.ts";
import { StoreProvider } from "../../store/StoreProvider.tsx";
import { fakeApi } from "../../test/fakeApi.ts";
import { socketFactory } from "../../test/fakeSocket.ts";
import { NOW } from "../../test/fixtures.ts";
import { memoryStorage } from "../../test/render.tsx";
import { SideChatSheet } from "./SideChatSheet.tsx";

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

describe("phone SideChatSheet", () => {
  it("renders messages and brings an answer back to the main chat", async () => {
    const api = fakeApi();
    api.sideChat.mockResolvedValueOnce(VIEW);
    const sockets = socketFactory();
    const storage = memoryStorage();

    render(
      <StoreProvider api={api} connect={sockets.connect} storage={() => storage}>
        <SideChatSheet sessionId="s1" onClose={vi.fn()} />
      </StoreProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText("It parses the workspace layout.")).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: "Bring to chat" }));
    await waitFor(() => {
      expect(api.bringSideChatBack).toHaveBeenCalledWith("s1", { message_id: "a1" });
    });
  });
});
