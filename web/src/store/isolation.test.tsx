// What draws again when (B177.8.17): what only acts stays still while the state changes, and
// typing draws nothing but the field typed in.
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { SideChatPanel } from "../desktop/chat/SideChatPanel.tsx";
import { fakeApi } from "../test/fakeApi.ts";
import { socketFactory } from "../test/fakeSocket.ts";
import { NOW } from "../test/fixtures.ts";
import { memoryStorage } from "../test/render.tsx";
import { useActions, useStore } from "./context.ts";
import { useDraft } from "./drafts.ts";
import { StoreProvider } from "./StoreProvider.tsx";

const markdown = vi.hoisted(() => vi.fn());
vi.mock("../ui/Markdown.tsx", () => ({
  Markdown: ({ text }: { text: string }) => {
    markdown();
    return <p>{text}</p>;
  },
  StreamingMarkdown: ({ text }: { text: string }) => <p>{text}</p>,
}));

describe("drawing again", () => {
  it("is for what shows the change only", async () => {
    const drawn = { actions: 0, state: 0, mine: 0, other: 0 };
    let actions: ReturnType<typeof useActions> | null = null;
    const OnlyActs = () => {
      drawn.actions += 1;
      actions = useActions();
      return null;
    };
    const ShowsState = () => {
      drawn.state += 1;
      return <p>{useStore().state.toast?.text}</p>;
    };
    const Field = ({ name }: { name: "mine" | "other" }) => {
      drawn[name] += 1;
      return <p>{useDraft(name).text}</p>;
    };
    const inside = (
      <>
        <OnlyActs />
        <ShowsState />
        <Field name="mine" />
        <Field name="other" />
      </>
    );
    const storage = memoryStorage();
    const { connect } = socketFactory();
    await act(async () => {
      render(
        <StoreProvider api={fakeApi()} connect={connect} storage={() => storage}>
          {inside}
        </StoreProvider>,
      );
      await Promise.resolve();
    });
    const before = { ...drawn };

    act(() => {
      actions?.toast("Saved");
    });
    expect(screen.getByText("Saved")).toBeInTheDocument();
    expect(drawn).toEqual({ ...before, state: before.state + 1 });

    act(() => {
      actions?.drafts.setText("mine", "H");
    });
    expect(screen.getByText("H")).toBeInTheDocument();
    expect(drawn).toEqual({ ...before, state: before.state + 1, mine: before.mine + 1 });
  });

  it("leaves a side chat's messages alone while a question is typed", async () => {
    const api = fakeApi();
    const said = { created_at: NOW, brought_back: false };
    api.sideChat.mockResolvedValue({
      session_id: "s1",
      state: "idle",
      messages: [
        { id: "u1", role: "user", text: "What does this do?", ...said },
        { id: "a1", role: "assistant", text: "It lays out panes.", ...said },
      ],
      streaming_text: "",
      error: null,
      unread: false,
    });
    const storage = memoryStorage();
    const sockets = socketFactory();
    render(
      <StoreProvider api={api} connect={sockets.connect} storage={() => storage}>
        <SideChatPanel sessionId="s1" onClose={vi.fn()} />
      </StoreProvider>,
    );
    await screen.findByText("It lays out panes.");
    // The app's own start may still draw the panel again; let it end.
    await waitFor(() => {
      expect(sockets.sockets).not.toHaveLength(0);
    });
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    const before = markdown.mock.calls.length;
    await userEvent.type(screen.getByRole("textbox", { name: "Side question" }), "And why?");
    expect(screen.getByRole("textbox", { name: "Side question" })).toHaveValue("And why?");
    expect(markdown.mock.calls).toHaveLength(before);
  });
});
