// A project page's Open Artifacts view (B79), as the Mac's Shell.openArtifacts.
import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeAll, describe, expect, it } from "vitest";
import { fakeApi } from "../../../test/fakeApi.ts";
import { socketFactory } from "../../../test/fakeSocket.ts";
import { repo } from "../../../test/fixtures.ts";
import { memoryStorage } from "../../../test/render.tsx";
import { browserBridge } from "../../bridge.ts";
import { DesktopApp } from "../../DesktopApp.tsx";
import { EMPTY_DESK, saveDesk } from "../../shell/desk.ts";
import { SettingsView } from "../../screens.ts";

beforeAll(SettingsView.preload);

beforeAll(() => {
  // jsdom has none; the workspace measures itself with one.
  globalThis.ResizeObserver = class {
    observe() {
      return undefined;
    }
    unobserve() {
      return undefined;
    }
    disconnect() {
      return undefined;
    }
  };
});

describe("Open Artifacts view", () => {
  // B170: from a project that was not the shown tab, it opened that tab in its last view.
  it("opens another project's tab on its Artifacts view", async () => {
    const api = fakeApi();
    api.repos.mockResolvedValue([repo("todo-ui"), repo("notes")]);
    saveDesk(localStorage, {
      ...EMPTY_DESK,
      tabs: { open: ["todo-ui"], current: "todo-ui", last: "todo-ui" },
    });
    const storage = memoryStorage();
    render(
      <DesktopApp
        bridge={browserBridge({ search: "" }, null)}
        api={api}
        connect={socketFactory().connect}
        location={{ protocol: "http:", host: "127.0.0.1:8765" }}
        storage={() => storage}
      />,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Settings" }));
    const pages = screen.getByRole("navigation", { name: "Settings pages" });
    fireEvent.click(await within(pages).findByRole("button", { name: "notes" }));
    fireEvent.click(await screen.findByRole("tab", { name: "Chats and worktrees" }));
    fireEvent.click(await screen.findByRole("button", { name: "Open Artifacts view" }));
    const main = await screen.findByRole("main", { name: "notes" });
    expect(await within(main).findByText("Select an artifact to read it")).toBeInTheDocument();
  });
});
