import type { CSSProperties } from "react";
import type { AccountWindow } from "../../../api/types.ts";
import { used } from "../../../screens/settings/accountText.ts";
import {
  axisOf,
  limitWarning,
  nearlyFull,
  percentPlace,
  placeOn,
  resetText,
  spanOf,
  splitByLength,
  type Axis,
} from "../../../screens/settings/limitTimeline.ts";
import { engineColor, engineInk } from "../../../screens/settings/usageSplit.ts";
import { SELECTED, type LimitGroup } from "../../../store/usageMeter.ts";
import { EngineMark } from "../../../ui/EngineMark.tsx";
import { WarningMark } from "../../../ui/usage/WarningMark.tsx";
import { Button } from "../../ui/controls.tsx";

interface Column {
  key: "short" | "long";
  axis: Axis | null;
}

const at = (place: number) => `${String(100 * place)}%`;

/**
 * Every account's limits as windows on a clock (B177.8.9): the short windows on an axis of
 * hours and the long ones on an axis of days, each from its start to its reset, filled as
 * far as it is used, with one line through them all at "now".
 */
export function LimitsTimeline({
  groups,
  now,
  onReset,
}: {
  groups: LimitGroup[];
  now: Date;
  onReset: (accountId: string) => void;
}) {
  const rows = groups.map((group) => ({ group, ...splitByLength(group.limits) }));
  const columns: Column[] = [
    { key: "short" as const, unit: "hour" as const },
    { key: "long" as const, unit: "day" as const },
  ].flatMap(({ key, unit }) => {
    const windows = rows.flatMap((row) => row[key]);
    return windows.length === 0 ? [] : [{ key, axis: axisOf(windows, unit, now) }];
  });
  return (
    <div className={`dku-lines cols${String(columns.length)}`}>
      {columns.some((c) => c.axis !== null) && (
        <div className="dku-acct dku-axis" aria-hidden="true">
          <span />
          {columns.map(({ key, axis }) => (
            <div key={key}>
              {axis?.ticks.map((tick) => (
                <span
                  key={tick.at}
                  className={tick.current ? "current" : undefined}
                  style={{ left: at(tick.at) }}
                >
                  {tick.label}
                </span>
              ))}
            </div>
          ))}
        </div>
      )}
      {rows.map(({ group, ...windows }) => (
        <section
          key={group.id}
          className="dku-acct"
          aria-label={group.title}
          style={
            {
              "--engine": engineColor(group.provider),
              "--ink": engineInk(group.provider),
            } as CSSProperties
          }
        >
          <div className="dku-name">
            <EngineMark provider={group.provider} size={14} />
            <div>
              <h3 title={group.title}>{group.title}</h3>
              {group.plan !== null && <small>{group.plan}</small>}
              {group.selected && <small>{SELECTED}</small>}
              {group.resettable && group.limits.some(nearlyFull) && (
                <Button
                  aria-label={`Reset in Terminal for ${group.title}`}
                  onClick={() => {
                    onReset(group.id);
                  }}
                >
                  Reset in Terminal
                </Button>
              )}
            </div>
          </div>
          {columns.map(({ key, axis }) => (
            <div key={key} className="dku-cell">
              {axis !== null && <i className="dku-now" style={{ left: at(axis.now) }} />}
              {windows[key].map((window) => (
                <LimitWindow
                  key={window.label}
                  title={group.title}
                  window={window}
                  axis={axis}
                  now={now}
                />
              ))}
            </div>
          ))}
          {group.limits.length === 0 && <p className="us-quiet dku-none">Not reported yet</p>}
        </section>
      ))}
    </div>
  );
}

/** One window: its track from start to reset, the used part, its percentage and its reset. */
function LimitWindow({
  title,
  window,
  axis,
  now,
}: {
  title: string;
  window: AccountWindow;
  axis: Axis | null;
  now: Date;
}) {
  const percent = used(window);
  const span = spanOf(window);
  // A window without a known start spans the column: it has no place on the clock.
  const start = span === null || axis === null ? 0 : placeOn(axis, span.start);
  const end = span === null || axis === null ? 1 : placeOn(axis, span.end);
  const fill = { start, end: start + ((end - start) * percent) / 100 };
  const label = percentPlace(fill, axis?.now ?? null);
  const warning = limitWarning(window, now);
  return (
    <div className="dku-window">
      <div
        className="dku-lane"
        role="meter"
        aria-label={`${title} ${window.label} used`}
        aria-valuenow={percent}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <span
          className={warning === null ? "us-track" : "us-track full"}
          style={{ left: at(start), width: at(end - start) }}
        >
          <i style={{ width: `${String(percent)}%` }} />
        </span>
        <b className={label.inside ? "inside" : undefined} style={{ left: at(label.at) }}>
          {percent}%
        </b>
      </div>
      {warning !== null && (
        <div className="dku-under us-warn">
          <i style={{ flexBasis: at(start) }} />
          <span>
            <WarningMark />
            {warning}
          </span>
        </div>
      )}
      <div className="dku-under">
        <i style={{ flexBasis: at(start) }} />
        <span>{resetText(window, now)}</span>
      </div>
    </div>
  );
}
