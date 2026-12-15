import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ApiError } from "../../api/client.ts";
import type { PermissionMode } from "../../api/types.ts";
import { fakeApi } from "../../test/fakeApi.ts";
import {
  agentDefaults,
  claudeProvider,
  codexProvider,
  modelList,
  stuckSettings,
} from "../../test/fixtures.ts";
import { radios } from "../../test/options.ts";
import { openSettings } from "../../test/settings.ts";

const openChats = (api = fakeApi()) => openSettings("chats", { api });

const section = (name: string) => screen.getByRole("region", { name });

// Codex's list, as the daemon serves it (B94): its own default model named.
const codexModels = modelList({
  default_model: "gpt-5.5",
  models: [
    {
      value: "gpt-5.5",
      display_name: "GPT-5.5",
      description: "Codex's best",
      effort_levels: ["low", "medium", "high"],
      supports_effort: true,
      supports_auto_mode: false,
      claude_code_effort: null,
    },
    {
      value: "gpt-5.5-mini",
      display_name: "GPT-5.5 mini",
      description: "Faster",
      effort_levels: [],
      supports_effort: false,
      supports_auto_mode: false,
      claude_code_effort: null,
    },
  ],
});

/** Claude's list names Opus 5.5 its default; with `codex`, Codex is signed in too. */
function withEngines(codex = false, api = fakeApi()) {
  api.models.mockImplementation((provider) =>
    Promise.resolve(provider === "codex" ? codexModels : modelList({ default_model: "opus" })),
  );
  if (codex) api.providers.mockResolvedValue({ providers: [claudeProvider(), codexProvider()] });
  return api;
}

const modelRow = (card: HTMLElement) => within(card).getByRole("button", { name: /^Model: / });

const options = (select: HTMLElement) =>
  within(select)
    .getAllByRole("option")
    .map((o) => o.textContent);

