import type { Effort, PermissionMode, Session } from "../../api/types.ts";
import { modelLabel, supportsAuto, thinkingLevels } from "../../store/catalog.ts";
import { useStore } from "../../store/context.ts";
import { catalogFor } from "../../store/selectors.ts";
import { effortLabel, PERMISSIONS } from "../../screens/chat/options.ts";
import type { SandboxControl } from "../../screens/chat/useSandbox.ts";

/** What a chat runs with, or a new one will, and how each part changes. */
export interface ChatOptions {
  // Undefined for a new chat.
  session: Session | undefined;
  // Null in a pixie's chat, whose page has these: only its context shows.
  choices: {
    provider: string;
    model: string | null;
    effort: Effort | null;
    permission: PermissionMode;
  } | null;
  // Autopilot is on: it runs in Bypass until it ends.
  locked: boolean;
  sandbox: SandboxControl | null;
  onModel: (model: string, provider: string) => void;
  onEffort: (effort: Effort) => void;
  onPermission: (mode: PermissionMode) => void;
  onCompact: () => void;
}

// Above this share the context turns amber.
const HIGH_CONTEXT = 80;

/** The options in words, for the summary and the panel alike. */
export function useOptionWords({ session, choices, locked }: ChatOptions) {
  const { state } = useStore();
  const catalog = catalogFor(state, choices?.provider);
  const model = choices?.model ?? null;
  const mode: PermissionMode = locked ? "bypassPermissions" : (choices?.permission ?? "default");
  const context = session?.context ?? null;
  return {
    model: modelLabel(catalog, model),
    levels: thinkingLevels(catalog, model),
    effort: choices?.effort == null ? null : effortLabel(choices.effort),
    mode,
    modes: PERMISSIONS.filter((o) => o.value !== "auto" || supportsAuto(catalog, model)),
    permission: PERMISSIONS.find((o) => o.value === mode)?.label ?? mode,
    context:
      context === null
        ? null
        : {
            used: context.used,
            limit: context.limit,
            percent: Math.round(context.percent),
            high: context.percent > HIGH_CONTEXT,
          },
  };
}
