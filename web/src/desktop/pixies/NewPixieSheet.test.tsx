// Pixies in one click (B171): the New pixie sheet through the whole desktop app, and a
// chat's card asking to make a pixie.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeAll, describe, expect, it } from "vitest";
import { ApiError } from "../../api/client.ts";
import { StoreProvider } from "../../store/StoreProvider.tsx";
import { fakeApi, type FakeApi } from "../../test/fakeApi.ts";
import { socketFactory } from "../../test/fakeSocket.ts";
import { approval, pixie, recommendedPixie } from "../../test/fixtures.ts";
import { memoryStorage } from "../../test/render.tsx";
import { browserBridge } from "../bridge.ts";
import { ApprovalCard } from "../chat/ApprovalCard.tsx";
import { DesktopApp } from "../DesktopApp.tsx";
import { NewPixieSheet } from "../screens.ts";

beforeAll(NewPixieSheet.preload);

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
  Element.prototype.scrollIntoView = () => undefined;
});

const DRAFT = {
  name: "PR Watch",
  slug: "pr-watch",
  mascot: "brook" as const,
  soul: "You are PR Watch. Your one job: list the pull requests waiting on the user.",
  project_access: "read" as const,
  effort: "low" as const,
};

async function openSheet(api: FakeApi) {
  api.pixies.mockResolvedValue([pixie({ id: "r", name: "Reviewer", slug: "reviewer" })]);
  api.recommendedPixies.mockResolvedValue([
    recommendedPixie(),
    recommendedPixie({ name: "Checker", slug: "checker", job: "Tries to break it" }),
  ]);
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
  fireEvent.click(await screen.findByRole("tab", { name: /^Pixies/ }));
  // The sidebar's; the empty workspace has one too.
  const [newPixie] = await screen.findAllByRole("button", { name: "New pixie" });
  if (newPixie !== undefined) fireEvent.click(newPixie);
  return screen.getByRole("dialog", { name: "New pixie" });
}

describe("the New pixie sheet", () => {
  it("adds a recommended pixie in one click, and shows one already there as added", async () => {
    const api = fakeApi();
    api.addRecommendedPixie.mockResolvedValue(pixie({ id: "c", name: "Checker", slug: "checker" }));
    const sheet = await openSheet(api);

    expect(await within(sheet).findByText("Tries to break it")).toBeInTheDocument();
    expect(within(sheet).queryByRole("button", { name: "Add Reviewer" })).not.toBeInTheDocument();
    expect(within(sheet).getByText("Added")).toBeInTheDocument();
    fireEvent.click(within(sheet).getByRole("button", { name: "Add Checker" }));

    expect(api.addRecommendedPixie).toHaveBeenCalledWith("checker");
    expect(screen.queryByRole("dialog", { name: "New pixie" })).not.toBeInTheDocument();
  });

  it("drafts from a description and creates nothing until Create pixie", async () => {
    const api = fakeApi();
    api.draftPixie.mockResolvedValue(DRAFT);
    const sheet = await openSheet(api);

    fireEvent.change(within(sheet).getByRole("textbox", { name: "Describe what it should do" }), {
      target: { value: "Tell me which pull requests wait on me" },
    });
    fireEvent.click(within(sheet).getByRole("button", { name: "Draft" }));
    const name = await within(sheet).findByRole("textbox", { name: "Name" });

    expect(api.draftPixie).toHaveBeenCalledWith("Tell me which pull requests wait on me");
    expect(within(sheet).getByText("Project files: Read only")).toBeInTheDocument();
    expect(api.createPixie).not.toHaveBeenCalled();
    fireEvent.change(name, { target: { value: "Pull request watch" } });
    fireEvent.click(within(sheet).getByRole("button", { name: "Create pixie" }));

    expect(api.createPixie).toHaveBeenCalledWith({
      name: "Pull request watch",
      slug: "pr-watch",
      mascot: "brook",
      soul: DRAFT.soul,
      project_access: "read",
      effort: "low",
    });
  });

  it("says in place why no draft came, and keeps what was typed", async () => {
    const api = fakeApi();
    api.draftPixie.mockRejectedValue(
      new ApiError(502, "The draft came back unreadable; try again"),
    );
    const sheet = await openSheet(api);
    const field = within(sheet).getByRole("textbox", { name: "Describe what it should do" });

    fireEvent.change(field, { target: { value: "pull requests" } });
    fireEvent.click(within(sheet).getByRole("button", { name: "Draft" }));

    expect(await within(sheet).findByRole("alert")).toHaveTextContent(
      "The draft came back unreadable; try again",
    );
    expect(field).toHaveValue("pull requests");
    expect(api.createPixie).not.toHaveBeenCalled();
  });
});

describe("a chat's card asking to make a pixie", () => {
  it("shows the whole pixie and creates it only on Create pixie", async () => {
    const api = fakeApi();
    api.resolveApproval.mockResolvedValue(approval({ status: "resolved" }));
    const storage = memoryStorage();
    render(
      <StoreProvider
        api={api}
        connect={socketFactory().connect}
        storage={() => storage}
        location={{ protocol: "http:", host: "127.0.0.1:8765" }}
      >
        <ApprovalCard
          style="panel"
          approval={approval({
            payload: {
              tool: "create_pixie",
              input: { name: "PR Watch", handle: "pr-watch" },
              title: "Create the pixie PR Watch (@pr-watch)?",
              reason: null,
              always_rule: null,
              always: false,
              user_only: true,
              pixie: { ...DRAFT, permission_mode: "bypassPermissions" },
            },
          })}
        />
      </StoreProvider>,
    );

    expect(screen.getByText(DRAFT.soul)).toBeInTheDocument();
    expect(screen.getByText("Permissions: Bypass")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Always allow/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Create pixie" }));

    await waitFor(() => {
      expect(api.resolveApproval).toHaveBeenCalledWith(
        "q1",
        expect.objectContaining({ behavior: "allow" }),
      );
    });
  });
});
