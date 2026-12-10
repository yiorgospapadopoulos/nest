import type { CSSProperties, ReactNode } from "react";
import type { AccountWindow } from "../../api/types.ts";
import { used } from "../../screens/settings/accountText.ts";
import {
  fullAround,
  limitWarning,
  nearlyFull,
  placeOn,
  resetText,
  spanOf,
  timeLeft,
} from "../../screens/settings/limitTimeline.ts";
import { resetTime } from "../../screens/settings/accountText.ts";
import { engineColor } from "../../screens/settings/usageSplit.ts";
import { SELECTED, type LimitGroup } from "../../store/usageMeter.ts";
import { EngineMark } from "../EngineMark.tsx";
import { WarningMark } from "./WarningMark.tsx";
import "./usage.css";

/**
 * One account's limits as short rows (B177.8.9): each window's name, its bar with a tick at
 * "now", the share used and the time to its reset. A window nearly full says when it runs
 * out at its pace so far, with `action` beside it. The popover and the phone show these.
 */
export function LimitRows({
  group,
  now,
  action,
}: {
  group: LimitGroup;
  now: Date;
  action?: ReactNode;
}) {
  const warned = group.limits.find(nearlyFull);
  return (
    <section
      className="us-limits"
      aria-label={group.title}
      style={{ "--engine": engineColor(group.provider) } as CSSProperties}
    >
      <h3>
        <EngineMark provider={group.provider} size={12} />
        <span>{group.title}</span>
        {group.selected && <small>{SELECTED}</small>}
      </h3>
      {group.limits.length === 0 && <p className="us-quiet">Not reported yet</p>}
      {group.limits.map((window) => (
        <LimitRow key={window.label} title={group.title} window={window} now={now} />
      ))}
      {warned !== undefined && (
        <div className="us-warn">
          <WarningMark />
          <span>{shortWarning(warned, now)}</span>
          {action}
        </div>
      )}
    </section>
  );
}

/** The row already says how much is used, so the line under it says when it runs out. */
function shortWarning(window: AccountWindow, now: Date): string | null {
  const full = fullAround(window, now);
  return full === null ? limitWarning(window, now) : `Full around ${resetTime(full, now)}`;
}

function LimitRow({ title, window, now }: { title: string; window: AccountWindow; now: Date }) {
  const percent = used(window);
  const span = spanOf(window);
  const full = nearlyFull(window);
  return (
    <div className={full ? "us-limit full" : "us-limit"} title={resetText(window, now)}>
      <span>{window.label}</span>
      <span
        className="us-bar"
        role="meter"
        aria-label={`${title} ${window.label} used`}
        aria-valuenow={percent}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <i style={{ width: `${String(percent)}%` }} />
        {span !== null && <em style={{ left: `${String(100 * placeOn(span, now.getTime()))}%` }} />}
      </span>
      <b>{percent}%</b>
      <small>{timeLeft(window, now) ?? (window.reset ? "Reset" : "")}</small>
    </div>
  );
}
