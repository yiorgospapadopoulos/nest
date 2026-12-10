import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { LOCAL_MODELS_CHANGED } from "../../api/events.ts";
import type { LocalModel } from "../../api/types.ts";
import {
  checkResult,
  downloadedModel,
  foundModel,
  foundModels,
  localList,
  localModel,
  localServer,
} from "../../test/accounts.ts";
import { defined } from "../../test/defined.ts";
import { fakeApi } from "../../test/fakeApi.ts";
import { openSettings } from "../../test/settings.ts";

function withModels(models: LocalModel[]) {
  const api = fakeApi();
  api.localModels.mockResolvedValue(localList(models));
  return api;
}

const OLLAMA = { server_id: "ollama", address: "localhost:11434", app: "Ollama" };

const local = () => screen.getByRole("region", { name: "Local models" });
const row = (name: RegExp) => within(local()).getByRole("button", { name });

async function openSheet(api: ReturnType<typeof fakeApi>) {
  const opened = await openSettings("Accounts", { api });
  await opened.user.click(await screen.findByRole("button", { name: "Add local model" }));
  return { ...opened, sheet: screen.getByRole("dialog", { name: "Add local model" }) };
}

describe("local models in Accounts (B106, B174)", () => {
  it("heads each server's models with the server, and tells answering from loaded", async () => {
    await openSettings("Accounts", {
      api: withModels([
        localModel({ loaded: true }),
        localModel({ id: "lm-4b", name: "qwen3-4b", context: 32768, tools: "weak" }),
        localModel({
          id: "lm-120b",
          name: "gpt-oss-120b",
          loaded: false,
          memory_warning: "Needs about 65 GB of this Mac's 24 GB",
        }),
        localModel({ ...OLLAMA, id: "ol-dev", name: "devstral-small-2", running: false }),
      ]),
    });

    await within(await screen.findByRole("region", { name: "Local models" })).findByText(
      "qwen3-4b",
    );
    expect(row(/localhost:1234/)).toHaveTextContent("LM Studio");
    expect(row(/localhost:1234/)).toHaveTextContent("3 of 14 models added");
    expect(row(/localhost:1234/)).toHaveTextContent("Answers");
    expect(row(/localhost:11434/)).toHaveTextContent("Server not running");
    // A model says what the server cannot: its context, and whether it is loaded.
    expect(row(/qwen3-coder-30b/)).toHaveTextContent("64k context");
    expect(row(/qwen3-coder-30b/)).toHaveTextContent("Loaded");
    expect(row(/qwen3-coder-30b/)).not.toHaveTextContent("localhost");
    expect(row(/qwen3-4b/)).toHaveTextContent("Weak at tools");
    expect(row(/gpt-oss-120b/)).toHaveTextContent("Not loaded");
    expect(row(/gpt-oss-120b/)).toHaveTextContent("Needs about 65 GB of this Mac's 24 GB");
    expect(row(/devstral-small-2/)).not.toHaveTextContent(/Loaded|not running/);
    expect(row(/Tools for local models from:/)).toHaveTextContent("Claude Code");
  });

  it("removes a model after a confirmation, starts its server's app and follows local_models.changed", async () => {
    const api = withModels([localModel({ ...OLLAMA, running: false })]);
    const { user, push } = await openSettings("Accounts", { api });

    await user.click(
      await within(await screen.findByRole("region", { name: "Local models" })).findByRole(
        "button",
        { name: /localhost:11434/ },
      ),
    );
    await user.click(screen.getByRole("menuitem", { name: "Start Ollama" }));
    expect(api.startLocalServer).toHaveBeenCalledWith("ollama");

    await user.click(row(/qwen3-coder-30b/));
    await user.click(screen.getByRole("menuitem", { name: "Remove" }));
    const confirm = screen.getByRole("alertdialog", { name: "Remove qwen3-coder-30b?" });
    await user.click(within(confirm).getByRole("button", { name: "Cancel" }));
    expect(api.removeLocalModel).not.toHaveBeenCalled();
    await user.click(row(/qwen3-coder-30b/));
    await user.click(screen.getByRole("menuitem", { name: "Remove" }));
    await user.click(
      within(screen.getByRole("alertdialog")).getByRole("button", { name: "Remove" }),
    );
    expect(api.removeLocalModel).toHaveBeenCalledWith("lm-qwen");

    // Its server stays, with none of its models added.
    api.localModels.mockResolvedValue(
      localList([], { servers: [localServer({ ...OLLAMA, id: "ollama", added: 0 })] }),
    );
    push({ type: LOCAL_MODELS_CHANGED, payload: {} });
    await waitFor(() => {
      expect(within(local()).queryByText("qwen3-coder-30b")).toBeNull();
    });
    expect(row(/localhost:11434/)).toHaveTextContent("0 of 14 models added");
  });

  it("refreshes a server's models, and removes it with its models after a confirmation", async () => {
    const api = withModels([localModel({ has_key: true })]);
    const { user } = await openSettings("Accounts", { api });

    await user.click(
      await within(await screen.findByRole("region", { name: "Local models" })).findByRole(
        "button",
        { name: /localhost:1234/ },
      ),
    );
    await user.click(screen.getByRole("menuitem", { name: "Refresh models" }));
    expect(api.refreshLocalServer).toHaveBeenCalledWith("lmstudio");

    await user.click(row(/localhost:1234/));
    await user.click(screen.getByRole("menuitem", { name: "Remove" }));
    const confirm = screen.getByRole("alertdialog", { name: "Remove LM Studio?" });
    expect(confirm).toHaveTextContent("Its model goes with it. Its saved key is deleted.");
    expect(api.removeLocalServer).not.toHaveBeenCalled();
    await user.click(within(confirm).getByRole("button", { name: "Remove" }));
    expect(api.removeLocalServer).toHaveBeenCalledWith("lmstudio");
  });

  it("changes the engine local chats run on", async () => {
    const api = withModels([localModel()]);
    const { user } = await openSettings("Accounts", { api });

    await user.click(await screen.findByRole("button", { name: /Tools for local models from:/ }));
    await user.click(screen.getByRole("menuitemradio", { name: "Codex" }));

    expect(api.setLocalEngine).toHaveBeenCalledWith("codex");
  });
});

