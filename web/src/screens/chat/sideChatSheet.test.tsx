// The phone's side chat (B177.8.5): Return follows the main composer's rule, and Discard
// asks first.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SideChatView } from "../../api/types.ts";
import { StoreProvider } from "../../store/StoreProvider.tsx";
import { fakeApi, type FakeApi } from "../../test/fakeApi.ts";
import { socketFactory } from "../../test/fakeSocket.ts";
import { NOW } from "../../test/fixtures.ts";
import { memoryStorage } from "../../test/render.tsx";
import { SideChatSheet } from "./SideChatSheet.tsx";

const VIEW: SideChatView = {
  session_id: "s1",
  state: "idle",
  messages: [
    { id: "u1", role: "user", text: "What does this do?", created_at: NOW, brought_back: false },
    {
      id: "a1",
      role: "assistant",
      text: "It lays out panes.",
      created_at: NOW,
      brought_back: false,
    },
  ],
  streaming_text: "",
  error: null,
  unread: false,
};

function show(api: FakeApi, chat = "s1") {
  const sockets = socketFactory();
  const storage = memoryStorage();
  render(
    <StoreProvider api={api} connect={sockets.connect} storage={() => storage}>
      <SideChatSheet sessionId={chat} onClose={vi.fn()} />
    </StoreProvider>,
  );
}

function touchOnly(touch: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: !touch, media: query }));
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("phone side chat", () => {
  it("adds a line on Return on a touch screen, and sends with Enter elsewhere", async () => {
    const api = fakeApi();
    touchOnly(true);
    show(api, "p1");
    const field = screen.getByLabelText("Side question");
    fireEvent.change(field, { target: { value: "First line" } });
    fireEvent.keyDown(field, { key: "Enter" });
    expect(api.sendSideChat).not.toHaveBeenCalled();

    touchOnly(false);
    fireEvent.keyDown(field, { key: "Enter" });
    await waitFor(() => {
      expect(api.sendSideChat).toHaveBeenCalledWith("p1", "First line");
    });
  });

  it("asks before Discard wipes the side chat", async () => {
    const api = fakeApi();
    api.sideChat.mockResolvedValueOnce(VIEW);
    show(api);
    await screen.findByText("It lays out panes.");

    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    expect(api.closeSideChat).not.toHaveBeenCalled();
    const dialog = await screen.findByRole("alertdialog", { name: "Discard this side chat?" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Discard" }));
    await waitFor(() => {
      expect(api.closeSideChat).toHaveBeenCalledWith("s1");
    });
  });
});
