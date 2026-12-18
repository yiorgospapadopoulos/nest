/** A value list with the current value added when it is not among them, in order. */
export function withCurrent<T extends number>(values: readonly T[], current: T): readonly T[] {
  return values.includes(current) ? values : [...values, current].sort((a, b) => a - b);
}

// How many chats one chat may have working at once (B177.8.1), as the daemon allows.
export const STARTED_CHATS_CHOICES: readonly number[] = Array.from({ length: 21 }, (_, n) => n);

export const STARTED_CHATS_TITLE = "Chats a chat can start";

export const STARTED_CHATS_HELP =
  "How many chats one chat can have working at once. Off stops chats from starting chats.";

// Whether the computer stays awake while any chat works (B177.1).
export const KEEP_AWAKE_TITLE = "Keep the computer awake while chats work";

// The engines' suggested next message in the empty message box (B179).
export const SUGGESTED_REPLIES_TITLE = "Suggested replies";
export const SUGGESTED_REPLIES_HELP =
  "When a turn ends, a likely next message shows faded in the empty box. Tab puts it in.";

/** "Off", or the number. */
export const startedChatsLabel = (count: number): string => (count === 0 ? "Off" : String(count));
