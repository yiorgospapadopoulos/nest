import { useId, type ReactNode } from "react";
import { Icon } from "../../ui/Icon.tsx";
import { WarningMark } from "../../ui/usage/WarningMark.tsx";

// The Settings pages' building blocks (B81): a bold section title over a group of rows, each
// row a label on the left and its control on the right, nothing more (B177.8.9).

/** A section: its title (if any), extra controls beside it, then its rows in a group. */
export function Section({
  title,
  mark,
  tools,
  className,
  children,
}: {
  title?: string;
  // Drawn before the title, such as an engine's mark on Accounts.
  mark?: ReactNode;
  tools?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section className={className} aria-labelledby={title === undefined ? undefined : id}>
      {title !== undefined && (
        <h2 className="pg-h">
          {mark}
          <span id={id}>{title}</span>
          {tools}
        </h2>
      )}
      <div className="lgrp gl">{children}</div>
    </section>
  );
}

/** Rows not loaded yet. */
export function Loading({ title }: { title?: string }) {
  return (
    <Section {...(title === undefined ? {} : { title })}>
      <div className="srow note">Loading...</div>
    </Section>
  );
}

/** A label and its control. */
export function Row({ label, children }: { label: ReactNode; children?: ReactNode }) {
  return (
    <div className="srow">
      <span className="slab">{label}</span>
      {children !== undefined && <div className="sctl">{children}</div>}
    </div>
  );
}

/** A risk, said in red with the warning sign. */
export function Warning({ text }: { text: string }) {
  return (
    <span className="swarn">
      <WarningMark />
      {text}
    </span>
  );
}

export type StatusTone = "ok" | "wait" | "run" | "bad" | "idle";

/** A status as a quiet coloured word, as the Mac's settings show it: no pill. */
export function Status({ tone, label }: { tone: StatusTone; label: string }) {
  return <span className={`sst ${tone}`}>{label}</span>;
}

export function SwitchRow({
  label,
  on,
  onToggle,
  disabled = false,
  warning,
}: {
  label: string;
  on: boolean;
  onToggle: () => void;
  disabled?: boolean;
  // What could go wrong, under the label.
  warning?: string;
}) {
  const id = useId();
  return (
    <Row
      label={
        <>
          <span id={id}>{label}</span>
          {warning !== undefined && <Warning text={warning} />}
        </>
      }
    >
      <button
        className="sw"
        role="switch"
        aria-checked={on}
        aria-labelledby={id}
        disabled={disabled}
        onClick={onToggle}
      />
    </Row>
  );
}

export interface Choice<T> {
  value: T;
  label: string;
}

/** A row with the system's list of choices; values are compared as text. */
export function SelectRow<T extends string | number | null>({
  label,
  value,
  choices,
  onChange,
  disabled = false,
}: {
  label: string;
  value: T;
  choices: readonly Choice<T>[];
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  const id = useId();
  const key = (v: T) => String(v);
  return (
    <div className="srow">
      <label htmlFor={id} className="slab">
        {label}
      </label>
      <select
        id={id}
        className="ssel"
        value={key(value)}
        disabled={disabled}
        onChange={(event) => {
          const picked = choices.find((c) => key(c.value) === event.target.value);
          if (picked !== undefined) onChange(picked.value);
        }}
      >
        {choices.map((c) => (
          <option key={key(c.value)} value={key(c.value)}>
            {c.label}
          </option>
        ))}
      </select>
    </div>
  );
}

/** A row with a segmented control; a long one goes under its label. */
export function SegRow<T>({
  label,
  value,
  choices,
  onChange,
  disabled = false,
  wide = false,
}: {
  label: string;
  value: T;
  choices: readonly Choice<T>[];
  onChange: (value: T) => void;
  disabled?: boolean;
  wide?: boolean;
}) {
  const id = useId();
  return (
    <div className={wide ? "srow col" : "srow"}>
      <span id={id} className="slab">
        {label}
      </span>
      <div className="mseg" role="group" aria-labelledby={id}>
        {choices.map((c) => (
          <button
            key={c.label}
            aria-pressed={c.value === value}
            disabled={disabled}
            onClick={() => {
              onChange(c.value);
            }}
          >
            {c.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** A tappable row that opens another page or a sheet, with a chevron. */
export function LinkRow({
  icon,
  label,
  value,
  onOpen,
}: {
  icon: ReactNode;
  label: string;
  // What is there now, before the chevron.
  value?: string | null;
  onOpen: () => void;
}) {
  return (
    <button className="srow slink" onClick={onOpen}>
      <span className="cn">
        {icon}
        <span>{label}</span>
      </span>
      {value != null && <span className="sval">{value}</span>}
      <Icon name="chevr" className="schev" />
    </button>
  );
}

/** A page's bar: back on the left, the title in the middle, anything else on the right. */
export function PageFrame({
  title,
  back,
  onBack,
  extra,
  children,
}: {
  title: string;
  back: string;
  onBack: () => void;
  extra?: ReactNode;
  children: ReactNode;
}) {
  return (
    <>
      <div className="snav">
        <button className="back" aria-label={`Back to ${back}`} onClick={onBack} autoFocus>
          <Icon name="chevl" />
          <span>{back}</span>
        </button>
        <h1 className="snt">{title}</h1>
        {extra}
      </div>
      {children}
    </>
  );
}
