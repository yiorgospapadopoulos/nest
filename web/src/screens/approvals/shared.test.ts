// Who may take a shared file, and the names every app shows for the other editors (B177.3.1).
import { describe, expect, it } from "vitest";
import type { SharedFileInfo } from "../../api/types.ts";
import { ownerChoices, peerNames } from "./shared.ts";

const shared: SharedFileInfo = {
  others: [
    { session_id: "s2", title: "Chat B", kind: "chat" },
    { session_id: null, title: "You", kind: "you" },
    { session_id: null, title: "Someone else", kind: "unknown" },
  ],
  taken_by: null,
  taken_by_title: null,
  held_back: true,
  content_oid: "oid",
};

describe("shared files", () => {
  it("offers only chats to take a file, never you or someone else", () => {
    expect(ownerChoices(shared, "s1")).toEqual([
      { owner: null, title: "Hold back" },
      { owner: "s1", title: "This chat" },
      { owner: "s2", title: "Chat B" },
    ]);
  });

  it("names the other editors as one list", () => {
    expect(peerNames(shared.others)).toBe("Chat B, you and someone else");
  });
});
