// Side chats on the desktop (B177.8, B177.8.5): the dot clears once the side chat is open,
// a side chat the daemon no longer has goes with its dot, Enter waits for an input method,
// what was typed stays while it is closed, and Discard asks first.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useEffect } from "react";
import { describe, expect, it, vi } from "vitest";
import type { SideChatView } from "../../api/types.ts";
import { useStore } from "../../store/context.ts";
import { StoreProvider } from "../../store/StoreProvider.tsx";
import { fakeApi, type FakeApi } from "../../test/fakeApi.ts";
import { socketFactory } from "../../test/fakeSocket.ts";
import { NOW } from "../../test/fixtures.ts";
import { memoryStorage } from "../../test/render.tsx";
import { SideChatPanel } from "./SideChatPanel.tsx";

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

let store: ReturnType<typeof useStore> | null = null;

function Probe({ onStore }: { onStore: (seen: ReturnType<typeof useStore>) => void }) {
  const seen = useStore();
  useEffect(() => {
    onStore(seen);
  }, [seen, onStore]);
  return null;
}

const keep = (seen: ReturnType<typeof useStore>) => {
  store = seen;
};

function show(api: FakeApi, chat = "s1") {
  const sockets = socketFactory();
  const storage = memoryStorage();
  return render(
    <StoreProvider api={api} connect={sockets.connect} storage={() => storage}>
      <Probe onStore={keep} />
      <SideChatPanel sessionId={chat} onClose={vi.fn()} />
    </StoreProvider>,
  );
}

describe("desktop side chat", () => {
  it("keeps what was typed while the question before it was sent", async () => {
    const api = fakeApi();
    api.sideChat.mockResolvedValue(VIEW);
    let answer: (view: SideChatView) => void = () => undefined;
    api.sendSideChat.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    show(api);
    await screen.findByText("It lays out panes.");
    const field = screen.getByLabelText<HTMLTextAreaElement>("Side question");
    fireEvent.change(field, { target: { value: "First" } });
    fireEvent.keyDown(field, { key: "Enter" });
    fireEvent.change(field, { target: { value: "Second" } });
    answer({ ...VIEW, error: "Answered" });

    await waitFor(() => {
      expect(store?.state.sideChats.s1?.error).toBe("Answered");
    });
    await waitFor(() => {
      expect(screen.getByRole<HTMLButtonElement>("button", { name: "Send" }).disabled).toBe(false);
    });
    expect(field.value).toBe("Second");
    fireEvent.change(field, { target: { value: "" } });
  });

  it("reads an unseen answer once it is open, so the dot goes", async () => {
    const api = fakeApi();
    api.sideChat.mockResolvedValue({ ...VIEW, unread: true });
    show(api);
    await waitFor(() => {
      expect(api.readSideChat).toHaveBeenCalledWith("s1");
    });
  });

  it("drops a side chat the daemon no longer has", async () => {
    const api = fakeApi();
    api.sideChat.mockResolvedValueOnce({ ...VIEW, unread: true });
    show(api);
    await screen.findByText("It lays out panes.");

    api.sideChat.mockResolvedValueOnce(null);
    await store?.actions.loadSideChat("s1");
    await waitFor(() => {
      expect(screen.queryByText("It lays out panes.")).toBeNull();
    });
    expect(store?.state.sideChats.s1).toBeUndefined();
  });

  it("keeps a failed read from dropping what it has", async () => {
    const api = fakeApi();
    api.sideChat.mockResolvedValueOnce(VIEW);
    show(api);
    await screen.findByText("It lays out panes.");
    await waitFor(() => {
      expect(store?.state.sideChats.s1).toBeDefined();
    });

    api.sideChat.mockRejectedValueOnce(new Error("offline"));
    await store?.actions.loadSideChat("s1");
    expect(store?.state.sideChats.s1).toBeDefined();
  });

  it("waits for an input method before Enter sends, and keeps the text while closed", async () => {
    const api = fakeApi();
    const shown = show(api, "s2");
    const field = screen.getByLabelText("Side question");
    fireEvent.change(field, { target: { value: "日本" } });
    fireEvent.keyDown(field, { key: "Enter", isComposing: true });
    expect(api.sendSideChat).not.toHaveBeenCalled();

    shown.unmount();
    show(api, "s2");
    const again = screen.getByLabelText("Side question");
    expect((again as HTMLTextAreaElement).value).toBe("日本");
    fireEvent.keyDown(again, { key: "Enter" });
    await waitFor(() => {
      expect(api.sendSideChat).toHaveBeenCalledWith("s2", "日本");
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
