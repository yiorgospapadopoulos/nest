/**
 * What a pane of the Mac app shows (B124): one Nest chat, a chat's side chat, or one Claude
 * Code or Codex chat. Its store loads only what that needs (B177.8.17), and its event socket
 * leaves out the streaming of every other chat (B177.0.2).
 */
export type PaneOf = { chat: string } | { side: string } | { claude: string };

/** The chat whose streaming the pane's socket keeps. */
export const paneChat = (pane: PaneOf): string =>
  "chat" in pane ? pane.chat : "side" in pane ? pane.side : pane.claude;

/** Whether the store shows Claude Code and Codex chats: their list, or a pane's one. */
export const needsClaudeChats = (pane: PaneOf | undefined): boolean =>
  pane === undefined || "claude" in pane;
