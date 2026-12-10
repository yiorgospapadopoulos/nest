import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { ModelList, Session } from "../../api/types.ts";
import { fakeApi, type FakeApi } from "../../test/fakeApi.ts";
import {
  applied,
  acpProvider,
  agentDefaults,
  claudeProvider,
  codexProvider,
  detail,
  modelList,
  repo,
  session,
} from "../../test/fixtures.ts";
import {
  closeOptions,
  findSummary,
  openModels,
  openOptions,
  optionGroup,
  pickModel,
  pickOption,
  radios,
  summary,
} from "../../test/options.ts";
import { renderApp } from "../../test/render.tsx";

// Codex's models (B91): its own default and no thinking levels of Claude's.
const CODEX: ModelList = {
  models: [
    {
      value: "gpt-5.5-codex",
      display_name: "GPT-5.5 Codex",
      description: "Tuned for coding",
      effort_levels: ["low", "medium", "high"],
      supports_effort: true,
      supports_auto_mode: false,
      claude_code_effort: null,
    },
    {
      value: "gpt-5.5-mini",
      display_name: "GPT-5.5 mini",
      description: "",
      effort_levels: [],
      supports_effort: false,
      supports_auto_mode: false,
      claude_code_effort: null,
    },
  ],
  updated_at: "2026-10-06T10:00:00Z",
  default_model: "gpt-5.5-codex",
};

/** Claude and Codex, Codex signed in unless said otherwise. */
function twoEngines(api: FakeApi, codex = codexProvider()) {
  api.providers.mockResolvedValue({ providers: [claudeProvider(), codex] });
  api.models.mockImplementation((provider) =>
    Promise.resolve(provider === "codex" ? CODEX : modelList({ default_model: "opus" })),
  );
}

async function openChat(chat: Session, api: FakeApi = fakeApi()) {
  api.repos.mockResolvedValue([repo("todo-ui")]);
  api.sessions.mockImplementation((archived) => Promise.resolve(archived ? [] : [chat]));
  api.session.mockResolvedValue(detail(chat));
  api.updateSession.mockImplementation((_id, body) =>
    Promise.resolve({ ...chat, ...applied(body) }),
  );
  const rendered = await renderApp({ api });
  await rendered.user.click(screen.getByRole("tab", { name: "Chats" }));
  await rendered.user.click(screen.getByRole("button", { name: new RegExp(`^${chat.title},`) }));
  await screen.findByRole("region", { name: chat.title });
  await waitFor(() => {
    expect(api.models).toHaveBeenCalled();
  });
  return rendered;
}

async function newChat(api: FakeApi = fakeApi()) {
  api.repos.mockResolvedValue([repo("todo-ui")]);
  const rendered = await renderApp({ api });
  await rendered.user.click(screen.getByRole("tab", { name: "Chats" }));
  await rendered.user.click(screen.getByRole("button", { name: "New chat in todo-ui" }));
  await findSummary();
  return rendered;
}

const reads = async (name: RegExp) => {
  expect(await screen.findByRole("button", { name })).toBe(summary());
};

