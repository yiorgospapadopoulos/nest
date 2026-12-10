import { tokens } from "../../../format.ts";
import { chatParts, splitEngines } from "../../../screens/settings/usageSplit.ts";
import {
  isoDay,
  periodRange,
  periodTitle,
  pixieRows,
  probesLine,
  projectRows,
  stepDate,
  UNITS,
} from "../../../screens/settings/usageText.ts";
import { useUsage } from "../../../screens/settings/useUsage.ts";
import type { UsagePeriod as Period } from "../../../api/types.ts";
import { useStore } from "../../../store/context.ts";
import { Icon } from "../../../ui/Icon.tsx";
import { EngineList } from "../../../ui/usage/EngineList.tsx";
import { ProjectBars } from "../../../ui/usage/ProjectBars.tsx";
import { UsageColumns } from "../../../ui/usage/UsageColumns.tsx";
import { Sprite } from "../../pixies/Sprite.tsx";
import { Button, Segmented } from "../../ui/controls.tsx";

/**
 * The tokens of a day, week, month or year (B177.8.9): columns in the engines' colours
 * beside the engines and their models, then the projects, pixies and chats that used them.
 */
export function UsagePeriod({ now }: { now: Date }) {
  const { actions } = useStore();
  const { unit, date, period } = useUsage(now);
  const current = period?.current ?? periodRange(unit, date).end >= isoDay(now);
  const engines = splitEngines(period?.engines ?? []);
  return (
    <>
      <section className="dku-period" aria-label="Tokens">
        <div className="dku-bar">
          <Segmented
            label="Period"
            value={unit}
            options={UNITS.map((u) => ({ value: u.value, label: u.label }))}
            onChange={(value) => {
              actions.viewUsage(value, null);
            }}
          />
          <div className="dku-nav">
            <Button
              kind="plain"
              iconOnly
              aria-label="Previous"
              onClick={() => {
                actions.viewUsage(unit, stepDate(unit, date, -1));
              }}
            >
              <Icon name="chevl" />
            </Button>
            <b aria-live="polite">{periodTitle(unit, date, now)}</b>
            <Button
              kind="plain"
              iconOnly
              aria-label="Next"
              disabled={current}
              onClick={() => {
                actions.viewUsage(unit, stepDate(unit, date, 1));
              }}
            >
              <Icon name="chevr" />
            </Button>
          </div>
        </div>
        <div className="dku-chart">
          <UsageColumns
            key={`${unit} ${date}`}
            unit={unit}
            bars={period?.bars ?? []}
            engines={engines}
            now={now}
          />
          {period === null ? (
            <p className="us-quiet">Loading</p>
          ) : (
            <EngineList engines={engines} total={period.tokens.total} chats={period.sessions} />
          )}
        </div>
      </section>
      {period !== null && period.tokens.total > 0 && <WhatUsedIt period={period} />}
    </>
  );
}

/** Projects split by engine, beside the pixies and the chats; what kind of tokens below. */
function WhatUsedIt({ period }: { period: Period }) {
  const { state } = useStore();
  const { tokens: all } = period;
  const pixies = pixieRows(period.pixies ?? []);
  const probes = probesLine(period.probes);
  const kinds = [
    ["Cache read", all.cache_read_input_tokens],
    ["Cache write", all.cache_creation_input_tokens],
    ["Output", all.output_tokens],
    ["Input", all.input_tokens],
  ] as const;
  return (
    <>
      <div className="dku-who">
        <section aria-labelledby="dku-projects">
          <h2 id="dku-projects">Projects</h2>
          <ProjectBars projects={projectRows(period)} />
        </section>
        <div>
          {pixies.length > 0 && (
            <section aria-labelledby="dku-pixies">
              <h2 id="dku-pixies">Pixies</h2>
              {pixies.map((used) => {
                const pixie = used.id === null ? undefined : state.pixies[used.id];
                return (
                  <div key={used.id ?? used.name} className="dku-line">
                    <span className="dku-face">
                      {pixie !== undefined && (
                        <Sprite mascot={pixie.mascot} color={pixie.color} size={16} />
                      )}
                    </span>
                    <span>{used.name}</span>
                    <span className="us-num">{tokens(used.tokens)}</span>
                  </div>
                );
              })}
            </section>
          )}
          <section aria-labelledby="dku-chats">
            <h2 id="dku-chats">Chats</h2>
            {chatParts(period).map((part) => (
              <div key={part.label} className="dku-line">
                <span>{part.label}</span>
                <span className="us-num">{tokens(part.tokens)}</span>
              </div>
            ))}
          </section>
        </div>
      </div>
      <div className="dku-kinds">
        {kinds.map(([label, used]) => (
          <span key={label}>
            {label} <em>{tokens(used)}</em>
          </span>
        ))}
        {probes !== null && <span>{probes}</span>}
      </div>
    </>
  );
}
