import type { SandboxDefault, Session } from "../../api/types.ts";
import { useStore } from "../../store/context.ts";
import { supportsFeature } from "../../store/selectors.ts";

export interface SandboxControl {
  on: boolean;
  pick: (on: boolean) => void;
}

/** Whether a new chat would run in the sandbox as the agent defaults say (B177.2). */
export function sandboxByDefault(setting: SandboxDefault | undefined, alone: boolean): boolean {
  return setting === "every" || ((setting ?? "alone") === "alone" && alone);
}

/**
 * A chat's sandbox switch (B177.2), or null on an engine without a sandbox. A pixie's
 * chats follow the pixie's own switch, in its settings, as their mode does.
 */
export function useSandbox(session: Session | undefined): SandboxControl | null {
  const { state, actions } = useStore();
  if (session === undefined || !supportsFeature(state, "sandbox", session.provider)) {
    return null;
  }
  return {
    on: session.sandbox === true,
    pick: (on) => {
      void actions.update(session.id, { sandbox: on });
    },
  };
}
