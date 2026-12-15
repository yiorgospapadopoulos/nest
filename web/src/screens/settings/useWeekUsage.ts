import { useEffect, useState } from "react";
import type { UsagePeriod } from "../../api/types.ts";
import { useActions } from "../../store/context.ts";

/** This week's usage, for the tokens of each account; null until it is read. */
export function useWeekUsage(): UsagePeriod | null {
  const actions = useActions();
  const [period, setPeriod] = useState<UsagePeriod | null>(null);
  useEffect(() => {
    let live = true;
    void actions.accountsWeek().then((found) => {
      if (live) setPeriod(found);
    });
    return () => {
      live = false;
    };
  }, [actions]);
  return period;
}
