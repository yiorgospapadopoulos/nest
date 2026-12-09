import { useEffect, useMemo, useReducer, type ReactNode } from "react";
import type { Api } from "../api/client.ts";
import { EventStream, eventsUrl, type SocketFactory } from "../api/events.ts";
import { browserPushEnv } from "../pwa/push.ts";
import { reportVisibility } from "../pwa/visibility.ts";
import { createActions } from "./actions.ts";
import {
  loadDrafts,
  loadFoldedTeams,
  loadMachine,
  loadShowAutomated,
  loadUsageBarHidden,
  loadUsageMeter,
  loadWeakDismissed,
  saveDrafts,
} from "./devicePrefs.ts";
import { StoreContext } from "./context.ts";
import { deviceStorage } from "./legacyKeys.ts";
import { needsClaudeChats, paneChat, type PaneOf } from "./pane.ts";
import { reduce } from "./reducer.ts";
import { initialState } from "./state.ts";

interface Props {
  api: Api;
  connect: SocketFactory;
  storage?: () => Storage;
  location?: { protocol: string; host: string };
  // The one chat a pane of the Mac app shows (B124); the same object for the page's life.
  pane?: PaneOf;
  children: ReactNode;
}

/** Loads snapshots, then keeps them current from the event socket while paired. */
export function StoreProvider({
  api,
  connect,
  storage = deviceStorage,
  location = window.location,
  pane,
  children,
}: Props) {
  const [state, dispatch] = useReducer(reduce, storage, (from) => ({
    ...initialState,
    showAutomated: loadShowAutomated(from),
    foldedTeams: loadFoldedTeams(from),
    usageBarHidden: loadUsageBarHidden(from),
    drafts: loadDrafts(from),
    machine: loadMachine(from),
    local: { ...initialState.local, weakDismissed: loadWeakDismissed(from) },
    settings: { ...initialState.settings, usageMeter: loadUsageMeter(from) },
  }));
  const actions = useMemo(() => createActions(api, dispatch, storage, pane), [api, storage, pane]);
  const claudeChats = needsClaudeChats(pane);
  const streamOf = pane === undefined ? undefined : paneChat(pane);
  const ready = state.auth === "ready";
  const drafts = state.drafts;

  useEffect(() => {
    saveDrafts(storage, drafts);
  }, [storage, drafts]);

  useEffect(() => {
    void actions.load();
    void actions.learnMachine();
  }, [actions]);

  useEffect(() => {
    if (!ready) return;
    // Half of a busy pane's work would be the streaming of chats it never shows: the
    // daemon leaves it out.
    const url = (after: number | null) => eventsUrl(location, after, streamOf);
    const stream = new EventStream(connect, url, {
      onEvent: (event) => {
        actions.receive(event);
        if (claudeChats && event.type === "claude_chats.updated") void actions.loadClaudeChats();
      },
      onOpen: (resumed) => {
        dispatch({ type: "reconnecting", on: false });
        void actions.loadUpdates();
        // Side chats send only events that are not kept, so a gap is never resumed.
        void actions.reloadSideChats();
        // The app around a pane shows the notes of an update (B175), never a pane.
        if (pane === undefined) void actions.loadReleaseNotes();
        // Without a cursor, events between the snapshot and the socket may be missing,
        // including those of the chat on screen. The Claude Code chat list changes with
        // ephemeral events only, so it reloads either way, as does a chat on screen whose
        // history failed to load.
        if (resumed) {
          if (claudeChats) void actions.loadClaudeChats();
          void actions.reloadFailed();
          void actions.reloadArtifacts();
          void actions.reloadRuns();
        } else {
          void actions.resync();
        }
      },
      onLost: () => {
        dispatch({ type: "reconnecting", on: true });
      },
      onClosed: (reason) => {
        dispatch({ type: "auth", auth: reason === "unauthorized" ? "unpaired" : "forbidden" });
      },
    });
    // Back on screen or online again: no need to wait out the back-off.
    const wake = () => {
      if (document.visibilityState === "visible") stream.wake();
    };
    // Opened after the first snapshot, the socket resumes from just before it instead of
    // loading everything again (B177.8.2).
    stream.cursor = actions.takeStartCursor();
    // Only the chats on screen stream over the socket; a pane already asked for its one.
    if (pane === undefined) {
      actions.streams.watchOnScreen((ids) => {
        stream.watch(ids);
      });
    }
    stream.start();
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", wake);
    return () => {
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("online", wake);
      stream.stop();
    };
  }, [ready, connect, location, actions, pane, claudeChats, streamOf]);

  useEffect(() => {
    // The app around a pane reports for the device; a hidden pane says nothing of it.
    if (!ready || pane !== undefined) return;
    return reportVisibility({ document, report: (visible) => api.reportVisibility(visible) });
  }, [ready, api, pane]);

  // The app around a pane checks for updates and holds the device's push subscription.
  useEffect(() => {
    if (ready && pane === undefined) void actions.checkUpdates();
  }, [ready, actions, pane]);

  // On launch and after pairing, so the daemon has this device's subscription.
  useEffect(() => {
    if (ready && pane === undefined) void actions.refreshPush(browserPushEnv(window));
  }, [ready, actions, pane]);

  const address = location.host;
  const value = useMemo(() => ({ state, actions, address }), [state, actions, address]);
  return <StoreContext value={value}>{children}</StoreContext>;
}
