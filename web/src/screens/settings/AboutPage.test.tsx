import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../api/client.ts";
import { RESTART_POLL_MS, RESTART_POLLS } from "../../store/actions.ts";
import { page } from "../../store/page.ts";
import { fakeApi } from "../../test/fakeApi.ts";
import { openSettings } from "../../test/settings.ts";

const openAbout = (api = fakeApi()) => openSettings("about", { api });

describe("about page", () => {
  it("waits for the version, and shows none when the Mac does not say", async () => {
    const slow = fakeApi();
    slow.health.mockReturnValue(new Promise(() => undefined));
    const first = await openAbout(slow);
    expect(screen.getByText("...")).toBeInTheDocument();
    first.unmount();

    const api = fakeApi();
    api.health.mockRejectedValue(new ApiError(502, "Bad gateway"));
    await openAbout(api);
    await waitFor(() => {
      expect(api.health).toHaveBeenCalled();
    });
    expect(screen.getByText("...")).toBeInTheDocument();
    expect(screen.queryByText("Bad gateway")).not.toBeInTheDocument();
  });

  it("rebuilds the search index", async () => {
    const api = fakeApi();
    const { user } = await openAbout(api);

    await user.click(await screen.findByRole("button", { name: "Rebuild" }));

    expect(api.rebuildSearch).toHaveBeenCalled();
    expect(await screen.findByText("Rebuilding the search index")).toBeInTheDocument();
  });

  it("says so when rebuilding is refused", async () => {
    const api = fakeApi();
    api.rebuildSearch.mockRejectedValue(new ApiError(500, "index broke"));
    const { user } = await openAbout(api);

    await user.click(await screen.findByRole("button", { name: "Rebuild" }));

    expect(await screen.findByText("index broke")).toBeInTheDocument();
  });
});

describe("restart", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const restartButton = () => screen.getByRole("button", { name: /^Restart/ });

  /** The page once it showed the version, so later health checks are the restart's. */
  async function openNest(api: ReturnType<typeof fakeApi>) {
    const rendered = await openAbout(api);
    expect(await screen.findByText("0.1.0")).toBeInTheDocument();
    api.health.mockClear();
    return rendered;
  }

  /** Confirms the restart with fake timers, so the waits between checks are in the test's hands. */
  async function confirmRestart(user: Awaited<ReturnType<typeof openAbout>>["user"]) {
    await user.click(restartButton());
    const dialog = screen.getByRole("alertdialog", { name: "Restart Nest?" });
    const reload = vi.spyOn(page, "reload").mockReturnValue(undefined);
    vi.useFakeTimers();
    fireEvent.click(within(dialog).getByRole("button", { name: "Restart" }));
    await act(async () => {
      await Promise.resolve();
    });
    return reload;
  }

  const wait = async (ms: number) => {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  };

  it("shows the version and asks first", async () => {
    const api = fakeApi();
    const { user } = await openNest(api);

    await user.click(restartButton());
    const dialog = screen.getByRole("alertdialog", { name: "Restart Nest?" });
    expect(dialog).toHaveTextContent(/carry on by themselves after the restart/);
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));

    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(api.restartService).not.toHaveBeenCalled();
  });

  it("restarts Nest and reloads the page once it answers again", async () => {
    const api = fakeApi();
    const { user } = await openNest(api);
    api.health
      .mockRejectedValueOnce(new ApiError(502, "Bad gateway"))
      .mockRejectedValueOnce(new TypeError("Failed to fetch"));

    const reload = await confirmRestart(user);

    expect(api.restartService).toHaveBeenCalledOnce();
    expect(restartButton()).toHaveTextContent("Restarting...");
    expect(restartButton()).toBeDisabled();
    expect(api.health).not.toHaveBeenCalled();
    await wait(RESTART_POLL_MS);
    expect(api.health).toHaveBeenCalledTimes(1);
    await wait(RESTART_POLL_MS);
    expect(api.health).toHaveBeenCalledTimes(2);
    expect(reload).not.toHaveBeenCalled();
    await wait(RESTART_POLL_MS);

    expect(api.health).toHaveBeenCalledTimes(3);
    expect(reload).toHaveBeenCalledOnce();
    // No error toast for the checks that found Nest still restarting.
    expect(screen.queryByText("Bad gateway")).not.toBeInTheDocument();
  });

  it("says so when Nest does not answer again", async () => {
    const api = fakeApi();
    const { user } = await openNest(api);
    api.health.mockRejectedValue(new TypeError("Failed to fetch"));

    const reload = await confirmRestart(user);
    await wait(RESTART_POLL_MS * RESTART_POLLS);

    expect(api.health).toHaveBeenCalledTimes(RESTART_POLLS);
    expect(reload).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Nest did not come back. Check that the Mac is awake, then reload.",
    );
    expect(restartButton()).toHaveTextContent("Restart");
    expect(restartButton()).toBeEnabled();
  });

  it("stays as it was when the Mac refuses the restart", async () => {
    const api = fakeApi();
    api.restartService.mockRejectedValue(new ApiError(500, "cannot restart"));
    const { user } = await openNest(api);

    await user.click(restartButton());
    await user.click(
      within(screen.getByRole("alertdialog")).getByRole("button", { name: "Restart" }),
    );

    expect(await screen.findByText("cannot restart")).toBeInTheDocument();
    expect(restartButton()).toHaveTextContent("Restart");
    expect(restartButton()).toBeEnabled();
    expect(api.health).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
