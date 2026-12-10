import { useMemo, type ReactNode } from "react";
import { ActionsContext, StateContext, type StoreValue } from "./context.ts";

/** Gives the store's value to what is inside: the state apart from what never changes. */
export function ProvideStore({ value, children }: { value: StoreValue; children: ReactNode }) {
  const { state, actions, address } = value;
  const fixed = useMemo(() => ({ actions, address }), [actions, address]);
  return (
    <ActionsContext value={fixed}>
      <StateContext value={state}>{children}</StateContext>
    </ActionsContext>
  );
}
