// Unsent messages, per chat (see draftKey), outside the store's state (B177.8.17): typing
// renders only what shows that draft, and reaches the device's storage once the user pauses.
import { useCallback, useSyncExternalStore } from "react";
import type { Attachment } from "../api/types.ts";
import { useActions } from "./context.ts";
import { loadDrafts, saveDrafts } from "./devicePrefs.ts";
import { KeyedStore } from "./keyedStore.ts";
import { NO_DRAFT, type Draft } from "./state.ts";

// How long typing pauses before the text is saved.
export const SAVE_AFTER_MS = 400;

const isEmpty = ({ text, files }: Draft) => text === "" && files.length === 0;

export class Drafts {
  private readonly drafts = new KeyedStore<Draft>();
  // Null where nothing is saved, as in a Mac pane, whose composer is the app's own.
  private readonly storage: (() => Storage) | null;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(storage: (() => Storage) | null) {
    this.storage = storage;
    if (storage === null) return;
    for (const [key, draft] of Object.entries(loadDrafts(storage))) this.drafts.set(key, draft);
  }

  get(key: string): Draft {
    return this.drafts.get(key) ?? NO_DRAFT;
  }

  keys(): string[] {
    return [...this.drafts.entries()].map(([key]) => key);
  }

  subscribe(key: string, listener: () => void): () => void {
    return this.drafts.subscribe(key, listener);
  }

  setText(key: string, text: string): void {
    this.put(key, { ...this.get(key), text });
    if (this.storage === null) return;
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.save();
    }, SAVE_AFTER_MS);
  }

  addFile(key: string, file: Attachment): void {
    const { text, files } = this.get(key);
    this.change(key, { text, files: [...files, file] });
  }

  removeFile(key: string, fileId: string): void {
    const { text, files } = this.get(key);
    this.change(key, { text, files: files.filter((f) => f.id !== fileId) });
  }

  /** A message taken back (a pending one edited, a rewind, a fork) put in the draft. */
  fill(key: string, text: string, files: Attachment[]): void {
    this.change(key, { text, files });
  }

  /**
   * A message from the draft went out: what was typed or attached since stays, under `to`,
   * as a new chat's draft moves to the chat its first message created.
   */
  sent(key: string, text: string, fileIds: string[], to = key): void {
    const current = this.get(key);
    // Text typed after the sent text stays; a sent part edited meanwhile keeps it all.
    const rest = current.text.startsWith(text)
      ? current.text.slice(text.length).trimStart()
      : current.text;
    const left = { text: rest, files: current.files.filter((f) => !fileIds.includes(f.id)) };
    if (to !== key) this.drafts.delete(key);
    if (to === key || !isEmpty(left)) this.put(to, left);
    this.save();
  }

  /** The draft's chat, project or pixie is gone. */
  forget(key: string): void {
    if (this.drafts.get(key) === undefined) return;
    this.drafts.delete(key);
    this.save();
  }

  /** Saves what waits for a pause now, as when the field or the page is left. */
  flush(): void {
    if (this.timer !== null) this.save();
  }

  private change(key: string, draft: Draft): void {
    this.put(key, draft);
    this.save();
  }

  private put(key: string, draft: Draft): void {
    if (isEmpty(draft)) this.drafts.delete(key);
    else this.drafts.set(key, draft);
  }

  private save(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    if (this.storage !== null) saveDrafts(this.storage, Object.fromEntries(this.drafts.entries()));
  }
}

/** The draft under `key`, rendering again only when it changes. */
export function useDraft(key: string): Draft {
  const { drafts } = useActions();
  const subscribe = useCallback(
    (listener: () => void) => drafts.subscribe(key, listener),
    [drafts, key],
  );
  return useSyncExternalStore(subscribe, () => drafts.get(key));
}
