import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";
import type { SetupCheck } from "../../api/types.ts";
import {
  engineAccount,
  foundModel,
  foundModels,
  localList,
  localModel,
} from "../../test/accounts.ts";
import { fakeApi } from "../../test/fakeApi.ts";
import { socketFactory } from "../../test/fakeSocket.ts";
import { acpProvider, claudeProvider, device, engineUpdates } from "../../test/fixtures.ts";
import { defined } from "../../test/defined.ts";
import { memoryStorage } from "../../test/render.tsx";
import { browserBridge, type Bridge } from "../bridge.ts";
import { DesktopApp } from "../DesktopApp.tsx";
import { PAIRED_POLL_MS } from "./pages.tsx";
import { NOTIFIED_KEY } from "./useNotified.ts";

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
  Element.prototype.scrollIntoView = () => undefined;
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, value: 1200 });
  Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, value: 800 });
});

const check = (id: string, overrides: Partial<SetupCheck> = {}): SetupCheck => ({
  id,
  title: id,
  state: "missing",
  message: "",
  detail: null,
  fix: null,
  importance: "recommended",
  stage: null,
  rank: 1,
  ...overrides,
});

function renderGuide(api = fakeApi(), bridge: Partial<Bridge> = {}) {
  const storage = memoryStorage();
  render(
    <DesktopApp
      bridge={{ ...browserBridge({ search: "" }, null), ...bridge }}
      api={api}
      connect={socketFactory().connect}
      location={{ protocol: "http:", host: "127.0.0.1:41053" }}
      storage={() => storage}
    />,
  );
  return { api, user: userEvent.setup() };
}

function firstRun(checks: SetupCheck[]) {
  const api = fakeApi();
  api.setup.mockResolvedValue({ first_run: true, local_only: false });
  api.setupChecks.mockResolvedValue({ checks });
  return api;
}

describe("the setup guide on a new install", () => {
  it("holds at the engine step, with no way past it, until an engine is signed in", async () => {
    const api = firstRun([check("engine")]);
    const { user } = renderGuide(api);
    await screen.findByRole("heading", { name: "Sign in to an engine" });

    expect(screen.queryByRole("button", { name: "Skip" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();

    const rail = screen.getByRole("navigation", { name: "Set up Nest" });
    await user.click(within(rail).getByRole("button", { name: /First chat/ }));

    expect(screen.getByRole("button", { name: "Finish" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Open a chat" })).toBeDisabled();
    expect(api.finishSetup).not.toHaveBeenCalled();
  });

  it("opens the other engines in the step itself, and one ready there lets it go on", async () => {
    const api = firstRun([check("engine")]);
    const opencode = acpProvider({ signed_in: false });
    api.providers.mockResolvedValue({ providers: [claudeProvider(), opencode] });
    const { user } = renderGuide(api);
    await screen.findByRole("heading", { name: "Sign in to an engine" });
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();

    await user.click(await screen.findByRole("button", { name: /Show/ }));
    const more = screen.getByRole("group", { name: "Other engines" });
    expect(within(more).getByRole("button", { name: "Copy sign-in command" })).toBeVisible();
    expect(screen.getByRole("heading", { name: "Sign in to an engine" })).toBeInTheDocument();

    // Signed in from its terminal: the engines are asked again on the way back.
    api.providers.mockResolvedValue({
      providers: [claudeProvider(), { ...opencode, signed_in: true }],
    });
    window.dispatchEvent(new Event("focus"));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled();
    });
  });

  it("adds a local model from the guide with Settings' own sheet, then re-reads the checks", async () => {
    const api = firstRun([check("engine")]);
    api.findLocalModels.mockResolvedValue(foundModels({ running: [foundModel()] }));
    const { user } = renderGuide(api);
    await screen.findByRole("heading", { name: "Sign in to an engine" });
    // The choice never said what it did while Claude stayed ticked (B174).
    expect(screen.queryByRole("button", { name: /only/ })).toBeNull();
    api.setupChecks.mockResolvedValue({ checks: [check("engine", { state: "ok" })] });
    api.localModels.mockResolvedValue(localList([localModel()]));

    await user.click(screen.getByRole("button", { name: "Add local model" }));
    const sheet = screen.getByRole("dialog", { name: "Add local model" });
    await user.click(await within(sheet).findByRole("checkbox", { name: "Add qwen3-coder-30b" }));
    await user.click(within(sheet).getByRole("button", { name: "Add 1 model" }));

    expect(api.addLocalModels).toHaveBeenCalledWith("localhost:1234", null, ["qwen3-coder-30b"]);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled();
    });
    expect(screen.queryByRole("dialog", { name: "Add local model" })).toBeNull();
    expect(screen.getByRole("heading", { name: "Sign in to an engine" })).toBeInTheDocument();
  });

  it("marks a skipped step, and Finish ends it for good", async () => {
    const api = firstRun([
      check("engine", { state: "ok" }),
      check("git", { message: "git is missing." }),
      check("first_chat"),
    ]);
    const { user } = renderGuide(api);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled();
    });
    await user.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByText("git is missing.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Skip" }));

    const rail = screen.getByRole("navigation", { name: "Set up Nest" });
    expect(within(rail).getByRole("button", { name: /Skipped\s*git/ })).toBeInTheDocument();

    await user.click(within(rail).getByRole("button", { name: /First chat/ }));
    await user.click(screen.getByRole("button", { name: "Finish" }));

    expect(api.finishSetup).toHaveBeenCalledOnce();
    expect(await screen.findByRole("button", { name: "Settings" })).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Set up Nest" })).not.toBeInTheDocument();
  });

  it("opens the first chat on the cheapest model of the engine signed in", async () => {
    const api = firstRun([check("engine", { state: "ok" })]);
    api.accounts.mockResolvedValue({ accounts: [engineAccount()] });
    const { user } = renderGuide(api);
    const rail = await screen.findByRole("navigation", { name: "Set up Nest" });
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled();
    });
    await user.click(within(rail).getByRole("button", { name: /First chat/ }));
    await user.click(screen.getByRole("button", { name: "Open a chat" }));

    expect(api.finishSetup).toHaveBeenCalledOnce();
    await user.type(await screen.findByRole("textbox", { name: "Message" }), "Hello{Enter}");
    await waitFor(() => {
      expect(api.createSession).toHaveBeenCalled();
    });
    expect(api.createSession.mock.calls[0]?.[0]).toMatchObject({
      repo: "general",
      provider: "claude",
      model: "haiku",
    });
  });
});

