// A chat's card asking to start chats (B177.8.1), on a pane: the chats
// listed whole, Start or Don't start, never Always allow.
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";
import type { JsonObject } from "../../api/types.ts";
import { StoreProvider } from "../../store/StoreProvider.tsx";
import type { InlineAsk } from "../../transcript/build.ts";
import { fakeApi, type FakeApi } from "../../test/fakeApi.ts";
import { socketFactory } from "../../test/fakeSocket.ts";
import { approval } from "../../test/fixtures.ts";
import { memoryStorage } from "../../test/render.tsx";
import { ApprovalCard } from "./ApprovalCard.tsx";

const PROMPT = "Read part 2 of the plan and fix the header colours.";

const CHAT: JsonObject = {
  title: "Header colours",
  prompt: PROMPT,
  project: "todo-ui",
  engine: "claude",
  model: null,
  effort: null,
  permission_mode: "acceptEdits",
  worktree: true,
  branch: "header-colours",
};

function asking(chats: JsonObject[]): InlineAsk {
  return approval({
    payload: {
      tool: "start_chat",
      input: {},
      title: `Start ${String(chats.length)} chats?`,
      reason: "- Header colours\n- Footer links",
      always_rule: null,
      always: false,
      user_only: true,
      chats,
    },
  }) as InlineAsk;
}

function withStore(api: FakeApi, children: ReactNode) {
  const storage = memoryStorage();
  render(
    <StoreProvider
      api={api}
      connect={socketFactory().connect}
      storage={() => storage}
      location={{ protocol: "http:", host: "127.0.0.1:8765" }}
    >
      {children}
    </StoreProvider>,
  );
}

describe("a chat's card asking to start chats", () => {
  it("lists each chat and starts them only on Start", async () => {
    const api = fakeApi();
    api.resolveApproval.mockResolvedValue(approval({ status: "resolved" }));
    const footer = {
      ...CHAT,
      title: "Footer links",
      worktree: false,
      branch: null,
      prompt: "Fix the footer links.",
    };
    withStore(api, <ApprovalCard style="inline" approval={asking([CHAT, footer])} />);

    expect(screen.getByText("Start 2 chats?")).toBeInTheDocument();
    expect(screen.getByText("Header colours")).toBeInTheDocument();
    expect(screen.getByText("Own worktree on header-colours")).toBeInTheDocument();
    expect(screen.getByText("Project folder")).toBeInTheDocument();
    expect(screen.getAllByText("Permissions: Accept edits")).toHaveLength(2);
    expect(screen.getByText(PROMPT)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Always allow/ })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    await waitFor(() => {
      expect(api.resolveApproval).toHaveBeenCalledWith("q1", { behavior: "allow" });
    });
  });

  it("starts nothing on Don't start", async () => {
    const api = fakeApi();
    api.resolveApproval.mockResolvedValue(approval({ status: "resolved" }));
    withStore(api, <ApprovalCard style="panel" approval={asking([CHAT])} />);

    fireEvent.click(screen.getByRole("button", { name: "Don't start" }));
    await waitFor(() => {
      expect(api.resolveApproval).toHaveBeenCalledWith("q1", { behavior: "deny" });
    });
  });
});
