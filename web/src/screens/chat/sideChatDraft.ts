// What was typed in each chat's side chat, kept while it is closed and opened again, on the
// desktop and the phone alike (B177.8.5), for as long as the page lives.
import { useCallback, useState } from "react";

const drafts = new Map<string, string>();

export function useSideChatDraft(chat: string): [string, (text: string) => void] {
  const [text, setText] = useState(() => drafts.get(chat) ?? "");
  const change = useCallback(
    (next: string) => {
      if (next === "") drafts.delete(chat);
      else drafts.set(chat, next);
      setText(next);
    },
    [chat],
  );
  return [text, change];
}
