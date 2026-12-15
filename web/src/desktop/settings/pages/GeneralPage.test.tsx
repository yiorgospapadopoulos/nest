import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeAll, describe, expect, it } from "vitest";
import { fakeApi } from "../../../test/fakeApi.ts";
import { socketFactory } from "../../../test/fakeSocket.ts";
import { memoryStorage } from "../../../test/render.tsx";
import { browserBridge, type Bridge } from "../../bridge.ts";
import { DesktopApp } from "../../DesktopApp.tsx";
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

async function openGeneral(bridge: Partial<Bridge>, api = fakeApi()) {
  const storage = memoryStorage();
  render(
    <DesktopApp
      bridge={{ ...browserBridge({ search: "" }, null), native: true, ...bridge }}
      api={api}
      connect={socketFactory().connect}
      location={{ protocol: "http:", host: "127.0.0.1:41053" }}
      storage={() => storage}
    />,
  );
  fireEvent.click(await screen.findByRole("button", { name: "Settings" }));
  const pages = screen.getByRole("navigation", { name: "Settings pages" });
  fireEvent.click(within(pages).getByRole("button", { name: "General" }));
  return api;
}

describe("Default editor (B152)", () => {
  it("lists the installed editors and saves the one picked", async () => {
    const api = fakeApi();
    const editors = {
      installed: [
        { id: "vscode" as const, name: "VS Code" },
        { id: "zed" as const, name: "Zed" },
      ],
      default: "vscode" as const,
    };
    api.editors.mockResolvedValue(editors);
    api.setDefaultEditor.mockResolvedValue({ ...editors, default: "zed" });
    await openGeneral({}, api);

    fireEvent.click(await screen.findByRole("button", { name: "Default editor: VS Code" }));
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "Zed" }));

    expect(api.setDefaultEditor).toHaveBeenCalledWith("zed");
    expect(await screen.findByRole("button", { name: "Default editor: Zed" })).toBeVisible();
  });

  it("is not shown while no editor is installed", async () => {
    await openGeneral({});

    await screen.findByRole("switch", { name: "Keep the computer awake while chats work" });
    expect(screen.queryByText("Default editor")).toBeNull();
  });
});

describe("Keep the computer awake (B177.1)", () => {
  it("turns it off, keeping the rest of the limits", async () => {
    const api = fakeApi();
    api.limitSettings.mockResolvedValue({ can_push: true, max_spawned_chats: 3, keep_awake: true });
    await openGeneral({}, api);

    const toggle = () =>
      screen.getByRole("switch", { name: "Keep the computer awake while chats work" });
    await waitFor(() => {
      expect(toggle()).toBeChecked();
    });
    fireEvent.click(toggle());

    expect(api.saveLimitSettings).toHaveBeenLastCalledWith({
      can_push: true,
      max_spawned_chats: 3,
      keep_awake: false,
    });
    await waitFor(() => {
      expect(toggle()).not.toBeChecked();
    });
  });
});
