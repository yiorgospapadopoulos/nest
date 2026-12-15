import { useState, type PointerEvent } from "react";
import type { PeriodUnit, UsageBar } from "../../api/types.ts";
import { tokens } from "../../format.ts";
import { barBlocks, type SplitEngine } from "../../screens/settings/usageSplit.ts";
import { barLabel, barTip } from "../../screens/settings/usageText.ts";
import "./usage.css";

interface Props {
  unit: PeriodUnit;
  bars: UsageBar[];
  engines: SplitEngine[];
  now: Date;
  // The popover's small columns: one letter under each, and no totals.
  small?: boolean;
}

/**
 * A period's tokens over time (B177.8.9): a column per hour, day or month, its engines
 * stacked in their colours and each engine split into its models' shades. Resting on a
 * column, or touching it, lists its numbers.
 */
export function UsageColumns({ unit, bars, engines, now, small = false }: Props) {
  const [picked, setPicked] = useState<number | null>(null);
  const peak = Math.max(1, ...bars.map((b) => b.tokens));
  const columns = bars.map((bar) => ({ bar, blocks: barBlocks(bar, engines) }));
  const tip = picked === null ? undefined : columns[picked];
  // The tip stands beside its column, on the side with more room.
  const column = picked ?? 0;
  const tipRight = small || column < bars.length / 2;
  const place = (columns: number) =>
    `min(${String((100 * columns) / Math.max(1, bars.length))}% + 4px, 100% - 190px)`;
  // A mouse picks what it rests on; a touch picks its column, slides across, and clears it
  // with a second tap.
  const pick = (event: PointerEvent<HTMLDivElement>, toggle: boolean) => {
    const box = event.currentTarget.getBoundingClientRect();
    if (bars.length === 0 || box.width <= 0) return;
    const at = Math.floor(((event.clientX - box.left) / box.width) * bars.length);
    const index = Math.min(bars.length - 1, Math.max(0, at));
    setPicked(toggle && index === picked ? null : index);
  };
  const totals = !small && (unit === "week" || unit === "year");
  return (
    <div className={small ? "us-cols small" : `us-cols ${unit}`}>
      {tip !== undefined && (
        <div
          className="us-tip"
          style={tipRight ? { left: place(column + 1) } : { right: place(bars.length - column) }}
        >
          <b>{barTip(unit, tip.bar)}</b>
          {tip.blocks
            .filter((block) => block.provider !== "")
            .map((block) => (
              <span key={block.provider}>
                <i className="us-dot" style={{ background: block.color }} />
                {block.title}
                <em>{tokens(block.tokens)}</em>
              </span>
            ))}
        </div>
      )}
      <div
        className="us-plot"
        role="group"
        aria-label="Tokens over the period"
        onPointerDown={(event) => {
          if (event.pointerType !== "mouse") pick(event, true);
        }}
        onPointerMove={(event) => {
          if (event.pointerType === "mouse" || event.buttons !== 0) pick(event, false);
        }}
        onPointerLeave={(event) => {
          if (event.pointerType === "mouse") setPicked(null);
        }}
      >
        {columns.map(({ bar, blocks }, index) => {
          const label = barLabel(unit, bar);
          const future = new Date(bar.start).getTime() > now.getTime();
          return (
            <div
              key={bar.start}
              className={picked === null || picked === index ? "us-col" : "us-col dim"}
              role="img"
              aria-label={[
                barTip(unit, bar),
                ...blocks
                  .filter((b) => b.provider !== "")
                  .map((b) => `${b.title} ${tokens(b.tokens)}`),
              ].join(", ")}
            >
              <div className="us-well">
                <div
                  className="us-stack"
                  style={{ height: `${String((100 * bar.tokens) / peak)}%` }}
                >
                  {blocks.map((block) => (
                    <span
                      key={block.provider}
                      className="us-block"
                      style={{ flexGrow: block.tokens }}
                    >
                      {block.shades.map((shade) => (
                        <i
                          key={shade.key}
                          style={{ flexGrow: shade.tokens, background: shade.color }}
                        />
                      ))}
                    </span>
                  ))}
                </div>
              </div>
              <span className="us-day">{small ? label.slice(0, 1) : label}</span>
              {totals && <small>{future || bar.tokens === 0 ? "" : tokens(bar.tokens)}</small>}
            </div>
          );
        })}
      </div>
    </div>
  );
}