// Regression (B130, fix 28): at first start the projects showed for a moment before the
// guide, until the daemon said it was a first run.
describe("the window at first start", () => {
  it("stays blank until it knows, and never shows the projects before the guide", async () => {
    const api = firstRun([check("engine")]);
    let answer: (setup: { first_run: boolean; local_only: boolean }) => void = () => undefined;
    api.setup.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    renderGuide(api);
    await waitFor(() => {
      expect(api.setup).toHaveBeenCalled();
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByRole("button", { name: "Settings" })).not.toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Set up Nest" })).not.toBeInTheDocument();

    answer({ first_run: true, local_only: false });
    expect(await screen.findByRole("navigation", { name: "Set up Nest" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Settings" })).not.toBeInTheDocument();
  });
});

describe("the guide's steps", () => {
  it("names GitHub's link Download", async () => {
    const api = firstRun([
      check("engine", { state: "ok" }),
      check("github", { fix: { kind: "link", value: "https://cli.github.com" } }),
    ]);
    const { user } = renderGuide(api);
    const rail = await screen.findByRole("navigation", { name: "Set up Nest" });
    await user.click(within(rail).getByRole("button", { name: /GitHub/ }));
    expect(await screen.findByRole("button", { name: "Download" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open" })).not.toBeInTheDocument();
  });

  it("shows each way a notification arrives as a switch in its real state", async () => {
    const api = firstRun([check("engine", { state: "ok" })]);
    api.pushStatus.mockResolvedValue({ devices: 1 });
    const { user } = renderGuide(api, { notificationServer: () => Promise.resolve(null) });
    const rail = await screen.findByRole("navigation", { name: "Set up Nest" });
    await user.click(within(rail).getByRole("button", { name: /Notifications/ }));

    expect(await screen.findByText("No notification service answers.")).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: "This computer's notifications" })).not.toBeChecked();
    await waitFor(() => {
      expect(screen.getByRole("switch", { name: "Phone notifications" })).toBeChecked();
    });
    // ntfy is in Settings only (B130).
    expect(screen.queryByRole("switch", { name: "Send to ntfy" })).not.toBeInTheDocument();
    // The phone's tab is Settings (B170).
    expect(
      screen.getByText("Turn on in Settings > Notifications on the phone"),
    ).toBeInTheDocument();
  });

  it("says why sharing failed, and keeps the button to try again", async () => {
    // Regression: the first outside tester's Share did nothing and gave no reason (B170).
    const waiting = check("tailscale", { stage: "share", detail: "computer.tailnet.ts.net" });
    const api = firstRun([check("engine", { state: "ok" }), waiting]);
    const why = "Tailscale could not share Nest: Access denied: serve config denied";
    api.shareTailscale.mockResolvedValue({ ...waiting, message: why });
    const { user } = renderGuide(api);
    const rail = await screen.findByRole("navigation", { name: "Set up Nest" });
    await user.click(within(rail).getByRole("button", { name: /Tailscale/ }));

    await user.click(await screen.findByRole("button", { name: "Share with my devices" }));

    expect(await screen.findByText(why)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Share with my devices" })).toBeEnabled();
  });

  it("turns to paired by itself once the phone has paired", async () => {
    // Regression: the step kept showing the code until the window lost and got the focus.
    const shared = { stage: "pair", detail: "computer.tailnet.ts.net" };
    const api = firstRun([check("engine", { state: "ok" }), check("tailscale", shared)]);
    api.devices.mockResolvedValue([device({ id: "this", is_local: true })]);
    // The devices are asked every 2 s: the test moves the clock on instead of waiting.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    renderGuide(api);
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const rail = await screen.findByRole("navigation", { name: "Set up Nest" });
    await user.click(within(rail).getByRole("button", { name: /Tailscale/ }));
    expect(await screen.findByLabelText("Pairing code")).toBeInTheDocument();

    api.devices.mockResolvedValue([device({ id: "this", is_local: true }), device()]);
    api.setupChecks.mockResolvedValue({
      checks: [
        check("engine", { state: "ok" }),
        check("tailscale", { ...shared, state: "ok", stage: "done" }),
      ],
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(PAIRED_POLL_MS);
    });
    expect(await screen.findByText("Your phone is paired")).toBeInTheDocument();
    expect(screen.queryByLabelText("Pairing code")).not.toBeInTheDocument();
  });
});

describe("the setup guide after the Linux checks (B136)", () => {
  it("says where a sign-in goes on, as its window can open behind Nest", async () => {
    const api = firstRun([check("engine")]);
    const account = engineAccount({ signed_in: false, active: false });
    api.accounts.mockResolvedValue({ accounts: [account] });
    api.signInAccount.mockResolvedValue({ account, auth_url: null, login_command: null });
    const { user } = renderGuide(api);
    await screen.findByRole("heading", { name: "Sign in to an engine" });

    await user.click(defined((await screen.findAllByRole("button", { name: "Sign in" }))[0]));

    // Claude Code's own login runs in a terminal (B162).
    expect(await screen.findByText("Finish signing in in the terminal.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Sign in again" }));
    expect(api.signInAccount).toHaveBeenCalledTimes(2);
  });

  it("keeps a test notification's tick when the app starts again", async () => {
    localStorage.removeItem(NOTIFIED_KEY);
    const api = firstRun([check("engine", { state: "ok" })]);
    const { user } = renderGuide(api, { notify: () => Promise.resolve() });
    const rail = await screen.findByRole("navigation", { name: "Set up Nest" });
    await user.click(within(rail).getByRole("button", { name: /Notifications/ }));
    await user.click(screen.getByRole("button", { name: "Send a test notification" }));
    await screen.findByText("Sent");
    cleanup();

    renderGuide(firstRun([check("engine", { state: "ok" })]));
    const again = await screen.findByRole("navigation", { name: "Set up Nest" });
    const step = within(again).getByRole("button", { name: /Notifications/ });
    expect(within(step).getByRole("img", { name: "Done" })).toBeInTheDocument();
  });
});

describe("the app swap", () => {
  const FILE = { version: "0.2.0", path: "/data/daemon/0.2.0/app-file" };

  it("happens once a launch, however often the daemon says so", async () => {
    const api = fakeApi();
    api.updates.mockResolvedValue(engineUpdates({ app_file: FILE }));
    api.checkUpdates.mockResolvedValue(engineUpdates({ app_file: FILE }));
    const swapApp = vi.fn(() => Promise.resolve());
    renderGuide(api, { appVersion: () => Promise.resolve("0.1.0"), swapApp });
    await waitFor(() => {
      expect(swapApp).toHaveBeenCalledWith(FILE.path);
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(swapApp).toHaveBeenCalledOnce();
  });

  it("leaves an app of the daemon's version alone, and a dev build", async () => {
    const api = fakeApi();
    api.updates.mockResolvedValue(engineUpdates({ app_file: FILE }));
    api.checkUpdates.mockResolvedValue(engineUpdates({ app_file: FILE }));
    const appVersion = vi.fn(() => Promise.resolve<string | null>("0.2.0"));
    const swapApp = vi.fn(() => Promise.resolve());
    renderGuide(api, { appVersion, swapApp });
    await waitFor(() => {
      expect(appVersion).toHaveBeenCalled();
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(swapApp).not.toHaveBeenCalled();
  });
});
