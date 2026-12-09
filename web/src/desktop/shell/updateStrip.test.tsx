import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { StoreProvider } from "../../store/StoreProvider.tsx";
import { fakeApi } from "../../test/fakeApi.ts";
import { socketFactory } from "../../test/fakeSocket.ts";
import { engineUpdates } from "../../test/fixtures.ts";
import { browserBridge } from "../bridge.ts";
import { BridgeContext } from "../context.ts";
import { UpdateRailDot, UpdateStrip } from "./UpdateStrip.tsx";

const READY = engineUpdates({
  state: "ready",
  engines: [{ id: "claude", name: "Claude Code", current: "2.1.317", new: "2.1.318" }],
});

function renderStrip(api = fakeApi(), bridge = browserBridge({ search: "" }, null)) {
  const sockets = socketFactory();
  render(
    <BridgeContext value={bridge}>
      <StoreProvider
        api={api}
        connect={sockets.connect}
        location={{ protocol: "http:", host: "127.0.0.1:41010" }}
      >
        <UpdateStrip />
        <UpdateRailDot />
      </StoreProvider>
    </BridgeContext>,
  );
  return { api, user: userEvent.setup() };
}

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe = vi.fn();
      disconnect = vi.fn();
    },
  );
});

describe("the left bar's update offer", () => {
  it("asks first when chats are mid-turn, and relaunches only once confirmed", async () => {
    const api = fakeApi();
    api.checkUpdates.mockResolvedValue(READY);
    const { user } = renderStrip(api);
    const relaunch = await screen.findByRole("button", { name: "Relaunch to update" });
    await user.click(screen.getByRole("button", { name: "What's updating" }));
    api.updates.mockResolvedValue({ ...READY, busy_chats: 1 });

    await user.click(relaunch);

    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent("1 chat is mid-turn");
    // The panel would cover the question.
    expect(screen.queryByRole("dialog", { name: "What's updating" })).not.toBeInTheDocument();
    expect(api.relaunchUpdate).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole("button", { name: "Relaunch" }));

    expect(api.relaunchUpdate).toHaveBeenCalledOnce();
    expect(await screen.findByRole("button", { name: "Relaunching..." })).toBeDisabled();
  });

  it("offers a new Nest with its notes, with no engine to update too", async () => {
    const api = fakeApi();
    api.checkUpdates.mockResolvedValue(
      engineUpdates({ state: "ready", app: { version: "0.2.0", notes: "Better setup." } }),
    );
    const { user } = renderStrip(api);
    await user.click(await screen.findByRole("button", { name: "What's updating" }));

    expect(screen.getByText("Nest 0.2.0")).toBeInTheDocument();
    expect(screen.getByText("Better setup.")).toBeInTheDocument();
  });

  it("lists the first changes and sends the rest to the version's release page", async () => {
    const api = fakeApi();
    const notes = ["One.", "Two.", "Three.", "Four.", "Five."];
    api.checkUpdates.mockResolvedValue(
      engineUpdates({ state: "ready", app: { version: "0.2.0", notes: notes.join("\n") } }),
    );
    const openExternal = vi.fn().mockResolvedValue(undefined);
    const bridge = { ...browserBridge({ search: "" }, null), openExternal };
    const { user } = renderStrip(api, bridge);
    await user.click(await screen.findByRole("button", { name: "What's updating" }));

    expect(screen.getAllByRole("listitem").map((note) => note.textContent)).toEqual(
      notes.slice(0, 4),
    );
    await user.click(screen.getByRole("button", { name: "Show more" }));
    expect(openExternal).toHaveBeenCalledWith(
      "https://github.com/yiorgospapadopoulos/nest/releases/tag/v0.2.0",
    );
  });

  it("has nothing more to show when every change fits", async () => {
    const api = fakeApi();
    api.checkUpdates.mockResolvedValue(
      engineUpdates({ state: "ready", app: { version: "0.2.0", notes: "1\n2\n3\n4" } }),
    );
    const { user } = renderStrip(api);
    await user.click(await screen.findByRole("button", { name: "What's updating" }));

    expect(screen.getAllByRole("listitem")).toHaveLength(4);
    expect(screen.queryByRole("button", { name: "Show more" })).not.toBeInTheDocument();
  });

  it("hides with Not now, dot included, without telling the daemon", async () => {
    const api = fakeApi();
    api.checkUpdates.mockResolvedValue(READY);
    const { user } = renderStrip(api);
    await user.click(await screen.findByRole("button", { name: "What's updating" }));
    await user.click(screen.getByRole("button", { name: "Not now" }));

    expect(screen.queryByRole("button", { name: "Relaunch to update" })).not.toBeInTheDocument();
    expect(screen.queryByTitle("Update available")).not.toBeInTheDocument();
    expect(api.dismissUpdateNotice).not.toHaveBeenCalled();
  });

  it("marks the squeezed bar", async () => {
    const api = fakeApi();
    api.checkUpdates.mockResolvedValue(READY);
    renderStrip(api);
    await waitFor(() => {
      expect(screen.getByTitle("Update available")).toBeInTheDocument();
    });
  });
});
