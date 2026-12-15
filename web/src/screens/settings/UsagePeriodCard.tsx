import { useActions } from "../../store/context.ts";
import { Icon } from "../../ui/Icon.tsx";
import { EngineList } from "../../ui/usage/EngineList.tsx";
import { UsageColumns } from "../../ui/usage/UsageColumns.tsx";
import { LinkRow, Section } from "./rows.tsx";
import { splitEngines } from "./usageSplit.ts";
import { UNITS, isoDay, periodRange, periodTitle, stepDate } from "./usageText.ts";
import { useUsage } from "./useUsage.ts";

/** The tokens Nest counted: a day, week, month or year at a time, by engine and model (B84). */
export function UsagePeriodCard({ onDetails }: { onDetails: () => void }) {
  const actions = useActions();
  const today = new Date();
  const { unit, date, period } = useUsage(today);
  // Until the Mac answers, this phone's calendar says whether the period is the current one.
  const current = period?.current ?? periodRange(unit, date).end >= isoDay(today);
  const engines = splitEngines(period?.engines ?? []);

  return (
    <Section className="useq">
      <div className="pad uper">
        <div className="mseg useg" role="group" aria-label="Period">
          {UNITS.map((u) => (
            <button
              key={u.value}
              aria-pressed={u.value === unit}
              onClick={() => {
                actions.viewUsage(u.value, null);
              }}
            >
              {u.label}
            </button>
          ))}
        </div>
        <div className="unav">
          <button
            className="ib"
            aria-label="Previous period"
            onClick={() => {
              actions.viewUsage(unit, stepDate(unit, date, -1));
            }}
          >
            <Icon name="chevl" />
          </button>
          <b aria-live="polite">{periodTitle(unit, date, today)}</b>
          <button
            className="ib"
            aria-label="Next period"
            disabled={current}
            onClick={() => {
              actions.viewUsage(unit, stepDate(unit, date, 1));
            }}
          >
            <Icon name="chevr" />
          </button>
        </div>
        <UsageColumns
          key={`${unit} ${date}`}
          unit={unit}
          bars={period?.bars ?? []}
          engines={engines}
          now={today}
        />
        {period !== null && (
          <EngineList engines={engines} total={period.tokens.total} chats={period.sessions} />
        )}
      </div>
      <LinkRow icon={null} label="Details" onOpen={onDetails} />
    </Section>
  );
}
