// B175: after an update the new version's notes show once over the window, and Settings >
// Features keeps every version's.
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, describe, expect, it } from "vitest";
import type { ReleaseNotes } from "../../api/types.ts";
import { fakeApi } from "../../test/fakeApi.ts";
import { socketFactory } from "../../test/fakeSocket.ts";
import { releaseNotes } from "../../test/fixtures.ts";
import { memoryStorage } from "../../test/render.tsx";
import { browserBridge } from "../bridge.ts";
import { DesktopApp } from "../DesktopApp.tsx";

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
});

/** A fake daemon that, like the real one, stops calling the notes news once they were seen. */
function daemonLike(start: ReleaseNotes) {
  const api = fakeApi();
  let notes = start;
  api.releaseNotes.mockImplementation(() => Promise.resolve(notes));
  api.markReleaseNotesSeen.mockImplementation((_version, place) => {
    notes =
      place === "note"
        ? { ...notes, after_update: null }
        : { ...notes, releases: notes.releases.map((release) => ({ ...release, new: false })) };
    return Promise.resolve(notes);
  });
  return api;
}

function updated(): ReleaseNotes {
  const notes = releaseNotes();
  return {
    releases: notes.releases.map((release, index) => ({ ...release, new: index === 0 })),
    after_update: "0.3.0",
  };
}

async function renderDesktop(api = fakeApi()) {
  const storage = memoryStorage();
  const sockets = socketFactory();
  render(
    <DesktopApp
      bridge={browserBridge({ search: "" }, null)}
      api={api}
      connect={sockets.connect}
      location={{ protocol: "http:", host: "127.0.0.1:8765" }}
      storage={() => storage}
    />,
  );
  await screen.findByRole("button", { name: "Settings" }, { timeout: 5000 });
  await waitFor(() => {
    expect(sockets.sockets).not.toHaveLength(0);
  });
  // Every connect reads the notes, as the one after the update's restart.
  const connect = () => {
    act(() => {
      sockets.last().open();
    });
  };
  connect();
  return { api, connect, user: userEvent.setup() };
}

const note = () => screen.findByRole("dialog", { name: "Nest 0.3.0 release notes" });

describe("the notes after an update", () => {
  it("show once over the window, and Done puts them away for good", async () => {
    const { api, connect, user } = await renderDesktop(daemonLike(updated()));

    const dialog = await note();
    expect(within(dialog).getByText("Pin a chat to the top of the list.")).toBeInTheDocument();
    expect(within(dialog).getByText(/^29 November/)).toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: "Done" }));

    expect(screen.queryByRole("dialog", { name: /release notes/ })).not.toBeInTheDocument();
    expect(api.markReleaseNotesSeen).toHaveBeenCalledWith("0.3.0", "note");
    // The next connect asks again, and the daemon no longer names them.
    connect();
    await waitFor(() => {
      expect(api.releaseNotes).toHaveBeenCalledTimes(2);
    });
    expect(screen.queryByRole("dialog", { name: /release notes/ })).not.toBeInTheDocument();
  });

  it("show nothing when this device has no update to tell of", async () => {
    const { api } = await renderDesktop();

    await waitFor(() => {
      expect(api.releaseNotes).toHaveBeenCalled();
    });
    expect(screen.queryByRole("dialog", { name: /release notes/ })).not.toBeInTheDocument();
  });

  it("open Settings on every version's notes from Earlier notes, the new one open once", async () => {
    const { api, user } = await renderDesktop(daemonLike(updated()));

    await user.click(within(await note()).getByRole("button", { name: "Earlier notes" }));

    const list = await screen.findByRole("region", { name: "Release notes" });
    // Before the areas, so the page opens on it.
    expect(
      list.compareDocumentPosition(screen.getByText(/^What makes Nest different/)) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).not.toBe(0);
    const newest = within(list).getByRole("button", { name: "Nest 0.3.0" });
    expect(newest).toHaveAttribute("aria-expanded", "true");
    expect(newest).toHaveTextContent("New");
    expect(within(list).getByText("The Board groups its cards by project.")).toBeInTheDocument();
    expect(within(list).getByRole("button", { name: "Nest 0.2.1" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    await waitFor(() => {
      expect(api.markReleaseNotesSeen).toHaveBeenCalledWith("0.3.0", "list");
    });
    // Still open and "New" while the page shows, though the daemon no longer says so.
    expect(newest).toHaveAttribute("aria-expanded", "true");
    expect(newest).toHaveTextContent("New");

    // It was looked at: the next visit finds it closed like the others.
    await user.click(screen.getByRole("button", { name: "Close settings" }));
    await user.click(screen.getByRole("button", { name: "Settings" }));
    await user.click(screen.getByRole("button", { name: "Features" }));
    const again = within(await screen.findByRole("region", { name: "Release notes" })).getByRole(
      "button",
      { name: "Nest 0.3.0" },
    );
    expect(again).toHaveAttribute("aria-expanded", "false");
    expect(again).not.toHaveTextContent("New");
  });
});
