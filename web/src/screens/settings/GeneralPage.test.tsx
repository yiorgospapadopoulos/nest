import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { fakeApi } from "../../test/fakeApi.ts";
import { repo, voiceStatus } from "../../test/fixtures.ts";
import { openSettings } from "../../test/settings.ts";

const openGeneral = (api = fakeApi()) => openSettings("General", { api });

describe("settings list", () => {
  it("lists the categories, then the projects, without keyboard shortcuts", async () => {
    const api = fakeApi();
    api.repos.mockResolvedValue([repo("todo-ui"), repo("narwhal")]);
    await openSettings(null, { api });

    expect(
      within(screen.getByRole("navigation", { name: "Settings" }))
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual([
      "General",
      "Appearance",
      "Notifications",
      "Accounts",
      "Usage",
      "Chats",
      "Pixies",
      "Permissions",
      "Instructions and tools",
      "Devices",
      "Other apps",
      "Storage",
      "About Nest",
    ]);
    const projects = screen.getByRole("region", { name: "Projects" });
    expect(
      within(projects)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["TUtodo-ui", "Nnarwhal"]);
    expect(screen.queryByText("Keyboard shortcuts")).not.toBeInTheDocument();
  });

  it("leaves the Projects group out without projects, and keeps the page in the address", async () => {
    const api = fakeApi();
    api.repos.mockResolvedValue([]);
    const { user } = await openSettings(null, { api });

    expect(screen.queryByRole("region", { name: "Projects" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Devices" }));
    expect(window.location.pathname).toBe("/settings/devices");
    await user.click(screen.getByRole("button", { name: "Back to Settings" }));
    expect(window.location.pathname).toBe("/settings");
  });
});

describe("voice input (B154)", () => {
  it("saves a model, and the computer's default as no choice", async () => {
    const api = fakeApi();
    const { user } = await openGeneral(api);
    const model = await screen.findByLabelText("Model");
    expect(screen.getByText("Ready")).toBeVisible();

    await user.selectOptions(model, "Tiny, 75 MB");
    expect(api.saveVoiceModel).toHaveBeenLastCalledWith("tiny.en");
    await user.selectOptions(model, "Small (default), 485 MB");
    expect(api.saveVoiceModel).toHaveBeenLastCalledWith(null);
  });

  it("offers the download again after it failed, saying why", async () => {
    const api = fakeApi();
    api.voiceStatus.mockResolvedValue(
      voiceStatus({ state: "install_failed", detail: "pip failed (1): no network" }),
    );
    const { user } = await openGeneral(api);

    expect(await screen.findByText("pip failed (1): no network")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(api.installVoice).toHaveBeenCalled();
  });
});
