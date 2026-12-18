// The engine's suggested next message in the empty box (B179): shown faded, Tab or a tap
// takes it, it is never sent by itself, and the switch turns it off.
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useEffect, type ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { useActions } from "../../store/context.ts";
import { StoreProvider } from "../../store/StoreProvider.tsx";
import { fakeApi, type FakeApi } from "../../test/fakeApi.ts";
import { socketFactory } from "../../test/fakeSocket.ts";
import { agentDefaults, detail, repo, session } from "../../test/fixtures.ts";
import { memoryStorage, renderApp } from "../../test/render.tsx";
import { Composer } from "./Composer.tsx";

function OpenChat({ children }: { children: ReactNode }) {
  const actions = useActions();
  useEffect(() => {
    void actions.openChat("s1");
  }, [actions]);
  return children;
}

async function renderPane(api: FakeApi) {
  const sockets = socketFactory();
  const storage = memoryStorage();
  render(
    <StoreProvider
      api={api}
      connect={sockets.connect}
      storage={() => storage}
      location={{ protocol: "http:", host: "127.0.0.1:8765" }}
    >
      <OpenChat>
        <Composer target={{ kind: "chat", session: session() }} />
      </OpenChat>
    </StoreProvider>,
  );
  act(() => {
    sockets.last().open();
  });
  await waitFor(() => {
    expect(api.sessionEvents).toHaveBeenCalled();
  });
  await act(async () => {
    await Promise.resolve();
  });
  const offer = (text: string | null) => {
    act(() => {
      sockets.last().emit({ session_id: "s1", type: "session.suggestion", payload: { text } });
    });
  };
  return { offer, field: screen.getByRole("textbox", { name: "Message" }) };
}

function chatApi(suggestion: string | null = null): FakeApi {
  const api = fakeApi();
  api.session.mockResolvedValue({ ...detail(session()), suggestion });
  return api;
}

describe("suggested replies on the desktop (B179)", () => {
  it("shows the suggestion faded, Tab takes it, typing hides it and clearing brings it back", async () => {
    const api = chatApi("Run the tests");
    const { offer, field } = await renderPane(api);

    await waitFor(() => {
      expect(field).toHaveAttribute("placeholder", "Run the tests");
    });
    expect(field).toHaveValue("");

    fireEvent.change(field, { target: { value: "No" } });
    expect(field).toHaveAttribute("placeholder", "Message");
    fireEvent.change(field, { target: { value: "" } });
    expect(field).toHaveAttribute("placeholder", "Run the tests");

    // Return on the empty box never sends the suggestion.
    fireEvent.keyDown(field, { key: "Enter" });
    expect(api.sendMessage).not.toHaveBeenCalled();

    fireEvent.keyDown(field, { key: "Tab" });
    expect(field).toHaveValue("Run the tests");
    expect(api.sendMessage).not.toHaveBeenCalled();

    fireEvent.change(field, { target: { value: "" } });
    offer(null);
    expect(field).toHaveAttribute("placeholder", "Message");
  });

  it("shows nothing when the switch is off", async () => {
    const api = chatApi();
    api.agentDefaults.mockResolvedValue({ ...agentDefaults(), suggest_replies: false });
    const { offer, field } = await renderPane(api);
    await waitFor(() => {
      expect(api.agentDefaults).toHaveBeenCalled();
    });

    offer("Run the tests");
    expect(field).toHaveAttribute("placeholder", "Message");
  });
});

describe("suggested replies on the phone (B179)", () => {
  it("a tap on the empty box takes the suggestion without sending it", async () => {
    const api = fakeApi();
    const chat = session({ state: "idle" });
    api.repos.mockResolvedValue([repo("todo-ui")]);
    api.sessions.mockImplementation((archived) => Promise.resolve(archived ? [] : [chat]));
    api.session.mockResolvedValue({ ...detail(chat), suggestion: "Run the tests" });
    const { user } = await renderApp({ api });
    await user.click(screen.getByRole("tab", { name: "Chats" }));
    await user.click(screen.getByRole("button", { name: new RegExp(`^${chat.title},`) }));
    await screen.findByRole("region", { name: chat.title });
    const field = screen.getByLabelText("Message");

    await waitFor(() => {
      expect(field).toHaveAttribute("placeholder", "Run the tests");
    });
    await user.click(field);
    expect(field).toHaveValue("Run the tests");
    expect(api.sendMessage).not.toHaveBeenCalled();
  });
});
