// @vitest-environment node
// Regression (B117 audit, P1): new chat drafts were saved with the window's arrangement and
// came back after a restart as panes that could not be closed. The Mac never keeps them.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { memoryStorage } from "../../test/render.tsx";
import { ProjectState } from "../layout/project.ts";
import { deskSaver, EMPTY_DESK, loadDesk, saveDesk } from "./desk.ts";
import { draftPane } from "./panes.ts";

describe("the saved arrangement", () => {
  it("leaves new chat drafts out and keeps the chats", () => {
    const size = { width: 1200, height: 800 };
    const project = new ProjectState();
    project.openChat("s1", size, "2x2");
    const draft = draftPane();
    project.openChat(draft, size, "2x2");
    const storage = memoryStorage();
    saveDesk(storage, {
      ...EMPTY_DESK,
      tabs: { open: ["todo-ui"], current: "todo-ui", last: "todo-ui" },
      projects: { "todo-ui": project },
    });
    const restored = loadDesk(storage).projects["todo-ui"];
    expect(restored?.layout.leaves).toEqual(["s1"]);
    expect(restored?.layout.focused).toBe("s1");
    expect(restored?.selectedChat).toBe("s1");
    // The open window keeps its draft.
    expect(project.layout.leaves).toEqual(["s1", draft]);
  });
});

describe("saving the arrangement (B177.8.15)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("writes once the changes pause, or at once when flushed, and only what is new", () => {
    const storage = memoryStorage();
    const write = vi.spyOn(storage, "setItem");
    const saver = deskSaver(storage);
    for (const sidebarWidth of [240, 250, 260]) saver.save({ ...EMPTY_DESK, sidebarWidth });
    expect(write).not.toHaveBeenCalled();
    vi.runAllTimers();
    expect(write).toHaveBeenCalledTimes(1);
    expect(loadDesk(storage).sidebarWidth).toBe(260);

    saver.save({ ...EMPTY_DESK, sidebarWidth: 300 });
    saver.flush();
    expect(loadDesk(storage).sidebarWidth).toBe(300);
    vi.runAllTimers();
    saver.flush();
    expect(write).toHaveBeenCalledTimes(2);
  });
});
