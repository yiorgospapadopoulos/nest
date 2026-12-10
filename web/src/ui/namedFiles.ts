import { useCallback, useMemo, useState } from "react";
import type { PlacesOf } from "../api/types.ts";
import { useStore } from "../store/context.ts";
import type { ReadFile } from "./openFile.ts";
import { PlaceBook } from "./places.ts";
import type { FileSource } from "./useFileView.tsx";

export type NamedSource = Extract<FileSource, { kind: "named" }>;

/** The chat whose text is shown: one of Nest's, or one only Claude Code or Codex knows. */
export interface NamedIn {
  session?: string | null | undefined;
  claude?: string | null | undefined;
  // Where its relative paths start, so what is known of them goes when the chat moves.
  folder: string | null;
}

/** For a chat's text: what it names, the viewer for its files, and reading one (B144). */
export function useNamedFiles({ session = null, claude = null, folder }: NamedIn): {
  book: PlaceBook | null;
  viewing: NamedSource | null;
  view: ((path: string, line: number | null) => void) | null;
  read: ReadFile | null;
  close: () => void;
} {
  const { actions } = useStore();
  const [viewing, setViewing] = useState<NamedSource | null>(null);
  const book = useMemo(() => {
    const chat: PlacesOf | null =
      session !== null ? { session } : claude !== null ? { claude } : null;
    return chat === null || folder === null
      ? null
      : new PlaceBook((paths) => actions.places(chat, paths));
  }, [actions, session, claude, folder]);
  const view = useCallback(
    (path: string, line: number | null) => {
      if (session !== null) setViewing({ kind: "named", session, path, line });
    },
    [session],
  );
  const read = useCallback(
    async (path: string) => {
      if (session === null) return null;
      const found = await actions.namedFile(session, path);
      return found instanceof Blob ? found : null;
    },
    [actions, session],
  );
  const close = useCallback(() => {
    setViewing(null);
  }, []);
  return {
    book,
    viewing,
    view: session === null ? null : view,
    read: session === null ? null : read,
    close,
  };
}
