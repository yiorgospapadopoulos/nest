import { useMemo, useState } from "react";
import type { Approval } from "../../api/types.ts";

type Approvals = Record<string, Approval>;

function same(kept: Approvals, mine: readonly Approval[]): boolean {
  return Object.keys(kept).length === mine.length && mine.every((a) => kept[a.id] === a);
}

/**
 * The chat's own approvals, the same object until one of them changes (B177.8.2), so an
 * approval in another chat never builds this chat's transcript again.
 */
export function useChatApprovals(all: Approvals, chat: string): Approvals {
  const mine = useMemo(() => Object.values(all).filter((a) => a.session_id === chat), [all, chat]);
  const [kept, setKept] = useState<Approvals>(() => Object.fromEntries(mine.map((a) => [a.id, a])));
  if (same(kept, mine)) return kept;
  const next = Object.fromEntries(mine.map((a) => [a.id, a]));
  setKept(next);
  return next;
}
