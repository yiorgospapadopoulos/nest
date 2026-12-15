// B174: on the desktop each saved server heads its models, with Refresh models, Show models
// and Remove, and the add sheet starts with nothing chosen.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeAll, describe, expect, it } from "vitest";
import type { LocalModelList } from "../../../api/types.ts";
import {
  checkResult,
  foundModel,
  foundModels,
  localList,
  localModel,
} from "../../../test/accounts.ts";
import { fakeApi } from "../../../test/fakeApi.ts";
import { socketFactory } from "../../../test/fakeSocket.ts";
import { memoryStorage } from "../../../test/render.tsx";
import { browserBridge } from "../../bridge.ts";
import { DesktopApp } from "../../DesktopApp.tsx";
import { SettingsView } from "../../screens.ts";

beforeAll(SettingsView.preload);

beforeAll(() => {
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

const ADDRESS = "workbench.local:9000/llm";

async function openAccounts(list: LocalModelList) {
  const api = fakeApi();
  api.localModels.mockResolvedValue(list);
  const storage = memoryStorage();
  render(
    <DesktopApp
      bridge={browserBridge({ search: "" }, null)}
      api={api}
      connect={socketFactory().connect}
      location={{ protocol: "http:", host: "127.0.0.1:41053" }}
      storage={() => storage}
    />,
  );
  const settings = await screen.findByRole("button", { name: "Settings" }, { timeout: 10_000 });
  fireEvent.click(settings);
  const pages = screen.getByRole("navigation", { name: "Settings pages" });
  fireEvent.click(within(pages).getByRole("button", { name: "Accounts" }));
  await screen.findByText("Local models");
  return api;
}

// Each test draws the whole app, which alone can take seconds on a busy machine.
describe("local model servers on the desktop", { timeout: 20_000 }, () => {
  it("heads a server's models with the server, refreshes it and removes it", async () => {
    const api = await openAccounts(
      localList([
        localModel({ server_id: "wb", address: ADDRESS, app: null, loaded: true, has_key: true }),
        localModel({
          id: "ol",
          server_id: "ollama",
          app: "Ollama",
          name: "devstral",
          running: false,
        }),
      ]),
    );

    expect(await screen.findByText("Running")).toBeVisible();
    // A server that is down cannot be read again; its app can be started.
    expect(screen.getByRole("button", { name: "Start Ollama" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Actions for Ollama" }));
    expect(await screen.findByRole("menuitem", { name: "Refresh models" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    fireEvent.keyDown(window, { key: "Escape" });

    fireEvent.click(screen.getByRole("button", { name: `Actions for ${ADDRESS}` }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Refresh models" }));
    expect(api.refreshLocalServer).toHaveBeenCalledWith("wb");

    fireEvent.click(screen.getByRole("button", { name: `Actions for ${ADDRESS}` }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Remove" }));
    const confirm = await screen.findByRole("alertdialog", { name: `Remove ${ADDRESS}?` });
    expect(confirm).toHaveTextContent("Its model goes with it. Its saved key is deleted.");
    fireEvent.click(within(confirm).getByRole("button", { name: "Remove" }));
    expect(api.removeLocalServer).toHaveBeenCalledWith("wb");
  });

  it("opens the sheet on a saved server's models, with nothing chosen until the user chooses", async () => {
    const api = await openAccounts(
      localList([localModel({ server_id: "wb", address: ADDRESS, app: null })]),
    );
    api.checkLocalServer.mockResolvedValue(
      checkResult({
        server: { address: ADDRESS, app: null, messages: true, responses: false, chat: false },
        models: [
          foundModel({ address: ADDRESS, model: "qwen3-coder-30b", added: true }),
          foundModel({ address: ADDRESS, model: "gemma", name: "gemma-3-27b" }),
          foundModel({ address: ADDRESS, model: "gpt", name: "gpt-oss-20b" }),
        ],
        others: [{ address: ADDRESS, model: "sd", name: "sd-turbo", kind: "image" }],
      }),
    );
    api.findLocalModels.mockResolvedValue(foundModels());

    fireEvent.click(await screen.findByRole("button", { name: `Actions for ${ADDRESS}` }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Show models" }));
    const sheet = await screen.findByRole("dialog", { name: "Add local model" });

    expect(api.checkLocalServer).toHaveBeenCalledWith(ADDRESS, null);
    expect(
      await within(sheet).findByText(
        `A server answered at ${ADDRESS} with 4 models. Chats on it run on Claude Code.`,
      ),
    ).toBeVisible();
    const tick = (name: string) => within(sheet).getByRole("checkbox", { name: `Add ${name}` });
    expect(tick("gemma-3-27b")).not.toBeChecked();
    expect(tick("gpt-oss-20b")).not.toBeChecked();
    expect(within(sheet).getByText("Image")).toBeVisible();
    expect(within(sheet).queryByRole("checkbox", { name: /sd-turbo/ })).toBeNull();

    fireEvent.change(within(sheet).getByRole("searchbox", { name: "Search 4 models" }), {
      target: { value: "gemma" },
    });
    expect(within(sheet).queryByRole("checkbox", { name: "Add gpt-oss-20b" })).toBeNull();
    fireEvent.click(within(sheet).getByRole("button", { name: "All" }));
    fireEvent.click(within(sheet).getByRole("button", { name: "Add 1 model" }));

    expect(api.addLocalModels).toHaveBeenCalledWith(ADDRESS, null, ["gemma"]);
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Add local model" })).toBeNull();
    });
  });
});
