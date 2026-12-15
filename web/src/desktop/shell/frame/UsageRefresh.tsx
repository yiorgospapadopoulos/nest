import { useState } from "react";
import type { AccountWindow } from "../../../api/types.ts";
import { clockTime } from "../../../format.ts";
import { useActions } from "../../../store/context.ts";
import { Fireflies } from "../../../ui/Fireflies.tsx";
import { Icon } from "../../../ui/Icon.tsx";
import { Button } from "../../ui/controls.tsx";

// Limits reported longer ago than this read as old on Refresh.
const STALE_MS = 10 * 60_000;

/** "as of 14:05" with its refresh mark, dimmed once the limits are 10 minutes old. */
export function UsageRefresh({ windows, now }: { windows: AccountWindow[]; now: Date }) {
  const actions = useActions();
  const [refreshing, setRefreshing] = useState(false);
  const reported = windows
    .map((w) => new Date(w.updated_at))
    .sort((a, b) => b.getTime() - a.getTime())[0];
  const stale = reported !== undefined && now.getTime() - reported.getTime() > STALE_MS;
  return (
    <Button
      kind="plain"
      className="fr-urefresh"
      disabled={refreshing}
      title={stale ? "More than 10 minutes old. Ask for the limits now" : "Ask for the limits now"}
      onClick={() => {
        setRefreshing(true);
        void actions.refreshAccounts().finally(() => {
          setRefreshing(false);
        });
      }}
    >
      {refreshing ? <Fireflies size={9} /> : <Icon name="restart" />}
      <span className={stale ? "stale" : undefined}>
        {reported === undefined ? "Refresh" : `as of ${clockTime(reported)}`}
      </span>
    </Button>
  );
}
