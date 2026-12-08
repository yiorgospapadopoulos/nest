/**
 * What a pane of the Mac app shows (B124): one Nest chat, or one Claude Code or Codex chat.
 * Its store loads only what that needs, and its event socket leaves out the streaming of
 * every other chat (B177.0.2).
 */
export type PaneOf = { chat: string } | { claude: string };

/** The chat whose streaming the pane's socket keeps. */
export const paneChat = (pane: PaneOf): string => ("chat" in pane ? pane.chat : pane.claude);

/** Whether the pane needs the Claude Code and Codex chat list. */
export const needsClaudeChats = (pane: PaneOf | undefined): boolean =>
  pane === undefined || "claude" in pane;
