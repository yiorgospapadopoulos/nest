// The desktop rewind sheet when the daemon refuses a rewind for someone else's later edits
// that the preview did not show (B177.3.1): it warns, and restores only once confirmed.
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Restore, SharedRewindFile } from "../../api/types.ts";
import type { RestoreOutcome } from "../../screens/chat/rewind.ts";
import { StoreProvider } from "../../store/StoreProvider.tsx";
import { fakeApi } from "../../test/fakeApi.ts";
import { socketFactory } from "../../test/fakeSocket.ts";
import { memoryStorage } from "../../test/render.tsx";
import { RewindSheet } from "./RewindSheet.tsx";

const REFUSED: SharedRewindFile[] = [
  { path: "notes.md", others: [{ session_id: null, title: "You", kind: "you" }] },
];

describe("the desktop rewind sheet", () => {
  it("warns after a refusal and restores only once the user confirms", async () => {
    const api = fakeApi();
    api.rewindPreview.mockResolvedValue({
      can_rewind: true,
      files_changed: ["notes.md"],
      insertions: 1,
      deletions: 0,
      error: null,
    });
    const onRestore = vi
      .fn<(restore: Restore, confirmShared?: boolean) => Promise<RestoreOutcome>>()
      .mockResolvedValueOnce(REFUSED)
      .mockResolvedValueOnce(true);
    const onClose = vi.fn();
    const storage = memoryStorage();
    render(
      <StoreProvider
        api={api}
        connect={socketFactory().connect}
        storage={() => storage}
        location={{ protocol: "http:", host: "127.0.0.1:8765" }}
      >
        <RewindSheet
          sessionId="s1"
          event={3}
          purpose="rewind"
          onClose={onClose}
          onRestore={onRestore}
        />
      </StoreProvider>,
    );

    fireEvent.click(await screen.findByRole("radio", { name: "Restore code" }));
    fireEvent.click(screen.getByRole("button", { name: "Restore code" }));
    expect(onRestore).toHaveBeenLastCalledWith("code", false);

    expect(
      await screen.findByText("Restoring also undoes later edits by you:"),
    ).toBeInTheDocument();
    expect(screen.getByText("notes.md · you")).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    const restore = screen.getByRole("button", { name: "Restore code" });
    expect(restore).toBeDisabled();

    fireEvent.click(screen.getByRole("switch", { name: "Undo them too" }));
    fireEvent.click(restore);
    expect(onRestore).toHaveBeenLastCalledWith("code", true);
    await waitFor(() => {
      expect(onClose).toHaveBeenCalled();
    });
  });
});