describe("agent defaults", () => {
  it("shows the concrete defaults, with no default entries", async () => {
    const api = withEngines();
    api.agentDefaults.mockResolvedValue(
      agentDefaults({ model: "opus", effort: "xhigh", permission_mode: "plan", mode: "worktree" }),
    );
    const { user } = await openChats(api);

    const card = await screen.findByRole("region", { name: "New chats" });
    await waitFor(() => {
      expect(modelRow(card)).toHaveAccessibleName("Model: Opus 5.5");
    });
    await user.click(modelRow(card));
    expect(radios(screen.getByRole("dialog", { name: "Model" }))).toEqual([
      "Opus 5.5",
      "Haiku 4.5",
      "Opus 4.6",
    ]);
    await user.keyboard("{Escape}");
    expect(within(card).getByLabelText("Thinking")).toHaveValue("xhigh");
    expect(options(within(card).getByLabelText("Thinking"))).toEqual([
      "Low",
      "Medium",
      "High",
      "Extra high",
      "Max",
    ]);
    expect(within(card).getByLabelText("Permission mode")).toHaveValue("plan");
    expect(options(within(card).getByLabelText("Permission mode"))).toEqual([
      "Ask",
      "Accept edits",
      "Plan",
      "Bypass",
      "Auto",
    ]);
    expect(within(card).getByRole("button", { name: "New worktree" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(
      within(within(card).getByRole("group", { name: "Work in" }))
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["Current branch", "New worktree"]);
    expect(card).not.toHaveTextContent(/default/i);
  });

  it("reads a default without a model, thinking or mode as what new chats get", async () => {
    const api = withEngines();
    api.agentDefaults.mockResolvedValue(agentDefaults({ permission_mode: null }));
    await openChats(api);

    const card = await screen.findByRole("region", { name: "New chats" });
    await waitFor(() => {
      expect(modelRow(card)).toHaveAccessibleName("Model: Opus 5.5");
    });
    expect(within(card).getByLabelText("Thinking")).toHaveDisplayValue("Medium");
    expect(within(card).getByLabelText("Permission mode")).toHaveDisplayValue("Ask");
  });

  it("offers a section per engine; a model sets the engine, thinking and mode follow it", async () => {
    const api = withEngines(true);
    api.agentDefaults.mockResolvedValue(
      agentDefaults({ model: "opus", effort: "max", permission_mode: "auto" }),
    );
    const { user } = await openChats(api);
    const card = await screen.findByRole("region", { name: "New chats" });
    const choose = async (name: string) => {
      await user.click(modelRow(card));
      await user.click(screen.getByRole("radio", { name }));
    };
    await waitFor(() => {
      expect(modelRow(card)).toHaveAccessibleName("Model: Opus 5.5");
    });
    await user.click(modelRow(card));
    expect(screen.getByRole("group", { name: "Claude" })).toHaveTextContent("Claude Max");
    const codex = screen.getByRole("group", { name: "Codex" });
    expect(codex).toHaveTextContent("ChatGPT Plus");
    expect(radios(codex)).toEqual(["GPT-5.5", "GPT-5.5 mini"]);
    await user.click(within(codex).getByRole("radio", { name: "GPT-5.5" }));

    expect(modelRow(card)).toHaveAccessibleName("Model: GPT-5.5");
    // Max falls to High, the highest GPT-5.5 takes; Auto to Ask.
    expect(within(card).getByLabelText("Thinking")).toHaveValue("high");
    expect(options(within(card).getByLabelText("Permission mode"))).not.toContain("Auto");
    await choose("GPT-5.5 mini");
    expect(within(card).getByLabelText("Thinking")).toBeDisabled();
    expect(within(card).getByLabelText("Thinking")).toHaveDisplayValue("Not available");
    await choose("Haiku 4.5");

    expect(api.saveAgentDefaults.mock.calls.map(([body]) => body)).toEqual([
      agentDefaults({
        provider: "codex",
        model: "gpt-5.5",
        effort: "high",
        permission_mode: "default",
      }),
      agentDefaults({
        provider: "codex",
        model: "gpt-5.5-mini",
        effort: null,
        permission_mode: "default",
      }),
      agentDefaults({
        provider: "claude",
        model: "haiku",
        effort: null,
        permission_mode: "default",
      }),
    ]);
  });

  it("saves thinking, mode and where chats work", async () => {
    const api = withEngines();
    api.agentDefaults.mockResolvedValue(agentDefaults({ model: "opus" }));
    const { user } = await openChats(api);
    const card = await screen.findByRole("region", { name: "New chats" });
    await waitFor(() => {
      expect(modelRow(card)).toHaveAccessibleName("Model: Opus 5.5");
    });

    await user.selectOptions(within(card).getByLabelText("Thinking"), "max");
    await user.selectOptions(within(card).getByLabelText("Permission mode"), "acceptEdits");
    await user.click(within(card).getByRole("button", { name: "New worktree" }));

    expect(api.saveAgentDefaults.mock.calls.map(([body]) => body)).toEqual([
      agentDefaults({ model: "opus", effort: "max" }),
      agentDefaults({ model: "opus", effort: "max", permission_mode: "acceptEdits" }),
      agentDefaults({
        model: "opus",
        effort: "max",
        permission_mode: "acceptEdits",
        mode: "worktree",
      }),
    ]);
  });

  it("saves where new chats compact, and Auto as the engine's own", async () => {
    const api = withEngines();
    api.agentDefaults.mockResolvedValue(agentDefaults({ model: "opus", compact_at: 400_000 }));
    const { user } = await openChats(api);
    const card = await screen.findByRole("region", { name: "New chats" });
    const compactAt = await within(card).findByLabelText("Compact at");
    expect(compactAt).toHaveDisplayValue("400k");
    expect(options(compactAt)).toEqual(["Auto", "100k", "300k", "400k", "700k", "1M"]);

    await user.selectOptions(compactAt, "1000000");
    await user.selectOptions(compactAt, "auto");

    expect(api.saveAgentDefaults.mock.calls.map(([body]) => body)).toEqual([
      agentDefaults({ model: "opus", compact_at: 1_000_000 }),
      agentDefaults({ model: "opus", compact_at: null }),
    ]);
  });

  it("keeps a model, a level and a mode the list does not offer", async () => {
    const api = withEngines();
    api.agentDefaults.mockResolvedValue(
      agentDefaults({ model: "claude-x", effort: "low", permission_mode: "auto" }),
    );
    await openChats(api);

    const card = await screen.findByRole("region", { name: "New chats" });
    await waitFor(() => {
      expect(modelRow(card)).toHaveAccessibleName("Model: claude-x");
    });
    expect(within(card).getByLabelText("Thinking")).toHaveValue("low");
    // The list does not say claude-x takes Auto; the saved mode still shows.
    expect(within(card).getByLabelText("Permission mode")).toHaveDisplayValue("Auto");
  });

  it("shows a mode this app does not know as it is", async () => {
    const api = withEngines();
    api.agentDefaults.mockResolvedValue(
      agentDefaults({ model: "opus", permission_mode: "dontAsk" as PermissionMode }),
    );
    await openChats(api);

    const card = await screen.findByRole("region", { name: "New chats" });
    await waitFor(() => {
      expect(within(card).getByLabelText("Permission mode")).toHaveDisplayValue("dontAsk");
    });
  });

  it("keeps a thinking level the model does not list", async () => {
    const api = withEngines();
    api.agentDefaults.mockResolvedValue(
      agentDefaults({ model: "claude-opus-4-6", effort: "xhigh" }),
    );
    await openChats(api);

    const card = await screen.findByRole("region", { name: "New chats" });
    await waitFor(() => {
      expect(within(card).getByLabelText("Thinking")).toHaveDisplayValue("Extra high");
    });
  });

  it("keeps working without the model list", async () => {
    const api = fakeApi();
    api.models.mockRejectedValue(new Error("offline"));
    const { user } = await openChats(api);

    const card = await screen.findByRole("region", { name: "New chats" });
    await waitFor(() => {
      expect(modelRow(card)).toHaveAccessibleName("Model: Model");
    });
    expect(options(within(card).getByLabelText("Thinking"))).toHaveLength(5);
    await user.click(within(card).getByRole("button", { name: "New worktree" }));
    expect(api.saveAgentDefaults).toHaveBeenCalledWith(agentDefaults({ mode: "worktree" }));
  });

  it("puts the previous defaults back when the Mac refuses", async () => {
    const api = withEngines();
    api.saveAgentDefaults.mockRejectedValue(
      new ApiError(422, "Haiku 4.5 does not take a thinking level"),
    );
    const { user } = await openChats(api);
    const card = await screen.findByRole("region", { name: "New chats" });
    await waitFor(() => {
      expect(within(card).getByLabelText("Permission mode")).toHaveValue("default");
    });

    await user.selectOptions(within(card).getByLabelText("Permission mode"), "plan");

    expect(await screen.findByText("Haiku 4.5 does not take a thinking level")).toBeInTheDocument();
    expect(within(card).getByLabelText("Permission mode")).toHaveValue("default");
  });

  it("waits for the Mac", async () => {
    const api = fakeApi();
    api.agentDefaults.mockReturnValue(new Promise(() => undefined));
    await openChats(api);

    expect(within(section("New chats")).getByText("Loading...")).toBeInTheDocument();
  });
});

describe("chats page", () => {
  it("holds new chats and stuck chats, and leaves usage to its own page", async () => {
    await openChats();

    expect(await screen.findByRole("region", { name: "New chats" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Stuck chats" })).toBeInTheDocument();
    expect(screen.queryByRole("meter", { name: "5 hour used" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Check limits")).not.toBeInTheDocument();
  });
});

describe("stuck chats", () => {
  it("shows the three thresholds and saves a change", async () => {
    const api = fakeApi();
    api.stuckSettings.mockResolvedValue(stuckSettings({ repeated_calls: 1 }));
    const { user } = await openChats(api);
    const stuck = await screen.findByRole("region", { name: "Stuck chats" });

    expect(within(stuck).getByLabelText("Waiting on a prompt")).toHaveDisplayValue("15 minutes");
    expect(within(stuck).getByLabelText("No new output")).toHaveDisplayValue("10 minutes");
    expect(within(stuck).getByLabelText("Same call repeated")).toHaveDisplayValue(
      "More than 1 times",
    );
    expect(within(stuck).getAllByRole("combobox")).toHaveLength(3);
    const waiting = within(within(stuck).getByLabelText("Waiting on a prompt"))
      .getAllByRole("option")
      .map((o) => o.textContent);
    expect(waiting).toEqual([
      "Off",
      "5 minutes",
      "10 minutes",
      "15 minutes",
      "20 minutes",
      "30 minutes",
      "45 minutes",
      "1 hour",
    ]);
    await user.selectOptions(within(stuck).getByLabelText("Waiting on a prompt"), "0");

    expect(api.saveStuckSettings).toHaveBeenCalledWith(
      stuckSettings({ waiting_minutes: 0, repeated_calls: 1 }),
    );
  });

  it("names a one minute threshold in the singular, and waits for the Mac", async () => {
    const api = fakeApi();
    api.stuckSettings.mockResolvedValue(stuckSettings({ silent_minutes: 1, waiting_minutes: 61 }));
    const first = await openChats(api);
    expect(await screen.findByLabelText("No new output")).toHaveDisplayValue("1 minute");
    expect(screen.getByLabelText("Waiting on a prompt")).toHaveDisplayValue("1 hour 1 minute");
    first.unmount();

    api.stuckSettings.mockReturnValue(new Promise(() => undefined));
    await openChats(api);
    expect(screen.getByRole("region", { name: "Stuck chats" })).toHaveTextContent("Loading...");
  });
});

describe("worktrees for every project", () => {
  it("saves the whole section on each change", async () => {
    const api = fakeApi();
    const { user } = await openChats(api);
    const worktrees = within(await screen.findByRole("region", { name: "Worktrees" }));

    await user.click(worktrees.getByRole("switch", { name: "Check out submodules" }));
    expect(api.saveWorktreeSettings).toHaveBeenLastCalledWith({
      folder: null,
      branch_prefix: "agent/",
      clean_merged: false,
      submodules: true,
    });
    await user.click(worktrees.getByRole("button", { name: "Change Branch name prefix" }));
    await user.clear(screen.getByRole("textbox", { name: "Branch name prefix" }));
    await user.type(screen.getByRole("textbox", { name: "Branch name prefix" }), "nest/{Enter}");
    expect(api.saveWorktreeSettings).toHaveBeenLastCalledWith({
      folder: null,
      branch_prefix: "nest/",
      clean_merged: false,
      submodules: true,
    });
  });
});

describe("archiving idle chats", () => {
  it("saves the age", async () => {
    const api = fakeApi();
    const { user } = await openChats(api);

    await user.selectOptions(await screen.findByLabelText("Archive chats idle for"), "30");

    expect(api.saveStorageSettings).toHaveBeenCalledWith({ archive_after_days: 30 });
  });

  it("keeps a saved archive age the list does not offer, and puts back a refused one", async () => {
    const api = fakeApi();
    api.storageSettings.mockResolvedValue({ archive_after_days: 14 });
    api.saveStorageSettings.mockRejectedValueOnce(new ApiError(409, "settings.toml broke"));
    const { user } = await openChats(api);
    const archive = await screen.findByLabelText("Archive chats idle for");

    expect(within(archive).getAllByRole("option").at(-1)).toHaveTextContent("14 days");
    await user.selectOptions(archive, "null");

    expect(await screen.findByText("settings.toml broke")).toBeInTheDocument();
    expect(archive).toHaveValue("14");
  });
});
