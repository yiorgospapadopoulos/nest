import type { RowEngine } from "../store/rowEngine.ts";
import { EngineMark } from "./EngineMark.tsx";

/** What a chat runs on, at the right end of its row's second line. */
export function EngineBadge({ engine }: { engine: RowEngine }) {
  return (
    <span className={engine.short === null ? "runson" : "runson local"} title={engine.label}>
      {engine.short ?? <EngineMark provider={engine.provider} size={12} />}
    </span>
  );
}
