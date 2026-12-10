import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { Place } from "../../api/types.ts";
import { useStore } from "../../store/context.ts";
import { Markdown } from "../../ui/Markdown.tsx";
import { fakeApi } from "../../test/fakeApi.ts";
import { socketFactory } from "../../test/fakeSocket.ts";
import { memoryStorage } from "../../test/render.tsx";
import { StoreProvider } from "../../store/StoreProvider.tsx";
import { browserBridge, type Bridge } from "../bridge.ts";
import { BridgeContext } from "../context.ts";
import { FileLinks } from "./FileLinks.tsx";

function Toasts() {
  const { state } = useStore();
  return <p>{state.toast?.text}</p>;
}

const place = (path: string, opens: Place["opens"]): Place => ({
  path,
  opens,
  folder: opens === "folder",
  reveal: opens !== "copy",
});
const APP = "web/src/App.tsx";

function show(
  bridge: Bridge,
  found: Record<string, Place>,
  props: { folder: string | null; session?: string; claude?: string } = {
    folder: "/home/me/project",
    session: "s1",
  },
) {
  const api = fakeApi();
  api.places.mockResolvedValue({ places: found });
  api.namedFile.mockResolvedValue(new Blob(["const a = 1;\n"]));
  render(
    <StoreProvider api={api} connect={socketFactory().connect} storage={memoryStorage}>
      <BridgeContext value={bridge}>
        <FileLinks {...props}>
          <Markdown
            text={Object.keys(found)
              .map((path) => `\`${path}\``)
              .join(" and ")}
          />
        </FileLinks>
        <Toasts />
      </BridgeContext>
    </StoreProvider>,
  );
  return api;
}

function appBridge(base = "http://127.0.0.1:8765", more: Partial<Bridge> = {}) {
  const openTextFile = vi.fn<Bridge["openTextFile"]>(() => Promise.resolve());
  const openPath = vi.fn<Bridge["openPath"]>(() => Promise.resolve());
  const bridge: Bridge = {
    ...browserBridge({ search: "" }, null),
    native: true,
    daemon: () => Promise.resolve({ base, token: "t" }),
    openTextFile,
    openPath,
    ...more,
  };
  return { bridge, openTextFile, openPath };
}

const click = async (name: string) => {
  const link = await screen.findByRole("link", { name });
  act(() => {
    link.click();
  });
};

describe("what a chat names", () => {
  it("opens a file of the chat in the viewer, with the editor one click away", async () => {
    const { bridge, openTextFile } = appBridge();
    const api = show(bridge, { [APP]: place("/home/me/project/web/src/App.tsx", "viewer") });

    await click(APP);

    const sheet = await screen.findByRole("dialog", { name: "App.tsx" });
    expect(api.places).toHaveBeenCalledWith({ session: "s1" }, [APP]);
    expect(api.namedFile).toHaveBeenCalledWith("s1", "/home/me/project/web/src/App.tsx");
    expect(openTextFile).not.toHaveBeenCalled();
    within(sheet).getByRole("button", { name: "Open in editor" }).click();
    expect(openTextFile).toHaveBeenCalledWith(
      "/home/me/project/web/src/App.tsx",
      "/home/me/project",
    );
  });

  it("opens a folder, and only shows a file or an app from elsewhere in its folder", async () => {
    const { bridge, openPath, openTextFile } = appBridge();
    show(bridge, {
      "~/Pictures": place("/home/me/Pictures", "folder"),
      "~/run.command": place("/home/me/run.command", "reveal"),
      "~/Tool.app": place("/home/me/Tool.app", "reveal"),
    });

    await click("~/Pictures");
    await click("~/run.command");
    await click("~/Tool.app");

    expect(openPath.mock.calls).toEqual([
      ["/home/me/Pictures", false],
      ["/home/me/run.command", true],
      ["/home/me/Tool.app", true],
    ]);
    expect(openTextFile).not.toHaveBeenCalled();
  });

  it("offers Copy path and nothing else outside the home folder", async () => {
    const user = userEvent.setup();
    const { bridge, openPath } = appBridge();
    show(bridge, { "/etc/hosts": place("/etc/hosts", "copy") });

    await click("/etc/hosts");

    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Copy path"]);
    await user.click(screen.getByRole("menuitem", { name: "Copy path" }));
    expect(await navigator.clipboard.readText()).toBe("/etc/hosts");
    expect(openPath).not.toHaveBeenCalled();
  });

  it("offers Copy path alone when the daemon or the page is on another computer", async () => {
    for (const bridge of [
      appBridge("https://mini.example.ts.net").bridge,
      browserBridge({ search: "" }, null),
    ]) {
      show(bridge, { "~/Pictures": place("/home/me/Pictures", "folder") });
      await click("~/Pictures");
      expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
        "Copy path",
      ]);
      cleanup();
    }
  });

  it("opens a file of a chat Nest does not run in the editor, and says when it cannot", async () => {
    const openTextFile = vi.fn(() => Promise.reject(new Error("no")));
    const { bridge } = appBridge(undefined, { openTextFile });
    show(
      bridge,
      { [APP]: place("/home/me/project/web/src/App.tsx", "viewer") },
      {
        folder: "/home/me/project",
        claude: "c1",
      },
    );

    await click(APP);

    expect(openTextFile).toHaveBeenCalledWith(
      "/home/me/project/web/src/App.tsx",
      "/home/me/project",
    );
    expect(await screen.findByText("File not found")).toBeInTheDocument();
  });
});
