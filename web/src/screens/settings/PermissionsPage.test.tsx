// What agents may do on their own: push, use apps (B150), start chats. A setting saves, and a blocked permission says so with Open on Mac.
import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ApiError } from "../../api/client.ts";
import type { ComputerStatus } from "../../api/types.ts";
import { fakeApi, type FakeApi } from "../../test/fakeApi.ts";
import { agentDefaults } from "../../test/fixtures.ts";
import { openSettings } from "../../test/settings.ts";

const openPermissions = (api = fakeApi()) => openSettings("permissions", { api });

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

describe("apps on this computer (B150)", () => {
  it("saves a switch and opens a blocked permission on the Mac", async () => {
    const api = blockedApi();
    const { user } = await openPermissions(api);

    const record = await screen.findByRole("switch", { name: "Screen Recording for Nest" });
    expect(record).not.toBeChecked();
    expect(screen.getByRole("switch", { name: "Accessibility for Nest Computer" })).toBeChecked();
    expect(screen.getByText("Blocked in System Settings.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Open on Mac" }));
    expect(api.askComputerPermission).toHaveBeenCalledWith("screen_recording");

    await user.click(screen.getByRole("switch", { name: "Let pixies and habits use apps" }));
    expect(api.saveComputerSettings).toHaveBeenLastCalledWith({
      enabled: true,
      pixies: true,
    });
    expect(screen.getByRole("link", { name: "Get Android Studio" })).toBeInTheDocument();
  });
});

describe("Push and open pull requests on their own", () => {
  const toggle = () =>
    screen.findByRole("switch", { name: "Push and open pull requests on their own" });

  it("shows the saved value and saves a change", async () => {
    const api = fakeApi();
    api.limitSettings.mockResolvedValue({ can_push: true, max_spawned_chats: 4, keep_awake: true });
    const { user } = await openPermissions(api);

    await waitFor(async () => {
      expect(await toggle()).toBeChecked();
    });
    await user.click(await toggle());

    expect(api.saveLimitSettings).toHaveBeenLastCalledWith({
      can_push: false,
      max_spawned_chats: 4,
      keep_awake: true,
    });
    expect(await toggle()).not.toBeChecked();
  });

  it("puts back a refused change and says why", async () => {
    const api = fakeApi();
    api.saveLimitSettings.mockRejectedValueOnce(new ApiError(409, "settings.toml broke"));
    const { user } = await openPermissions(api);

    await waitFor(async () => {
      expect(await toggle()).toBeEnabled();
    });
    await user.click(await toggle());

    expect(await screen.findByText("settings.toml broke")).toBeInTheDocument();
    expect(await toggle()).not.toBeChecked();
  });
});

describe("limits", () => {
  it("saves which new chats run in their engine's sandbox, alone by default", async () => {
    const api = fakeApi();
    api.agentDefaults.mockResolvedValue(agentDefaults({ model: "opus", sandbox: "alone" }));
    const { user } = await openPermissions(api);
    const sandbox = await screen.findByLabelText("Sandbox");
    expect(sandbox).toHaveDisplayValue("Chats working alone");
    expect(
      within(sandbox)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["Chats working alone", "Every chat", "Off"]);

    await user.selectOptions(sandbox, "every");

    expect(api.saveAgentDefaults.mock.calls.map(([body]) => body)).toEqual([
      agentDefaults({ model: "opus", sandbox: "every" }),
    ]);
  });
});

describe("Chats a chat can start (B177.8.1)", () => {
  it("saves the count, keeping whether agents can push", async () => {
    const api = fakeApi();
    api.limitSettings.mockResolvedValue({ can_push: true, max_spawned_chats: 7, keep_awake: true });
    const { user } = await openPermissions(api);

    const count = await screen.findByLabelText("Chats a chat can start");
    await waitFor(() => {
      expect(count).toHaveDisplayValue("7");
    });
    await user.selectOptions(count, "3");

    expect(api.saveLimitSettings).toHaveBeenLastCalledWith({
      can_push: true,
      max_spawned_chats: 3,
      keep_awake: true,
    });
  });
});