describe("model selector", () => {
  it("lists the engine's real models and checks the chat's model", async () => {
    const { user } = await openChat(session({ model: "opus" }));

    const sheet = await openModels(user);

    // No "Default" entry (B94).
    expect(radios(sheet)).toEqual(["Opus 5.5", "Haiku 4.5", "Opus 4.6"]);
    expect(within(sheet).getByRole("radio", { name: /^Opus 5.5/ })).toHaveAttribute(
      "aria-checked",
      "true",
    );
  });

  it("names a chat stored with an alias by the listed model it stands for", async () => {
    const api = fakeApi();
    const list = modelList();
    api.models.mockResolvedValue({
      ...list,
      models: list.models.map((m) => (m.value === "opus" ? { ...m, value: "claude-opus-5-5" } : m)),
    });
    const { user } = await openChat(session({ model: "opus" }), api);

    await reads(/^Model: Opus 5.5,/);
    await openModels(user);

    expect(screen.getByRole("radio", { name: /^Opus 5.5/ })).toHaveAttribute(
      "aria-checked",
      "true",
    );
  });

  it("reads a chat without a model as its engine's default model", async () => {
    const api = fakeApi();
    api.models.mockResolvedValue(modelList({ default_model: "opus" }));
    const { user } = await openChat(session({ model: null }), api);

    await reads(/^Model: Opus 5.5,/);
    await openModels(user);

    expect(screen.getByRole("radio", { name: /^Opus 5.5/ })).toHaveAttribute(
      "aria-checked",
      "true",
    );
  });

  it("has nothing to list until the Mac answers", async () => {
    const api = fakeApi();
    api.models.mockRejectedValue(new Error("offline"));
    api.agentDefaults.mockRejectedValue(new Error("offline"));
    const { user } = await openChat(session({ model: "opus" }), api);

    await reads(/^Model: opus,/);
    const sheet = await openModels(user);

    expect(within(sheet).queryAllByRole("radio")).toEqual([]);
    expect(within(sheet).getByText("Models unavailable")).toBeInTheDocument();
    expect(screen.queryByText("offline")).not.toBeInTheDocument();
  });

  it("starts a new chat from the concrete agent defaults, with no Default entry", async () => {
    const api = fakeApi();
    api.agentDefaults.mockResolvedValue(
      agentDefaults({ model: "opus", effort: "high", permission_mode: "acceptEdits" }),
    );
    const { user } = await newChat(api);

    await reads(/^Model: Opus 5.5, Thinking: High, Permission mode: Accept edits$/);
    expect(radios(await openModels(user))).not.toContainEqual(expect.stringMatching(/Default/));
    await closeOptions(user);
    await user.type(screen.getByLabelText("Message"), "Go{Enter}");

    expect(api.createSession).toHaveBeenCalledWith({
      repo: "todo-ui",
      prompt: "Go",
      attachment_ids: [],
      provider: "claude",
      model: "opus",
      effort: "high",
      permission_mode: "acceptEdits",
      mode: "worktree",
      base: "main",
    });
  });

  it("shows no selectors in a new chat until the agent defaults are known", async () => {
    const api = fakeApi();
    api.agentDefaults.mockRejectedValue(new Error("offline"));
    api.repos.mockResolvedValue([repo("todo-ui")]);
    const { user } = await renderApp({ api });
    await user.click(screen.getByRole("tab", { name: "Chats" }));
    await user.click(screen.getByRole("button", { name: "New chat in todo-ui" }));
    await waitFor(() => {
      expect(api.agentDefaults).toHaveBeenCalled();
    });

    expect(screen.queryByRole("button", { name: /^Model: / })).not.toBeInTheDocument();
    // `/model` has nothing to set yet.
    await user.type(screen.getByLabelText("Message"), "/model opus{Enter}");
    expect(screen.queryByRole("dialog", { name: "Model" })).not.toBeInTheDocument();
    // The Mac's own defaults apply.
    await user.type(screen.getByLabelText("Message"), "Go{Enter}");
    expect(api.createSession).toHaveBeenCalledWith({
      repo: "todo-ui",
      prompt: "Go",
      attachment_ids: [],
      mode: "worktree",
      base: "main",
    });
  });
});