describe("add local model (B106, B174)", () => {
  it("starts with nothing ticked, and All, None and the search choose among what shows", async () => {
    const api = withModels([]);
    api.findLocalModels.mockResolvedValue(
      foundModels({
        running: [
          foundModel({ loaded: true }),
          foundModel({ model: "gpt-oss-20b", name: "gpt-oss-20b", context: 131072 }),
          foundModel({ model: "qwen3-4b", name: "qwen3-4b", tools: "weak" }),
          foundModel({ model: "old", name: "old-model", added: true }),
        ],
        others: [
          {
            address: "localhost:1234",
            model: "whisper-large-v3",
            name: "whisper-large-v3",
            kind: "audio",
          },
        ],
      }),
    );
    const { user, sheet } = await openSheet(api);
    const tick = (name: string) => within(sheet).getByRole("checkbox", { name: `Add ${name}` });

    // The first outside tester found 26 of 36 models ticked for him.
    expect(
      await within(sheet).findByRole("checkbox", { name: "Add qwen3-coder-30b" }),
    ).not.toBeChecked();
    expect(tick("gpt-oss-20b")).not.toBeChecked();
    expect(tick("qwen3-4b")).not.toBeChecked();
    expect(tick("old-model")).toBeChecked();
    expect(tick("old-model")).toBeDisabled();
    expect(within(sheet).getByRole("button", { name: "Add models" })).toBeDisabled();
    expect(
      within(sheet).getByText("LM Studio · localhost:1234 · 64k context · loaded"),
    ).toBeVisible();
    expect(within(sheet).getByText(/^Good at tools: the server does not rule/)).toBeVisible();
    // A model that cannot chat shows with its kind and cannot be ticked.
    expect(within(sheet).getByText("whisper-large-v3")).toBeVisible();
    expect(within(sheet).getByText("Audio")).toBeVisible();
    expect(within(sheet).queryByRole("checkbox", { name: /whisper/ })).toBeNull();

    const search = within(sheet).getByRole("searchbox", { name: "Search 5 models" });
    await user.type(search, "QWEN");
    expect(within(sheet).queryByRole("checkbox", { name: "Add gpt-oss-20b" })).toBeNull();
    expect(within(sheet).queryByText("whisper-large-v3")).toBeNull();
    await user.click(within(sheet).getByRole("button", { name: "All" }));
    await user.clear(search);
    expect(tick("qwen3-coder-30b")).toBeChecked();
    expect(tick("qwen3-4b")).toBeChecked();
    expect(tick("gpt-oss-20b")).not.toBeChecked();

    await user.click(tick("gpt-oss-20b"));
    await user.type(search, "4b");
    await user.click(within(sheet).getByRole("button", { name: "None" }));
    await user.clear(search);
    expect(tick("qwen3-4b")).not.toBeChecked();
    await user.click(within(sheet).getByRole("button", { name: "Add 2 models" }));

    expect(api.addLocalModels).toHaveBeenCalledWith("localhost:1234", null, [
      "qwen3-coder-30b",
      "gpt-oss-20b",
    ]);
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Add local model" })).toBeNull();
    });
  });

  it("says where it looked when nothing runs, leads to Enter address and starts a downloaded model's app", async () => {
    const api = withModels([]);
    api.findLocalModels.mockResolvedValue(foundModels({ downloaded: [downloadedModel()] }));
    const { user, sheet } = await openSheet(api);

    expect(
      await within(sheet).findByText(
        /None found on the usual ports: 1234, 11434, 8080, 9931, 8000 and 5001\. For another port/,
      ),
    ).toBeVisible();
    expect(within(sheet).getByText("Ollama models folder · start Ollama to use it")).toBeVisible();
    await user.click(within(sheet).getByRole("button", { name: "Start Ollama" }));
    expect(api.startLocalServer).toHaveBeenCalledWith("ollama");
    await waitFor(() => {
      expect(api.findLocalModels).toHaveBeenCalledTimes(2);
    });

    // The tab, and the link in the sentence.
    const [, link] = within(sheet).getAllByRole("button", { name: "Enter address" });
    await user.click(defined(link));
    expect(within(sheet).getByLabelText("Where the model provider runs")).toBeVisible();
    expect(
      within(sheet).getByText(
        "The server's address. A path is kept, and a pasted /v1 or /v1/models is fine.",
      ),
    ).toBeVisible();
  });

  it("shows a saved server Find does not look for, and its models with its own key", async () => {
    const address = "workbench.local:9000/llm";
    const saved = localServer({ id: "wb", address, app: null, has_key: true, served: 8 });
    const api = fakeApi();
    api.localModels.mockResolvedValue(localList([], { servers: [saved] }));
    api.findLocalModels.mockResolvedValue(
      foundModels({
        saved: [
          saved,
          localServer({ id: "down", address: "localhost:13305/api", app: null, running: false }),
        ],
      }),
    );
    api.checkLocalServer.mockResolvedValue(
      checkResult({
        server: { address, app: null, messages: true, responses: true, chat: true },
        models: [foundModel({ address, app: null, model: "q", name: "Qwen3", loaded: true })],
      }),
    );
    const { user, sheet } = await openSheet(api);

    expect(await within(sheet).findByText("Not answering")).toBeVisible();
    expect(within(sheet).getByText("1 of 8 models added · key saved")).toBeVisible();
    expect(
      within(sheet).queryByRole("button", { name: "Show models of localhost:13305/api" }),
    ).toBeNull();
    await user.click(within(sheet).getByRole("button", { name: `Show models of ${address}` }));

    expect(api.checkLocalServer).toHaveBeenCalledWith(address, null);
    expect(
      await within(sheet).findByText(
        `A server answered at ${address} with 1 model. Chats on it can run on Claude Code or Codex.`,
      ),
    ).toBeVisible();
    expect(within(sheet).getByLabelText("Where the model provider runs")).toHaveValue(address);
    expect(within(sheet).getByLabelText("Key, only if the server asks for one")).toHaveAttribute(
      "placeholder",
      "Saved",
    );
    // In one server's own list the rows leave the server out.
    expect(within(sheet).getByText("64k context · loaded")).toBeVisible();
    await user.click(within(sheet).getByRole("checkbox", { name: "Add Qwen3" }));
    await user.click(within(sheet).getByRole("button", { name: "Add 1 model" }));

    expect(api.addLocalModels).toHaveBeenCalledWith(address, null, ["q"]);
  });

  it("adds the models a server at an address serves, with its key", async () => {
    const api = withModels([]);
    const served = foundModel({
      address: "localhost:8080",
      app: null,
      model: "qwen",
      name: "Qwen3",
    });
    api.checkLocalServer.mockResolvedValue(checkResult({ models: [served] }));
    const { user, sheet } = await openSheet(api);
    await user.click(defined(within(sheet).getAllByRole("button", { name: "Enter address" })[0]));
    await user.type(
      within(sheet).getByLabelText("Where the model provider runs"),
      "localhost:8080/v1",
    );
    await user.type(within(sheet).getByLabelText("Key, only if the server asks for one"), "sk-1");
    await user.click(within(sheet).getByRole("button", { name: "Check" }));

    expect(api.checkLocalServer).toHaveBeenCalledWith("localhost:8080/v1", "sk-1");
    // The line names the address as Nest keeps it, not as it was pasted.
    expect(
      await within(sheet).findByText(
        "A server answered at localhost:8080 with 1 model. Chats on it can run on Claude Code or Codex.",
      ),
    ).toBeInTheDocument();
    expect(within(sheet).getByRole("checkbox", { name: "Add Qwen3" })).not.toBeChecked();
    await user.click(within(sheet).getByRole("checkbox", { name: "Add Qwen3" }));
    await user.click(within(sheet).getByRole("button", { name: "Add 1 model" }));

    expect(api.addLocalModels).toHaveBeenCalledWith("localhost:8080", "sk-1", ["qwen"]);
  });
});
