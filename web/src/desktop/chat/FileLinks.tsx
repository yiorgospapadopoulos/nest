import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import type { Place } from "../../api/types.ts";
import { useStore } from "../../store/context.ts";
import { useNamedFiles } from "../../ui/namedFiles.ts";
import { CopyTextContext, ReadFileContext } from "../../ui/openFile.ts";
import { ChatLinksContext, type ChatLinks } from "../../ui/places.ts";
import { loopbackOrigin } from "../bridge.ts";
import { useBridge } from "../context.ts";
import { OpenMenu, type Pressing } from "../ui/Menu.tsx";
import type { MenuEntry } from "../ui/menuItems.ts";
import { FileSheet } from "./FileSheet.tsx";

/** Whether the daemon runs on this computer, so that a chat's paths are paths here. */
function useLocalDaemon(): boolean {
  const bridge = useBridge();
  const [local, setLocal] = useState(false);
  useEffect(() => {
    let gone = false;
    bridge
      .daemon()
      .then((found) => {
        if (!gone) setLocal(loopbackOrigin(found.base) !== null);
      })
      .catch(() => undefined);
    return () => {
      gone = true;
    };
  }, [bridge]);
  return local;
}

const NO_PRESS: Pressing = { current: null };

interface Props {
  folder: string | null;
  session?: string | null | undefined;
  // A chat only Claude Code or Codex knows, by its id there.
  claude?: string | undefined;
  children: ReactNode;
}

/**
 * Links what the text inside names (B144, B177.8.11). A file of the chat opens in the viewer,
 * which also shows the images it names, with the text editor one click away on the daemon's
 * own computer; for a chat only Claude Code knows, in the text editor alone. A folder opens
 * in the file manager, and any other file is shown there in its folder, never opened. What
 * cannot, as it is on another computer or outside the home folder, offers Copy path.
 */
export function FileLinks({ folder, session = null, claude, children }: Props) {
  const bridge = useBridge();
  const { actions } = useStore();
  const here = useLocalDaemon();
  const local = here && bridge.native;
  const named = useNamedFiles({ session, claude, folder });
  const { book, view } = named;
  const [menu, setMenu] = useState<{ place: Place; at: { x: number; y: number } } | null>(null);
  const editor = useCallback(
    (path: string) => {
      if (folder === null) return;
      bridge.openTextFile(path, folder).catch(() => {
        actions.toast("File not found", "error");
      });
    },
    [bridge, actions, folder],
  );
  const editable = local && folder !== null;
  // In a pane of the Mac app the page cannot reach the clipboard itself.
  const copy = useCallback(
    async (text: string) => {
      await (bridge.pane?.({ kind: "copy", text }) ?? navigator.clipboard.writeText(text));
    },
    [bridge],
  );
  const show = useCallback(
    (place: Place, reveal: boolean) => {
      bridge.openPath(place.path, reveal).catch(() => {
        actions.toast(place.folder ? "Could not open the folder" : "File not found", "error");
      });
    },
    [bridge, actions],
  );
  const links = useMemo<ChatLinks | null>(
    () =>
      book === null
        ? null
        : {
            book,
            here,
            open: (place, line, at) => {
              if (place.opens === "viewer" && view !== null) view(place.path, line);
              else if (place.opens === "viewer" && local) editor(place.path);
              else if (place.opens === "folder" && local) show(place, false);
              else if (place.opens === "reveal" && local) show(place, true);
              else {
                const box = at.getBoundingClientRect();
                setMenu({ place, at: { x: box.left, y: box.bottom } });
              }
            },
            menu: (place, at) => {
              setMenu({ place, at });
            },
          },
    [book, here, local, view, editor, show],
  );
  const entries = (place: Place): MenuEntry[] => [
    {
      title: "Copy path",
      icon: "copy",
      onSelect: () => {
        copy(place.path).then(
          () => {
            actions.toast("Copied");
          },
          () => {
            actions.toast("Could not copy", "error");
          },
        );
      },
    },
    ...(place.reveal && local
      ? [
          {
            title: bridge.pane === undefined ? "Show in file manager" : "Reveal in Finder",
            icon: "folder" as const,
            onSelect: () => {
              show(place, true);
            },
          },
        ]
      : []),
  ];
  return (
    <ChatLinksContext value={links}>
      <CopyTextContext value={copy}>
        <ReadFileContext value={named.read}>
          {children}
          {named.viewing !== null && (
            <FileSheet
              source={named.viewing}
              onClose={named.close}
              onEditor={editable ? editor.bind(null, named.viewing.path) : undefined}
            />
          )}
          {menu !== null && (
            <OpenMenu
              key={`${menu.place.path} ${String(menu.at.x)},${String(menu.at.y)}`}
              entries={entries(menu.place)}
              label={menu.place.path}
              where={{ point: menu.at }}
              onClose={() => {
                setMenu(null);
              }}
              highlightFirst={false}
              pressing={NO_PRESS}
            />
          )}
        </ReadFileContext>
      </CopyTextContext>
    </ChatLinksContext>
  );
}
