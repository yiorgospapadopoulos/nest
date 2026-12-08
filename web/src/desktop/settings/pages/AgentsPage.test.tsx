import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeAll, describe, expect, it } from "vitest";
import { fakeApi } from "../../../test/fakeApi.ts";
import { socketFactory } from "../../../test/fakeSocket.ts";
import { memoryStorage } from "../../../test/render.tsx";
import { browserBridge } from "../../bridge.ts";
import { DesktopApp } from "../../DesktopApp.tsx";

beforeAll(() => {
  // jsdom has none; the workspace measures itself with one.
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

describe("Chats a chat can start (B177.8.1)", () => {
  it("shows the saved count and saves a change, keeping whether agents can push", async () => {
    const api = fakeApi();
    api.limitSettings.mockResolvedValue({ can_push: true, max_spawned_chats: 7 });
    const storage = memoryStorage();
    render(
      <DesktopApp
        bridge={browserBridge({ search: "" }, null)}
        api={api}
        connect={socketFactory().connect}
        location={{ protocol: "http:", host: "127.0.0.1:8765" }}
        storage={() => storage}
      />,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Settings" }));
    const pages = screen.getByRole("navigation", { name: "Settings pages" });
    fireEvent.click(within(pages).getByRole("button", { name: "Agents" }));

    fireEvent.click(await screen.findByRole("button", { name: "Chats a chat can start: 7" }));
    fireEvent.click(await screen.findByRole("menuitemcheckbox", { name: "Off" }));

    expect(api.saveLimitSettings).toHaveBeenLastCalledWith({
      can_push: true,
      max_spawned_chats: 0,
    });
    expect(
      await screen.findByRole("button", { name: "Chats a chat can start: Off" }),
    ).toBeInTheDocument();
  });
});
