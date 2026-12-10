import { useMemo, useState, type ReactNode } from "react";
import type { Place } from "../../api/types.ts";
import { useActions, useStore } from "../../store/context.ts";
import { useNamedFiles } from "../../ui/namedFiles.ts";
import { ReadFileContext } from "../../ui/openFile.ts";
import { ChatLinksContext, type ChatLinks } from "../../ui/places.ts";
import { ActionSheet } from "../../ui/Sheet.tsx";
import { workRoot } from "../approvals/hooks.ts";
import { FileSheet } from "./FileSheet.tsx";

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Links what a chat's messages name, on the phone (B144, B177.8.11): a file of the chat opens
 * in the viewer. There is no file manager to open the rest in, so it offers Copy path.
 */
export function NamedFiles({ session, children }: { session: string; children: ReactNode }) {
  const { state } = useStore();
  const named = useNamedFiles({ session, folder: workRoot(state.sessions[session]) });
  const { book, view } = named;
  const [asked, setAsked] = useState<Place | null>(null);
  const links = useMemo<ChatLinks | null>(
    () =>
      book === null
        ? null
        : {
            book,
            open: (place, line) => {
              if (place.opens === "viewer" && view !== null) view(place.path, line);
              else setAsked(place);
            },
            menu: setAsked,
            here: LOOPBACK.has(window.location.hostname),
          },
    [book, view],
  );
  return (
    <ChatLinksContext value={links}>
      <ReadFileContext value={named.read}>
        {children}
        {named.viewing !== null && <FileSheet source={named.viewing} onClose={named.close} />}
        {asked !== null && (
          <PathActions
            path={asked.path}
            onClose={() => {
              setAsked(null);
            }}
          />
        )}
      </ReadFileContext>
    </ChatLinksContext>
  );
}

function PathActions({ path, onClose }: { path: string; onClose: () => void }) {
  const actions = useActions();
  return (
    <ActionSheet label="Path" title={path} onClose={onClose}>
      <button
        className="asi"
        role="menuitem"
        onClick={() => {
          onClose();
          navigator.clipboard.writeText(path).then(
            () => {
              actions.toast("Copied");
            },
            () => {
              actions.toast("Could not copy", "error");
            },
          );
        }}
      >
        Copy path
      </button>
    </ActionSheet>
  );
}
