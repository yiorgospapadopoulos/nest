// What was typed in each chat's side chat, kept while it is closed and opened again, on the
// desktop and the phone alike (B177.8.5), for as long as the page lives. Only its field
// listens, so typing never draws the messages again (B177.8.17).
import { useCallback, useState, useSyncExternalStore } from "react";
import { useActions } from "../../store/context.ts";
import { KeyedStore } from "../../store/keyedStore.ts";

const drafts = new KeyedStore<string>();

export function setSideChatDraft(chat: string, text: string): void {
  if (text === "") drafts.delete(chat);
  else drafts.set(chat, text);
}

export interface SideQuestion {
  text: string;
  setText: (text: string) => void;
  sending: boolean;
  // There is a question to ask, and nothing runs.
  ready: boolean;
  submit: () => void;
}

/** The field of a chat's side chat: its text, and asking it. */
export function useSideQuestion(chat: string, running: boolean): SideQuestion {
  const actions = useActions();
  const subscribe = useCallback((listener: () => void) => drafts.subscribe(chat, listener), [chat]);
  const text = useSyncExternalStore(subscribe, () => drafts.get(chat) ?? "");
  const [sending, setSending] = useState(false);
  const question = text.trim();
  const ready = !running && !sending && question !== "";
  const submit = async () => {
    if (!ready) return;
    setSending(true);
    const sent = await actions.sendSideChat(chat, question);
    setSending(false);
    // What was typed while it was sent stays.
    if (sent && (drafts.get(chat) ?? "").trim() === question) setSideChatDraft(chat, "");
  };
  return {
    text,
    setText: (next) => {
      setSideChatDraft(chat, next);
    },
    sending,
    ready,
    submit: () => void submit(),
  };
}
