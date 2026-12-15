import type { ReactNode } from "react";
import "./plots.css";

// What Settings draws beside its words (B177.8.9): a limit's bar and what each choice allows.

/** A thin bar of how much is used, in the colour of who uses it. */
export function Level({ value, color }: { value: number; color: string }) {
  const percent = Math.max(0, Math.min(100, value));
  return (
    <span
      className="pl-level"
      style={{ background: `color-mix(in srgb, ${color} 22%, transparent)` }}
      aria-hidden="true"
    >
      <i style={{ width: `${String(percent)}%`, background: color }} />
    </span>
  );
}

/** What each choice of a setting allows, side by side. */
export function Compare({
  choices,
  rows,
}: {
  choices: readonly { label: string }[];
  rows: readonly { label: string; values: readonly ReactNode[] }[];
}) {
  return (
    <table className="pl-compare">
      <thead>
        <tr>
          <td />
          {choices.map((choice) => (
            <th key={choice.label} scope="col">
              {choice.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.label}>
            <th scope="row">{row.label}</th>
            {row.values.map((value, index) => (
              <td key={index}>{value}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
