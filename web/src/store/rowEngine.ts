import { isLocalModel } from "../api/payloads.ts";
import type { ClaudeChat, Session } from "../api/types.ts";
import { modelInfo, modelLabel } from "./catalog.ts";
import { LOCAL_TITLE, localModelOf } from "./local.ts";
import { catalogFor, chatModel, engineName, outsideEngineName } from "./selectors.ts";
import type { State } from "./state.ts";

// What a chat row shows at the right end of its second line, as NestKit's RowEngine.

export interface RowEngine {
  provider: string;
  /** "Claude Code, Opus 5.5", or a local model's whole name. */
  label: string;
  /** A local model's shortened name, shown in place of the engine's mark. */
  short: string | null;
}

// Letters of a local model's name a row has room for.
const LOCAL_LETTERS = 5;

/** "Qwen3.." from "Qwen3 Coder 30B"; a name that fits stays whole. */
export function shortLocalName(name: string): string {
  const letters = Array.from(name);
  if (letters.length <= LOCAL_LETTERS) return name;
  return `${letters.slice(0, LOCAL_LETTERS).join("").trimEnd()}..`;
}

/** What a Nest chat runs on, named from the lists already loaded. */
export function sessionEngine(state: State, session: Session): RowEngine {
  const provider = session.provider;
  const model = chatModel(state, session);
  const catalog = catalogFor(state, provider);
  const local = isLocalModel(model)
    ? // A removed one reads "Local", never its id.
      (localModelOf(state.local, model)?.name ?? LOCAL_TITLE)
    : modelInfo(catalog, model)?.local === true
      ? modelLabel(catalog, model)
      : null;
  if (local !== null) return { provider, label: local, short: shortLocalName(local) };
  const engine = provider === "claude" ? "Claude Code" : engineName(state, provider);
  const label = model === null ? engine : `${engine}, ${modelLabel(catalog, model)}`;
  return { provider, label, short: null };
}

/** The engine of a chat Nest did not start, which does not name its model. */
export function outsideEngine(chat: Pick<ClaudeChat, "engine">): RowEngine {
  return { provider: chat.engine ?? "claude", label: outsideEngineName(chat), short: null };
}
