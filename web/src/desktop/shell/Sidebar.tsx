import { Fragment, useState } from "react";
import type { Session } from "../../api/types.ts";
import { useActions, useStore } from "../../store/context.ts";
import { useArchivedChats, useModelNames } from "../../store/useLookups.ts";
import { chatList, type ChatEntry } from "../../store/selectors.ts";
import { Icon } from "../../ui/Icon.tsx";
import { useKeysText } from "../layout/useShortcuts.ts";
import { RAIL_WIDTH } from "../layout/sidebar.ts";
import { Batched } from "./Batched.tsx";
import { useShell } from "./context.ts";
import { ChatTree } from "./frame/ChatTree.tsx";
import { Confirm } from "../sheets/Alert.tsx";
import "./frame/frame.css";
import { useChatMenus } from "./frame/chatMenus.ts";
import { ProjectHeader } from "./frame/ProjectHeader.tsx";
import { useProjectMap } from "./frame/projectMap.ts";
import { ChatRow, ClaudeChatRow, RailDot } from "./frame/SidebarRows.tsx";
import { agentPane, claudePane, workPane } from "./panes.ts";
import { ResizableSide } from "./ResizableSide.tsx";
import { UpdateRailDot, UpdateStrip } from "./UpdateStrip.tsx";

// Archived stays open per project while the app runs, as the Mac's archivedOpen.
const archivedOpen = new Set<string>();

/**
 * The project's chats, as the Mac's sidebar: the project and its branch (with the branch
 * map under it while open), New chat, then Pinned, the chats with their trees of pixies,
 * subagents and the chats they started, and the folded Archived. Collapsed, it is a rail of status dots that opens it.
 */
export function Sidebar() {
  const shell = useShell();
  const map = useProjectMap();
  const keysOf = useKeysText();
  const [deleting, setDeleting] = useState<Session | null>(null);
  const menus = useChatMenus(setDeleting);
  return (
    <>
      {shell.state.leftCollapsed ? (
        <Rail menus={menus} />
      ) : (
        <ResizableSide className="dk-side fr-side" label="Chats">
          <ProjectHeader map={map} />
          <button
            className="dk-act"
            title={`New chat (${keysOf("newChat")})`}
            onClick={shell.newChat}
          >
            <Icon name="plus" />
            New chat
          </button>
          {/* Keyed, so each project has its own fold and starts at its first archived rows. */}
          <ChatGroups key={shell.repo.name} map={map} menus={menus} />
          <UpdateStrip />
        </ResizableSide>
      )}
      {deleting !== null && (
        <DeleteChat
          session={deleting}
          onDone={() => {
            setDeleting(null);
          }}
        />
      )}
    </>
  );
}

type Menus = ReturnType<typeof useChatMenus>;

function DeleteChat({ session, onDone }: { session: Session; onDone: () => void }) {
  const actions = useActions();
  const shell = useShell();
  return (
    <Confirm
      title="Delete this chat?"
      message={`${session.title} is removed, with its pane, worktree and approvals.`}
      action="Delete"
      destructive
      onClose={onDone}
      onConfirm={() => {
        void actions.remove(session).then((removed) => {
          if (removed) shell.closePane(session.id);
        });
      }}
    />
  );
}

function ChatGroups({ map, menus }: { map: ReturnType<typeof useProjectMap>; menus: Menus }) {
  const { state } = useStore();
  useModelNames();
  const shell = useShell();
  const project = shell.repo.name;
  const [archived, setArchived] = useState(() => archivedOpen.has(project));
  const known = useArchivedChats(archived);
  const lists = chatList(state, project);

  const row = (entry: ChatEntry, inArchive: boolean) =>
    entry.session === undefined ? (
      <ClaudeChatRow
        key={`cc-${entry.chat.id}`}
        chat={entry.chat}
        map={map}
        items={() => menus.claude(entry.chat)}
      />
    ) : (
      <Fragment key={entry.session.id}>
        <ChatRow
          session={entry.session}
          status={entry.status}
          map={map}
          items={() => menus.session(entry.session)}
        />
        {/* Its pixies and running subagents, joined to it by tree lines (B46). */}
        {!inArchive && (
          <ChatTree
            session={entry.session}
            map={map}
            onOpenAgent={(chat, call) => {
              shell.openPane(agentPane(chat, call));
            }}
            onOpenWork={(chat, who) => {
              shell.openPane(workPane(chat, who));
            }}
            onOpenChat={shell.openChat}
          />
        )}
      </Fragment>
    );

  const none = lists.archived.length === 0;
  const empty = lists.pinned.length + lists.chats.length === 0 && none;
  const pinned = lists.pinned.length > 0;
  return (
    <div className="dk-scroll">
      {empty && <p className="dk-empty">No chats yet</p>}
      {pinned && (
        <section aria-label="Pinned">
          <h2 className="dk-h fr-h">
            Pinned<span>{lists.pinned.length}</span>
          </h2>
          {lists.pinned.map((entry) => row(entry, false))}
        </section>
      )}
      {lists.chats.length > 0 && (
        <section aria-label="Chats">
          {/* The only list is untitled while nothing is pinned (B77). */}
          {pinned ? (
            <h2 className="dk-h fr-h">
              Chats<span>{lists.chats.length}</span>
            </h2>
          ) : (
            <div className="fr-gap" />
          )}
          {lists.chats.map((entry) => row(entry, false))}
        </section>
      )}
      {/* Not loaded until opened, so whether there are any is not known before. */}
      {(!none || !known || archived) && (
        <section aria-label="Archived">
          <button
            className="dk-h dk-fold fr-h"
            aria-expanded={archived}
            aria-label={known ? `Archived, ${String(lists.archived.length)}` : "Archived"}
            onClick={() => {
              if (archived) archivedOpen.delete(project);
              else archivedOpen.add(project);
              setArchived(!archived);
            }}
          >
            <Icon name="chevr" />
            Archived{archived && known && <span>{lists.archived.length}</span>}
          </button>
          {archived && (
            <Batched items={lists.archived} size={40} scroller=".dk-scroll">
              {(entry) => row(entry, true)}
            </Batched>
          )}
          {archived && known && none && <p className="dk-empty">No archived chats</p>}
        </section>
      )}
    </div>
  );
}

/**
 * The squeezed sidebar: one status dot per chat (B83). A click anywhere on the strip, a dot
 * included, opens the sidebar; a dot shows its chat's title on hover, drags, and has the
 * chat's menu.
 */
function Rail({ menus }: { menus: Menus }) {
  const { state } = useStore();
  const shell = useShell();
  const lists = chatList(state, shell.repo.name);
  return (
    <div
      className="dk-rail"
      role="button"
      tabIndex={0}
      style={{ width: RAIL_WIDTH }}
      aria-label="Open sidebar"
      title="Open sidebar"
      onClick={shell.toggleSidebar}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          shell.toggleSidebar();
        }
      }}
    >
      {[...lists.pinned, ...lists.chats].map((entry) => {
        const pane = entry.session?.id ?? claudePane(entry.chat?.id ?? "");
        return (
          <RailDot
            key={pane}
            pane={pane}
            title={entry.session?.title ?? entry.chat?.title ?? ""}
            tone={entry.status.tone}
            open={shell.state.layout.contains(pane)}
            items={() =>
              entry.session !== undefined ? menus.session(entry.session) : menus.claude(entry.chat)
            }
          />
        );
      })}
      <UpdateRailDot />
    </div>
  );
}
