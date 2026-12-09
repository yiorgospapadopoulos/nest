import { screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { EventPage } from "../../api/client.ts";
import type { NestEvent } from "../../api/types.ts";
import { createActions, PAGE } from "../../store/actions.ts";
import { fakeApi } from "../../test/fakeApi.ts";
import { detail, event, repo, session } from "../../test/fixtures.ts";
import { memoryStorage, renderApp } from "../../test/render.tsx";

const COUNT = 450;
const said = (id: number): NestEvent =>
  event({
    id,
    session_id: "s1",
    type: "session.message",
    payload: { blocks: [{ type: "text", text: `Reply ${String(id)}` }] },
  });
const every = Array.from({ length: COUNT }, (_, n) => said(n + 1));

/** The daemon's paging: after < id < before, `limit` nearest `before`, or the newest. */
function page(_id: string, asked?: EventPage): Promise<NestEvent[]> {
  const { after = 0, before = Infinity, limit, newest = false } = asked ?? {};
  const inside = every.filter((e) => Number(e.id) > after && Number(e.id) < before);
  const nearBefore = newest || asked?.before !== undefined;
  if (limit === undefined) return Promise.resolve(inside);
  return Promise.resolve(nearBefore ? inside.slice(-limit) : inside.slice(0, limit));
}

describe("a long chat's history (B177.8.2)", () => {
  it("opens on its newest page and loads the earlier ones from its top", async () => {
    const api = fakeApi();
    api.repos.mockResolvedValue([repo("todo-ui")]);
    const chat = session();
    api.sessions.mockImplementation((archived) => Promise.resolve(archived ? [] : [chat]));
    api.session.mockResolvedValue(detail(chat));
    api.sessionEvents.mockImplementation(page);
    const { user } = await renderApp({ api });
    await user.click(screen.getByRole("tab", { name: "Chats" }));
    await user.click(screen.getByRole("button", { name: new RegExp(`^${chat.title},`) }));

    expect(api.sessionEvents).toHaveBeenNthCalledWith(1, chat.id, { limit: PAGE, newest: true });
    // At the top of the page (always, in a test), each earlier page follows.
    await waitFor(() => {
      expect(api.sessionEvents).toHaveBeenCalledTimes(3);
    });
    expect(api.sessionEvents).toHaveBeenNthCalledWith(2, chat.id, { before: 251, limit: PAGE });
    expect(api.sessionEvents).toHaveBeenNthCalledWith(3, chat.id, { before: 51, limit: PAGE });
    // The last page reached the first event: nothing more is asked for.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(api.sessionEvents).toHaveBeenCalledTimes(3);
  });

  it("loads every event back to a search hit older than the page", async () => {
    const api = fakeApi();
    api.session.mockResolvedValue(detail(session()));
    api.sessionEvents.mockImplementation(page);
    const dispatch = vi.fn();
    const actions = createActions(api, dispatch, () => memoryStorage());
    await actions.openChat("s1");

    await actions.loadThrough("s1", 251, 7);

    expect(api.sessionEvents).toHaveBeenLastCalledWith("s1", { before: 251, after: 6 });
    const loaded = dispatch.mock.calls.map(
      ([action]) => action as { type: string; older?: unknown },
    );
    expect(loaded.find((a) => a.type === "olderLoaded")).toMatchObject({ older: 7 });
  });
});
