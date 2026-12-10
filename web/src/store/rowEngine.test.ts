import { describe, expect, it } from "vitest";
import { localList, localModel } from "../test/accounts.ts";
import {
  claudeChat,
  claudeProvider,
  codexProvider,
  modelList,
  models,
  session,
} from "../test/fixtures.ts";
import { NO_LOCAL } from "./local.ts";
import { outsideEngine, sessionEngine, shortLocalName } from "./rowEngine.ts";
import { initialState, type State } from "./state.ts";

const state: State = {
  ...initialState,
  providers: [claudeProvider(), codexProvider()],
  modelLists: { claude: modelList({ default_model: "opus" }) },
  local: { ...NO_LOCAL, list: localList([localModel({ id: "lm-qwen", name: "Qwen3 Coder 30B" })]) },
};

describe("what a chat row says it runs on", () => {
  it("names the engine and the model, or the model as it is while its list is not loaded", () => {
    expect(sessionEngine(state, session({ model: "opus" }))).toEqual({
      provider: "claude",
      label: "Claude Code, Opus 5.5",
      short: null,
    });
    // A chat without a model of its own runs its engine's default.
    expect(sessionEngine(state, session()).label).toBe("Claude Code, Opus 5.5");
    const codex = session({ provider: "codex", model: "gpt-5.5" });
    expect(sessionEngine(state, codex).label).toBe("Codex, gpt-5.5");
    expect(sessionEngine(state, session({ provider: "codex" })).label).toBe("Codex");
  });

  it("shortens a local model's name to five letters, on any engine", () => {
    expect(["Qwen3 Coder", "Llama", "Phi", "Qwen 3"].map(shortLocalName)).toEqual([
      "Qwen3..",
      "Llama",
      "Phi",
      "Qwen..",
    ]);
    const local = session({ provider: "codex", model: "local:lm-qwen" });
    expect(sessionEngine(state, local)).toEqual({
      provider: "codex",
      label: "Qwen3 Coder 30B",
      short: "Qwen3..",
    });
  });

  it("never shows a removed local model's id", () => {
    const removed = session({ model: "local:lm-gone" });
    expect(sessionEngine(state, removed)).toMatchObject({ label: "Local", short: "Local" });
    expect(sessionEngine(initialState, removed)).toMatchObject({ label: "Local", short: "Local" });
  });

  it("shortens an engine's own model on the user's server", () => {
    const [base] = models();
    if (base === undefined) throw new Error("no model");
    const own = { ...base, value: "ollama/glm", display_name: "GLM 4.7 Flash", local: true };
    const opencode = { ...state, modelLists: { opencode: modelList({ models: [own] }) } };
    const chat = session({ provider: "opencode", model: "ollama/glm" });
    expect(sessionEngine(opencode, chat)).toMatchObject({
      label: "GLM 4.7 Flash",
      short: "GLM 4..",
    });
  });

  it("names only the engine of a chat Nest did not start", () => {
    expect(outsideEngine(claudeChat({ engine: "codex" }))).toEqual({
      provider: "codex",
      label: "Codex",
      short: null,
    });
    expect(outsideEngine(claudeChat()).label).toBe("Claude Code");
  });
});