describe("engines in the model menu (B91)", () => {
  it("lists each engine under its name and plan in a new chat; a model picks its engine", async () => {
    const api = fakeApi();
    twoEngines(api);
    const { user } = await newChat(api);

    const sheet = await openModels(user);
    const claude = within(sheet).getByRole("group", { name: "Claude" });
    const codex = within(sheet).getByRole("group", { name: "Codex" });
    expect(claude).toHaveTextContent(/^ClaudeClaude Max/);
    expect(codex).toHaveTextContent(/^CodexChatGPT Plus/);
    expect(radios(codex)).toEqual(["GPT-5.5 Codex", "GPT-5.5 mini"]);
    expect(within(codex).getByRole("radio", { name: /^GPT-5.5 Codex/ })).toHaveAttribute(
      "aria-checked",
      "false",
    );
    await user.click(within(codex).getByRole("radio", { name: /^GPT-5.5 Codex/ }));

    // Its thinking and modes follow the engine's model: Medium, and no Auto.
    await reads(/^Model: GPT-5.5 Codex, Thinking: Medium, Permission mode: Ask$/);
    expect(radios(await optionGroup(user, "Permission mode"))).not.toContain(
      "AutoClaude decides what needs asking",
    );
    await closeOptions(user);
    await user.type(screen.getByLabelText("Message"), "Go{Enter}");

    expect(api.createSession).toHaveBeenCalledWith(
      expect.objectContaining({ provider: "codex", model: "gpt-5.5-codex", effort: "medium" }),
    );
  });

  it("says when the chosen engine is not signed in", async () => {
    const api = fakeApi();
    twoEngines(api, codexProvider({ signed_in: false, sign_in_hint: "Run codex login." }));
    api.agentDefaults.mockResolvedValue(
      agentDefaults({ provider: "codex", model: "gpt-5.5-codex" }),
    );
    const { user } = await newChat(api);

    const codex = within(await openModels(user)).getByRole("group", { name: "Codex" });
    expect(codex).toHaveTextContent(/^CodexNot signed in/);
    await user.click(within(codex).getByRole("radio", { name: /^GPT-5.5 mini/ }));

    expect(screen.getByText("Run codex login.")).toBeInTheDocument();
    expect(screen.getByText("Not available for this model")).toBeInTheDocument();
    await closeOptions(user);
    // A model without thinking sends no level.
    await user.type(screen.getByLabelText("Message"), "Go{Enter}");
    expect(api.createSession.mock.calls[0]?.[0]).toEqual(
      expect.objectContaining({ provider: "codex", model: "gpt-5.5-mini" }),
    );
    expect(api.createSession.mock.calls[0]?.[0]).not.toHaveProperty("effort");
  });

  it("leaves out an engine signed out, not installed or without models", async () => {
    const api = fakeApi();
    api.providers.mockResolvedValue({
      providers: [
        claudeProvider(),
        acpProvider({ name: "cursor", display_name: "Cursor agent", signed_in: false }),
        acpProvider({ name: "gemini", display_name: "Gemini CLI", state: "not_installed" }),
        acpProvider({ name: "grok", display_name: "Grok Build" }),
      ],
    });
    api.models.mockImplementation((provider) =>
      provider === "grok"
        ? Promise.reject(new Error("No models"))
        : Promise.resolve(provider === "cursor" ? CODEX : modelList({ default_model: "opus" })),
    );
    const { user } = await newChat(api);

    const sheet = await openModels(user);
    expect(within(sheet).getByRole("group", { name: "Claude" })).toBeInTheDocument();
    for (const name of ["Cursor agent", "Gemini CLI", "Grok Build"]) {
      expect(within(sheet).queryByRole("group", { name })).not.toBeInTheDocument();
    }
    expect(within(sheet).queryByText("Models unavailable")).not.toBeInTheDocument();
  });

  it("sets a new chat's model with /model, by name", async () => {
    const api = fakeApi();
    twoEngines(api);
    const { user } = await newChat(api);

    await user.type(screen.getByLabelText("Message"), "/model haiku 4.5{Enter}");

    await reads(/^Model: Haiku 4.5, Thinking: not available,/);
  });

  it("lists only the open chat's own engine", async () => {
    const api = fakeApi();
    twoEngines(api);
    const { user } = await openChat(session({ provider: "codex", model: null }), api);

    const sheet = await openModels(user);

    expect(within(sheet).queryByRole("group", { name: "Claude" })).not.toBeInTheDocument();
    await user.click(within(sheet).getByRole("radio", { name: /^GPT-5.5 mini/ }));
    expect(api.updateSession).toHaveBeenCalledWith("s1", { model: "gpt-5.5-mini" });
  });
});

