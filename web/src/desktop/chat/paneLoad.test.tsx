// A Mac pane loads only its own chat (B177.8.17): with many panes open, every list one of
// them reads is read again by each.
import { act, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../../api/client.ts";
import { fakeApi, type FakeApi } from "../../test/fakeApi.ts";
import { socketFactory } from "../../test/fakeSocket.ts";
import { claudeChat, detail, event, session } from "../../test/fixtures.ts";
import { memoryStorage } from "../../test/render.tsx";
import { paneBridge } from "../bridge.ts";
import { PaneRoot } from "../PaneApp.tsx";
import type { TranscriptTarget } from "./transcriptTarget.ts";

/** What the page asked the daemon for, and how often. */
function asked(api: FakeApi): Record<string, number> {
  const counts = Object.entries(api)
    .filter(([, call]) => vi.isMockFunction(call) && call.mock.calls.length > 0)
    .map(([name, call]) => [name, vi.mocked(call).mock.calls.length] as const);
  return Object.fromEntries(counts);
}

function openPane(target: TranscriptTarget, api = fakeApi()) {
  const chat = session({ id: "s1", state: "idle" });
  api.session.mockResolvedValue(detail(chat));
  api.lastEventId.mockResolvedValue({ id: 9 });
  api.sessionEvents.mockResolvedValue([
    event({ id: 7, type: "session.user_message", payload: { text: "Hello" } }),
  ]);
  const bridge = paneBridge((message) =>
    Promise.resolve(
      message.kind === "daemon" ? { base: "http://127.0.0.1:41210", token: "t" } : undefined,
    ),
  );
  const sockets = socketFactory();
  render(
    <PaneRoot
      bridge={bridge}
      target={target}
      open={() => ({ api, connect: sockets.connect })}
      storage={() => memoryStorage()}
    />,
  );
  return { api, sockets };
}

describe("a Mac pane's first load", () => {
  it("reads its chat once and no list, and nothing again once the events connect", async () => {
    const { api, sockets } = openPane({ chat: "s1" });
    await screen.findByText("Hello");
    act(() => {
      sockets.last().open();
    });
    await waitFor(() => {
      expect(api.run).toHaveBeenCalled();
    });
    expect(asked(api)).toEqual({
      lastEventId: 1,
      session: 1,
      sessionEvents: 1,
      approvals: 1,
      pixies: 1,
      teams: 1,
      pixieGroups: 1,
      run: 1,
    });
    expect(sockets.last().url).toContain("after=9");
  });

  it("reads only the side chat and its chat for a side chat's pane", async () => {
    const { api, sockets } = openPane({ side: "s1" });
    await screen.findByRole("textbox", { name: "Side question" });
    act(() => {
      sockets.last().open();
    });
    await waitFor(() => {
      expect(api.sideChat).toHaveBeenCalled();
    });
    expect(asked(api)).toEqual({ lastEventId: 1, session: 1, sideChat: 1 });
  });

  it("reads one outside chat, not their list", async () => {
    const api = fakeApi();
    api.claudeChat.mockResolvedValue(claudeChat({ id: "c1" }));
    api.claudeChatEvents.mockResolvedValue([
      event({ id: 1, type: "session.user_message", payload: { text: "From outside" } }),
    ]);
    openPane({ claude: "c1" }, api);
    await screen.findByText("From outside");
    expect(api.claudeChat).toHaveBeenCalledWith("c1");
    expect(api.claudeChats).not.toHaveBeenCalled();
    expect(api.session).not.toHaveBeenCalled();
  });

  it("reads its chat again after events were lost", async () => {
    const { api, sockets } = openPane({ chat: "s1" });
    await screen.findByText("Hello");
    act(() => {
      sockets.last().open();
    });
    api.run.mockClear();
    act(() => {
      sockets.reconnect();
    });
    await waitFor(() => {
      expect(api.run).toHaveBeenCalledWith("s1");
    });
    expect(api.artifactsUnseen).not.toHaveBeenCalled();
    expect(api.updates).not.toHaveBeenCalled();
  });

  it("still shows the chat's failed history with a way to try again", async () => {
    const api = fakeApi();
    const { api: opened } = openPane({ chat: "s1" }, api);
    opened.sessionEvents.mockReset();
    opened.sessionEvents.mockRejectedValue(new ApiError(502, "Request failed (502)"));
    expect(await screen.findByRole("button", { name: "Retry" })).toBeInTheDocument();
  });
});
