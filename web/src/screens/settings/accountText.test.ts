// @vitest-environment node
import { describe, expect, it } from "vitest";
import { checkResult, foundModel } from "../../test/accounts.ts";
import { checkedLine } from "./accountText.ts";

describe("the line under Check (B174)", () => {
  const models = [foundModel()];
  const server = (messages: boolean, responses: boolean, chat: boolean) => ({
    address: "localhost:8080",
    app: null,
    messages,
    responses,
    chat,
  });

  it("never calls a server usable when none of its chat APIs answers", () => {
    // It used to read "It works with ." for such a server.
    const refused = checkedLine(
      checkResult({ ok: false, error: "no_api", server: server(false, false, false), models }),
      "localhost:8080",
    );
    const passed = checkedLine(
      checkResult({ server: server(false, false, false), models }),
      "localhost:8080",
    );

    for (const line of [refused, passed]) {
      expect(line.ok).toBe(false);
      expect(line.text).toBe(
        "The server at localhost:8080 answered, but it has none of the chat APIs that Claude Code and Codex use, so chats can't run on it.",
      );
    }
  });

  it("names the engines chats on the server run on", () => {
    expect(checkedLine(checkResult({ server: server(true, false, false), models }), "x").text).toBe(
      "A server answered at localhost:8080 with 1 model. Chats on it run on Claude Code.",
    );
    expect(checkedLine(checkResult({ server: server(false, true, false), models }), "x").text).toBe(
      "A server answered at localhost:8080 with 1 model. Chats on it run on Codex.",
    );
  });
});