describe("thinking selector", () => {
  it("shows only the levels of the chat's model", async () => {
    const { user } = await openChat(session({ model: "claude-opus-4-6", effort: "high" }));

    const levels = await optionGroup(user, "Thinking");

    expect(
      within(levels)
        .getAllByRole("radio")
        .map((level) => level.ariaLabel),
    ).toEqual(["Low", "Medium", "High", "Max"]);
  });

  it("shows every level, Extra high and Max included, for a model the list lacks", async () => {
    const { user } = await openChat(session({ model: "claude-next", effort: null }));

    const levels = await optionGroup(user, "Thinking");

    expect(
      within(levels)
        .getAllByRole("radio")
        .map((level) => level.ariaLabel),
    ).toEqual(["Low", "Medium", "High", "Extra high", "Max"]);
  });

  it("names a mode this app does not know yet as the Mac sends it", async () => {
    const chat = session({ model: "opus", permission_mode: "dontAsk" as never });
    await openChat(chat);

    await reads(/, Permission mode: dontAsk$/);
  });

  it("is not available for Haiku", async () => {
    const { user } = await openChat(session({ model: "haiku", effort: null }));

    await reads(/, Thinking: not available,/);
    const panel = await openOptions(user);
    expect(within(panel).getByText("Not available for this model")).toBeInTheDocument();
    expect(within(panel).queryByRole("radiogroup", { name: "Thinking" })).not.toBeInTheDocument();
  });

  it("applies a level to an open chat", async () => {
    const { user, api } = await openChat(session({ model: "opus", effort: "low" }));

    await pickOption(user, "Thinking", /^Max$/);

    expect(api.updateSession).toHaveBeenCalledWith("s1", { effort: "max" });
  });

  it("keeps the nearest level a newly chosen model takes", async () => {
    const api = fakeApi();
    api.agentDefaults.mockResolvedValue(agentDefaults({ model: "opus" }));
    const { user } = await newChat(api);

    await pickOption(user, "Thinking", /^Extra high$/);
    await pickModel(user, /^Opus 4.6/);
    await reads(/^Model: Opus 4.6, Thinking: High,/);
    await pickModel(user, /^Haiku/);
    await reads(/^Model: Haiku 4.5, Thinking: not available,/);
    await pickModel(user, /^Opus 5.5/);
    await closeOptions(user);
    await user.type(screen.getByLabelText("Message"), "Go{Enter}");

    expect(api.createSession).toHaveBeenCalledWith(
      expect.objectContaining({ model: "opus", effort: "medium" }),
    );
  });
});

describe("permission mode selector", () => {
  it("offers Auto for a model that takes it", async () => {
    const { user, api } = await openChat(session({ model: "opus", permission_mode: "default" }));

    const sheet = await optionGroup(user, "Permission mode");
    expect(radios(sheet)).toEqual([
      "AskAsks before edits and commands",
      "Accept editsEdits files without asking",
      "PlanReads and plans only",
      "BypassRuns everything without asking",
      "AutoClaude decides what needs asking",
    ]);
    await user.click(within(sheet).getByRole("radio", { name: /^Auto/ }));

    expect(api.updateSession).toHaveBeenCalledWith("s1", { permission_mode: "auto" });
    await reads(/, Permission mode: Auto$/);
  });

  it("leaves Auto out for a model that does not take it", async () => {
    const { user } = await openChat(session({ model: "haiku" }));

    expect(radios(await optionGroup(user, "Permission mode"))).not.toContain(
      "AutoClaude decides what needs asking",
    );
  });

  it("follows the model a new chat will use", async () => {
    const api = fakeApi();
    api.agentDefaults.mockResolvedValue(agentDefaults({ model: "haiku" }));
    const { user } = await newChat(api);
    const modes = async () => radios(await optionGroup(user, "Permission mode"));

    expect(await modes()).toHaveLength(4);
    await pickModel(user, /^Opus 5.5/);
    expect(await modes()).toHaveLength(5);
    await pickOption(user, "Permission mode", /^Auto/);
    await reads(/, Permission mode: Auto$/);
    await pickModel(user, /^Haiku/);
    // Haiku does not take Auto: the new chat goes back to the agent default's mode.
    await reads(/, Permission mode: Ask$/);
    await pickOption(user, "Permission mode", /^Plan/);
    await reads(/, Permission mode: Plan$/);
  });
});
