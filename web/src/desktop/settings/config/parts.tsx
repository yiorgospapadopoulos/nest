import type { MouseEvent, ReactNode } from "react";
import { Helped } from "../rows.tsx";
import "./config.css";

// The pieces Instructions and tools, its sheets and Accounts share.

/** A row under a row, indented: a skill, a server, a plugin. */
export function ConfigSubRow({
  children,
  onContextMenu,
}: {
  children: ReactNode;
  onContextMenu?: (event: MouseEvent<HTMLElement>) => void;
}) {
  return (
    <div className="dkc-sub" onContextMenu={onContextMenu}>
      {children}
    </div>
  );
}

export function EmptyLine({ text }: { text: string }) {
  return <p className="dkc-empty">{text}</p>;
}

/** The chevron of a fold, pointing down while open. */
export function FoldChevron({ open }: { open: boolean }) {
  return (
    <svg className={open ? "dkc-chev on" : "dkc-chev"} viewBox="0 0 10 10" aria-hidden="true">
      <path d="M2.2 3.8 5 6.6l2.8-2.8" />
    </svg>
  );
}

/** A box, for a plugin. */
export function BoxGlyph() {
  return (
    <svg className="dkc-glyph" viewBox="0 0 16 16" aria-hidden="true">
      <path d="m8 1.8 5.8 3v6.4L8 14.2l-5.8-3V4.8z" />
      <path d="m2.2 4.8 5.8 3 5.8-3M8 7.8v6.4" />
    </svg>
  );
}

export type StatusTone = "review" | "waiting" | "failed" | "running" | "done";

/** A status as the Mac's StatusLabel: a dot, filled or hollow, and the word in its tone. */
export function StatusLabel({
  tone,
  label,
  help,
  hollow = false,
}: {
  tone: StatusTone;
  label: string;
  // Shown while the pointer rests on the word.
  help?: string | undefined;
  hollow?: boolean;
}) {
  return (
    <span className={`dkc-status t-${tone}`}>
      <i className={hollow ? "hollow" : undefined} aria-hidden="true" />
      <Helped help={help}>{label}</Helped>
    </span>
  );
}

/** A label on the left of a form's field, as ConfigurationSheets.swift's FormLine. */
export function FormLine({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="dkc-form-line">
      <span>{label}</span>
      <div>{children}</div>
    </div>
  );
}

/** A few lines of plain text in mono, such as arguments. */
export function LinesField({
  placeholder,
  value,
  onChange,
}: {
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <textarea
      className="dkc-lines"
      aria-label={placeholder}
      placeholder={placeholder}
      spellCheck={false}
      autoComplete="off"
      value={value}
      onChange={(event) => {
        onChange(event.target.value);
      }}
    />
  );
}

/** A checkbox in the accent, with its label. */
export function Checkbox({
  on,
  label,
  onToggle,
}: {
  on: boolean;
  label: string;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={on}
      className={on ? "dkc-checkbox on" : "dkc-checkbox"}
      onClick={onToggle}
    >
      <i aria-hidden="true">
        <svg viewBox="0 0 12 12">
          <path d="M2.8 6.2 5 8.4l4.2-4.8" />
        </svg>
      </i>
      {label}
    </button>
  );
}

/** A few choices side by side, the chosen one in the accent, as the sheets' SegmentPicker. */
export function SegmentPicker<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly (readonly [T, string])[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div className="dkc-seg" role="radiogroup" aria-label={label}>
      {options.map(([option, title]) => (
        <button
          key={option}
          type="button"
          role="radio"
          aria-checked={option === value}
          className={option === value ? "on" : undefined}
          onClick={() => {
            onChange(option);
          }}
        >
          {title}
        </button>
      ))}
    </div>
  );
}
