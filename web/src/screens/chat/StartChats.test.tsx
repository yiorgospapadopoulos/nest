// A chat's card asking to start chats (B177.8.1) on the phone: Start chat or Don't start.
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { StoreProvider } from "../../store/StoreProvider.tsx";
import type { InlineAsk } from "../../transcript/build.ts";
import { fakeApi } from "../../test/fakeApi.ts";
import { socketFactory } from "../../test/fakeSocket.ts";
import { approval, session } from "../../test/fixtures.ts";
import { memoryStorage } from "../../test/render.tsx";
import { InlineApproval } from "./InlineApproval.tsx";

const asking = approval({
  payload: {
    tool: "start_chat",
    input: {},
    title: "Start a chat?",
    reason: "- Header colours",
    always_rule: null,
    always: false,
    user_only: true,
    chats: [
      {
        title: "Header colours",
        prompt: "Fix the header colours.",
        project: "todo-ui",
        engine: "claude",
        model: null,
        effort: null,
        permission_mode: "default",
        worktree: true,
        branch: null,
      },
    ],
  },
}) as InlineAsk;

describe("a chat's card asking to start chats, on the phone", () => {
  it("lists the chat and starts nothing on Don't start", async () => {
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
        <InlineApproval approval={asking} session={session()} />
      </StoreProvider>,
    );

    expect(screen.getByText("Header colours")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Start chat" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Always allow/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Don't start" }));
    await waitFor(() => {
      expect(api.resolveApproval).toHaveBeenCalledWith("q1", { behavior: "deny" });
    });
  });
});
