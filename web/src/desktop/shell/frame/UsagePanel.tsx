import { useEffect, useState } from "react";
import type { UsagePeriod } from "../../../api/types.ts";
import { tokens } from "../../../format.ts";
import { splitEngines } from "../../../screens/settings/usageSplit.ts";
import { isoDay, periodTitle } from "../../../screens/settings/usageText.ts";
import { useActions, useStore } from "../../../store/context.ts";
import { limitGroups } from "../../../store/usageMeter.ts";
import { Icon } from "../../../ui/Icon.tsx";
import { LimitRows } from "../../../ui/usage/LimitRows.tsx";
import { UsageColumns } from "../../../ui/usage/UsageColumns.tsx";
import { Button } from "../../ui/controls.tsx";
import { useMinute } from "./clock.ts";
import { UsageRefresh } from "./UsageRefresh.tsx";

/**
 * The usage popover, as the Mac's (B177.8.9): the limits of the accounts the top bar shows,
 * then this week's tokens as columns in the engines' colours. Settings > Usage has the rest.
 */
export function UsagePanel({
  onReset,
  onAll,
}: {
  // Asks to open Claude Code's limit reset for the account with this id.
  onReset: (accountId: string) => void;
  onAll: () => void;
}) {
  const { state, actions } = useStore();
  const now = useMinute();
  const { accounts, usageMeter } = state.settings;
  const groups = accounts === null ? [] : limitGroups(accounts, usageMeter);
  useEffect(() => {
    if (accounts === null) void actions.loadAccounts();
  }, [accounts, actions]);
  return (
    <div className="fr-usage">
      <div className="fr-uhead">
        <b>Usage</b>
        <UsageRefresh windows={groups.flatMap((g) => g.limits)} now={now} />
      </div>
      {accounts === null && <p className="us-quiet">Loading</p>}
      {groups.map((group) => (
        <LimitRows
          key={group.id}
          group={group}
          now={now}
          action={
            group.resettable && (
              <Button
                aria-label={`Reset in Terminal for ${group.title}`}
                onClick={() => {
                  onReset(group.id);
                }}
              >
                Reset in Terminal
              </Button>
            )
          }
        />
      ))}
      <Week now={now} />
      <button type="button" className="fr-uopen" onClick={onAll}>
        All usage
        <Icon name="chevr" />
      </button>
    </div>
  );
}

/** This week's small columns beside each engine's total. */
function Week({ now }: { now: Date }) {
  const actions = useActions();
  const [period, setPeriod] = useState<UsagePeriod | null>(null);
  const today = isoDay(now);
  useEffect(() => {
    let shown = true;
    void actions.weekUsage(today).then((week) => {
      if (shown) setPeriod(week);
    });
    return () => {
      shown = false;
    };
  }, [actions, today]);
  const engines = splitEngines(period?.engines ?? []);
  return (
    <section className="fr-uweek" aria-label="This week">
      <div className="fr-uhead">
        <b>{periodTitle("week", today, now)}</b>
        <b className="us-num">{period === null ? "-" : tokens(period.tokens.total)}</b>
      </div>
      <div className="fr-ucolumns">
        <UsageColumns unit="week" bars={period?.bars ?? []} engines={engines} now={now} small />
        <ul aria-label="By engine">
          {engines.map((engine) => (
            <li key={engine.provider}>
              <i className="us-dot" style={{ background: engine.color }} />
              <span>{engine.title}</span>
              <span className="us-num">{tokens(engine.tokens)}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
