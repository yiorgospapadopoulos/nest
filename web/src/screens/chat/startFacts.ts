import { useEffect } from "react";
import type { ChatToStart, StartChatsAsk } from "../../api/payloads.ts";
import { CLAUDE, modelLabel } from "../../store/catalog.ts";
import { useStore } from "../../store/context.ts";
import { catalogFor, engineName } from "../../store/selectors.ts";
import type { State } from "../../store/state.ts";
import { effortLabel, PERMISSIONS } from "./options.ts";

/**
 * What a chat to start runs with, in the card's order: project, engine and model, where it
 * works, thinking when chosen, permissions (B177.8.1).
 */
export function startFacts(state: State, chat: ChatToStart): string[] {
  const engine = engineName(state, chat.engine);
  const model =
    chat.model === null
      ? engine
      : `${engine} ${modelLabel(catalogFor(state, chat.engine), chat.model)}`;
  const place = chat.worktree ? "Own worktree" : "Project folder";
  const mode = PERMISSIONS.find((o) => o.value === chat.permission_mode)?.label;
  return [
    chat.project,
    model,
    chat.branch === null ? place : `${place} on ${chat.branch}`,
    ...(chat.effort === null ? [] : [`Thinking: ${effortLabel(chat.effort)}`]),
    `Permissions: ${mode ?? chat.permission_mode}`,
  ].filter((fact) => fact !== "");
}

/** Loads the engines' models once, so a card opened outside a chat names its models. */
export function useModelNames(): void {
  const { state, actions } = useStore();
  const unknown = state.modelLists[CLAUDE] === undefined;
  useEffect(() => {
    if (unknown) void actions.loadChoices();
  }, [unknown, actions]);
}

/** The card's yes: "Start chat" for one, "Start" for several. */
export const startLabel = (ask: StartChatsAsk): string =>
  ask.chats.length === 1 ? "Start chat" : "Start";
