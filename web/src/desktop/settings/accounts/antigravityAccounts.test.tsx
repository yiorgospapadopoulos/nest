// B177.8.9: Antigravity's accounts work as Claude's and Codex's, in a section of their own; an
// account added there signs in with a command this app copies to run in a terminal.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { engineAccount } from "../../../test/accounts.ts";
import { fakeApi } from "../../../test/fakeApi.ts";
import { socketFactory } from "../../../test/fakeSocket.ts";
import { acpProvider, claudeProvider } from "../../../test/fixtures.ts";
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

const LOGIN = "antigravity login --profile ag-2";

describe("Antigravity's accounts", () => {
  it("add an account like Claude's and copy its sign-in command", async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const api = fakeApi();
    const first = engineAccount({ id: "ag-main", provider: "antigravity", title: "Antigravity" });
    api.accounts.mockResolvedValue({ accounts: [engineAccount(), first] });
    api.providers.mockResolvedValue({
      providers: [
        claudeProvider(),
        acpProvider({ name: "antigravity", display_name: "Antigravity", git_guard: false }),
      ],
    });
    const added = engineAccount({
      id: "ag-2",
      provider: "antigravity",
      title: "Antigravity 2",
      first: false,
      active: false,
      signed_in: false,
    });
    api.addAccount.mockResolvedValue({ account: added, auth_url: null, login_command: LOGIN });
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
    fireEvent.click(await screen.findByRole("button", { name: "Settings" }));
    const pages = screen.getByRole("navigation", { name: "Settings pages" });
    fireEvent.click(within(pages).getByRole("button", { name: "Accounts" }));

    const section = await screen.findByRole("region", { name: "Antigravity" });
    expect(
      within(section).getByRole("radiogroup", { name: "Antigravity account in use" }),
    ).toBeInTheDocument();
    // Not a row of Other engines any more.
    expect(screen.queryByRole("group", { name: "Other engines" })).toBeNull();

    fireEvent.click(within(section).getByRole("button", { name: "Add Antigravity account" }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(LOGIN);
    });
    expect(api.addAccount).toHaveBeenCalledWith("antigravity");
  });
});
