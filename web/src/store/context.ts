import { createContext, use } from "react";
import type { Actions } from "./actions.ts";
import type { State } from "./state.ts";

/** What never changes while the store lives, apart from the state (B177.8.17). */
export interface ActionsValue {
  actions: Actions;
  // The daemon's address: the host this app was opened from (B105).
  address: string;
}

export interface StoreValue extends ActionsValue {
  state: State;
}

// Two contexts, so what only acts is not drawn again on every change of the state. Both are
// given by `ProvideStore`.
export const StateContext = createContext<State | null>(null);
export const ActionsContext = createContext<ActionsValue | null>(null);

function useActionsValue(): ActionsValue {
  const value = use(ActionsContext);
  if (value === null) throw new Error("useActions needs a StoreProvider");
  return value;
}

/** The actions alone: what uses only these is never drawn again by the store. */
export function useActions(): Actions {
  return useActionsValue().actions;
}

/** The whole state and the actions: drawn again on every change of the state. */
export function useStore(): StoreValue {
  const state = use(StateContext);
  if (state === null) throw new Error("useStore needs a StoreProvider");
  const { actions, address } = useActionsValue();
  return { state, actions, address };
}
