// What chats and pixies may do on their own: each switch saves its own part, and a blocked
// permission says so with a way to allow it.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeAll, describe, expect, it } from "vitest";
import type { ComputerStatus } from "../../../api/types.ts";
import { fakeApi, type FakeApi } from "../../../test/fakeApi.ts";
import { socketFactory } from "../../../test/fakeSocket.ts";
import { memoryStorage } from "../../../test/render.tsx";
import { browserBridge } from "../../bridge.ts";
import { DesktopApp } from "../../DesktopApp.tsx";
import { SettingsView } from "../../screens.ts";

beforeAll(SettingsView.preload);

const BLOCKED: ComputerStatus = {
  enabled: true,
  kinds: [
    { kind: "mac", ready: true, reason: null, link: null },
    {
      kind: "android",
      ready: false,
      reason: "Android Studio is not installed.",
      link: "https://developer.android.com/studio",
    },
  ],
  accessibility: true,
  screen_recording: false,
};

function blockedApi(): FakeApi {
  const api = fakeApi();
  api.computerSettings.mockResolvedValue({
    enabled: true,
    pixies: false,
  });
  api.computerStatus.mockResolvedValue(BLOCKED);
  return api;
}

beforeAll(() => {
  // jsdom has none; the desktop workspace measures itself with one.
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

async function openPermissions(api: FakeApi) {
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
  fireEvent.click(within(pages).getByRole("button", { name: "Permissions" }));
}

describe("apps on this computer (B150)", () => {
  it("saves the master switch and opens a blocked permission", async () => {
    const api = blockedApi();
    await openPermissions(api);

    expect(await screen.findByText("Not allowed yet")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Open Screen Recording for Nest/ }));
    expect(api.askComputerPermission).toHaveBeenCalledWith("screen_recording");

    const master = screen.getByRole("switch", { name: "Let chats use apps" });
    await waitFor(() => {
      expect(master).toBeChecked();
    });
    fireEvent.click(master);
    expect(api.saveComputerSettings).toHaveBeenLastCalledWith({
      enabled: false,
      pixies: false,
    });
  });
});

describe("pushing on their own (D160)", () => {
  it("shows the saved value and saves a change, keeping the other limits", async () => {
    const api = fakeApi();
    api.limitSettings.mockResolvedValue({ can_push: true, max_spawned_chats: 4, keep_awake: true });
    await openPermissions(api);

    const toggle = () =>
      screen.getByRole("switch", { name: "Push and open pull requests on their own" });
    await waitFor(() => {
      expect(toggle()).toBeChecked();
    });
    fireEvent.click(toggle());

    expect(api.saveLimitSettings).toHaveBeenLastCalledWith({
      can_push: false,
      max_spawned_chats: 4,
      keep_awake: true,
    });
    await waitFor(() => {
      expect(toggle()).not.toBeChecked();
    });
  });
});

describe("Chats a chat can start (B177.8.1)", () => {
  it("shows the saved count and saves a change, keeping whether agents can push", async () => {
    const api = fakeApi();
    api.limitSettings.mockResolvedValue({ can_push: true, max_spawned_chats: 7, keep_awake: true });
    await openPermissions(api);

    fireEvent.click(await screen.findByRole("button", { name: "Chats a chat can start: 7" }));
    fireEvent.click(await screen.findByRole("menuitemcheckbox", { name: "Off" }));

    expect(api.saveLimitSettings).toHaveBeenLastCalledWith({
      can_push: true,
      max_spawned_chats: 0,
      keep_awake: true,
    });
    expect(
      await screen.findByRole("button", { name: "Chats a chat can start: Off" }),
    ).toBeInTheDocument();
  });
});
