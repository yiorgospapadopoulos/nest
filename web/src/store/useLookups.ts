// What the store reads only when something shows it (B177.8.17): a chat named by another,
// the archived chats, the engines' models, and in a pane the project of a card.
import { useEffect, useState } from "react";
import type { RepoConfig, Session } from "../api/types.ts";
import { CLAUDE } from "./catalog.ts";
import { useStore } from "./context.ts";

/**
 * A chat another one names, asked for when the store does not know it: a pane knows its own
 * chat only, and no page the archived ones at first. `looking` until it answered.
 */
export function useNamedChat(id: string | null): { chat: Session | undefined; looking: boolean } {
  const { state, actions } = useStore();
  const [asked, setAsked] = useState<string | null>(null);
  const chat = id === null ? undefined : state.sessions[id];
  const missing = id !== null && chat === undefined;
  useEffect(() => {
    if (!missing) return;
    let live = true;
    void actions.lookUpSession(id).then(() => {
      if (live) setAsked(id);
    });
    return () => {
      live = false;
    };
  }, [actions, id, missing]);
  return { chat, looking: missing && asked !== id };
}

/** Loads the engines' models once, so a screen outside a chat names what its chats run on. */
export function useModelNames(): void {
  const { state, actions } = useStore();
  const unknown = state.modelLists[CLAUDE] === undefined;
  useEffect(() => {
    if (unknown) void actions.loadChoices();
  }, [unknown, actions]);
}

/** Whether the archived chats are in, read when `wanted`. */
export function useArchivedChats(wanted = true): boolean {
  const { state, actions } = useStore();
  const { archivedLoaded } = state;
  useEffect(() => {
    if (wanted && !archivedLoaded) void actions.loadArchived();
  }, [actions, wanted, archivedLoaded]);
  return archivedLoaded;
}

/** A project by name; a pane reads the one a card needs. */
export function useNamedRepo(name: string): RepoConfig | undefined {
  const { state, actions } = useStore();
  const repo = state.repos.find((r) => r.name === name);
  const missing = repo === undefined;
  useEffect(() => {
    if (missing) void actions.lookUpRepo(name);
  }, [actions, name, missing]);
  return repo;
}
