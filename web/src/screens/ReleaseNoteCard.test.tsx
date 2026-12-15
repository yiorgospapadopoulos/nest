// B175: on the phone the notes of an update sit once at the top of the chat list.
import { act, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { fakeApi } from "../test/fakeApi.ts";
import { releaseNotes } from "../test/fixtures.ts";
import { renderApp } from "../test/render.tsx";
import { openSettings } from "../test/settings.ts";

describe("the notes after an update, on the phone", () => {
  it("show as a card over the chats until its cross is pressed", async () => {
    const api = fakeApi();
    api.releaseNotes.mockResolvedValue(releaseNotes({ after_update: "0.3.0" }));
    api.markReleaseNotesSeen.mockResolvedValue(releaseNotes());
    const { user, sockets } = await renderApp({ api });
    act(() => {
      sockets.last().open();
    });
    await user.click(screen.getByRole("tab", { name: "Chats" }));

    const card = await screen.findByRole("region", { name: "Nest 0.3.0 release notes" });
    expect(within(card).getByText("Pin a chat to the top of the list.")).toBeInTheDocument();

    await user.click(within(card).getByRole("button", { name: "Close release notes" }));

    expect(screen.queryByRole("region", { name: /release notes/ })).not.toBeInTheDocument();
    expect(api.markReleaseNotesSeen).toHaveBeenCalledWith("0.3.0", "note");
  });

  it("stay in About Nest, only the new version open and marked new", async () => {
    const api = fakeApi();
    const notes = releaseNotes();
    api.releaseNotes.mockResolvedValue({
      ...notes,
      releases: notes.releases.map((release, index) => ({ ...release, new: index === 0 })),
    });
    const { user, sockets } = await openSettings("about", { api });
    act(() => {
      sockets.last().open();
    });

    await user.click(await screen.findByRole("button", { name: "All versions" }));
    const list = await screen.findByRole("dialog", { name: "What's new" });
    const newest = within(list).getByRole("button", { name: "Nest 0.3.0" });
    expect(newest).toHaveTextContent("New");
    expect(within(list).getByText("Pin a chat to the top of the list.")).toBeInTheDocument();
    expect(within(list).queryByText("A chat reopens faster.")).not.toBeInTheDocument();
    await waitFor(() => {
      expect(api.markReleaseNotesSeen).toHaveBeenCalledWith("0.3.0", "list");
    });
  });
});
