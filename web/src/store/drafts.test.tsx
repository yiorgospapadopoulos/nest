import { screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../api/client.ts";
import { fakeApi } from "../test/fakeApi.ts";
import { detail, repo, session } from "../test/fixtures.ts";
import { memoryStorage, renderApp } from "../test/render.tsx";
import { Drafts, SAVE_AFTER_MS } from "./drafts.ts";
import { DRAFTS_KEY, loadDrafts, saveDrafts } from "./devicePrefs.ts";

const attachment = {
  id: "a1",
  filename: "shot.png",
  media_type: "image/png",
  size: 3,
  created_at: "x",
};

function chatApi() {
  const api = fakeApi();
  const chat = session();
  api.repos.mockResolvedValue([repo("todo-ui")]);
  api.sessions.mockImplementation((archived) => Promise.resolve(archived ? [] : [chat]));
  api.session.mockResolvedValue(detail(chat));
  api.uploadAttachment.mockResolvedValue(attachment);
  return api;
}

async function openChat(storage: Storage) {
  const rendered = await renderApp({ api: chatApi(), storage });
  await rendered.user.click(screen.getByRole("tab", { name: "Chats" }));
  await rendered.user.click(screen.getByRole("button", { name: /^Validate contact form,/ }));
  await screen.findByRole("region", { name: "Validate contact form" });
  return rendered;
}

describe("a draft book", () => {
  const file = (id: string) => ({ ...attachment, id });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("saves once the user pauses, not on every key, and at once when the field is left", () => {
    vi.useFakeTimers();
    const storage = memoryStorage();
    const save = vi.spyOn(storage, "setItem");
    const drafts = new Drafts(() => storage);
    for (const text of ["H", "Ha", "Hal", "Half"]) drafts.setText("session:s1", text);
    expect(save).not.toHaveBeenCalled();
    vi.advanceTimersByTime(SAVE_AFTER_MS);
    expect(save).toHaveBeenCalledTimes(1);
    expect(loadDrafts(() => storage)["session:s1"]?.text).toBe("Half");

    drafts.setText("session:s1", "Half a thought");
    drafts.flush();
    expect(save).toHaveBeenCalledTimes(2);
    expect(loadDrafts(() => storage)["session:s1"]?.text).toBe("Half a thought");
    // Nothing waits any more, so neither the timer nor another flush saves again.
    vi.advanceTimersByTime(SAVE_AFTER_MS);
    drafts.flush();
    expect(save).toHaveBeenCalledTimes(2);
  });

  it("takes only what was sent out of a draft", () => {
    const drafts = new Drafts(null);
    drafts.setText("k", "Sent part and more");
    drafts.addFile("k", file("a"));
    drafts.addFile("k", file("b"));

    drafts.sent("k", "Sent part", ["a"]);
    expect(drafts.get("k")).toEqual({ text: "and more", files: [file("b")] });
    // A sent part edited while it went out: all the text stays.
    drafts.sent("k", "Other", []);
    expect(drafts.get("k").text).toBe("and more");
    // A new chat takes what is left of its first message's draft.
    drafts.sent("k", "and", [], "session:new");
    expect(drafts.keys()).toEqual(["session:new"]);
    expect(drafts.get("session:new")).toEqual({ text: "more", files: [file("b")] });
    drafts.sent("session:new", "more", ["b"]);
    expect(drafts.keys()).toEqual([]);
  });
});

describe("saved drafts", () => {
  it("keep a chat's message and attachments when the app is opened again", async () => {
    const storage = memoryStorage();
    const first = await openChat(storage);
    await first.user.type(screen.getByLabelText("Message"), "Half a thought");
    await first.user.upload(screen.getByLabelText("Attach files"), new File(["x"], "shot.png"));
    await screen.findByRole("button", { name: "Remove shot.png" });
    first.unmount();
    // Opened again from the Home Screen, at its start page.
    window.history.replaceState(null, "", "/");

    await openChat(storage);

    expect(screen.getByLabelText("Message")).toHaveValue("Half a thought");
    expect(screen.getByRole("button", { name: "Remove shot.png" })).toBeInTheDocument();
  });

  it("are forgotten for chats and projects removed while the app was closed", async () => {
    const storage = memoryStorage();
    const draft = { text: "x", files: [] };
    saveDrafts(() => storage, {
      "session:s1": draft,
      "session:archived": draft,
      "session:deleted": draft,
      "new:todo-ui": draft,
      "new:removed": draft,
    });

    const api = chatApi();
    api.session.mockImplementation((id) =>
      id === "deleted"
        ? Promise.reject(new ApiError(404, "unknown session"))
        : Promise.resolve(detail(session({ id }))),
    );
    await renderApp({ api, storage });

    await waitFor(() => {
      expect(Object.keys(loadDrafts(() => storage))).toEqual([
        "session:s1",
        "session:archived",
        "new:todo-ui",
      ]);
    });
  });

  it("are forgotten once the message is sent", async () => {
    const storage = memoryStorage();
    const { user } = await openChat(storage);

    await user.type(screen.getByLabelText("Message"), "Ship it{Enter}");

    await waitFor(() => {
      expect(loadDrafts(() => storage)).toEqual({});
    });
  });

  it("read only well-formed drafts", () => {
    const storage = memoryStorage();
    storage.setItem(
      DRAFTS_KEY,
      JSON.stringify({
        "session:s1": { text: "kept", files: [attachment, { id: 4 }, null] },
        "session:s2": { text: 5 },
        "new:todo-ui": { text: "", files: [] },
        "session:s3": "nope",
      }),
    );

    expect(loadDrafts(() => storage)).toEqual({
      "session:s1": { text: "kept", files: [attachment] },
    });
    storage.setItem(DRAFTS_KEY, "[1]");
    expect(loadDrafts(() => storage)).toEqual({});
    storage.setItem(DRAFTS_KEY, "{broken");
    expect(loadDrafts(() => storage)).toEqual({});
  });

  it("work without storage, for as long as the app is open", async () => {
    const blocked = () => {
      throw new Error("blocked");
    };
    const storage = { getItem: blocked, setItem: blocked } as unknown as Storage;

    expect(loadDrafts(() => storage)).toEqual({});
    expect(() => {
      saveDrafts(() => storage, { "session:s1": { text: "x", files: [] } });
    }).not.toThrow();
    const { user } = await openChat(storage);
    await user.type(screen.getByLabelText("Message"), "Still here");
    expect(screen.getByLabelText("Message")).toHaveValue("Still here");
  });
});
