import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { Icon, type IconName } from "../../ui/Icon.tsx";
import { usePlaced } from "../ui/floating.ts";
import { Menu } from "../ui/Menu.tsx";
import type { MenuEntry } from "../ui/menuItems.ts";
import { anchored } from "../ui/place.ts";
import { RenameField } from "../ui/RenameField.tsx";
import { Button, Toggle } from "../ui/controls.tsx";

// The Settings pages' building blocks, as the Mac's: a section title over rows separated by
// thin lines, each row a label on the left and its control on the right, with a value in the
// middle where one helps (B177.8.9). Only headings are bold.

// How long the pointer rests on a label before its help shows, about as a system tooltip.
const HELP_DELAY_MS = 500;

/**
 * Text that explains itself while the pointer rests on it (B173): no icon, and nothing to
 * see at rest. The system's own tooltip draws blank in the Linux app's web view
 * (`useNoTooltip`), so the help is drawn here. A touch shows none.
 */
export function Helped({ help, children }: { help?: string | undefined; children: ReactNode }) {
  const text = useRef<HTMLSpanElement>(null);
  const timer = useRef<number | null>(null);
  const [open, setOpen] = useState(false);
  const close = useCallback(() => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    setOpen(false);
  }, []);
  useEffect(() => close, [close]);
  // Scrolling moves the label from under the pointer without a leave.
  useEffect(() => {
    if (!open) return undefined;
    document.addEventListener("wheel", close, { capture: true, passive: true });
    return () => {
      document.removeEventListener("wheel", close, true);
    };
  }, [open, close]);
  if (help === undefined) return <>{children}</>;
  return (
    <span
      ref={text}
      className="dks-helped"
      aria-description={help}
      onPointerEnter={(event) => {
        if (event.pointerType === "touch" || timer.current !== null) return;
        timer.current = window.setTimeout(() => {
          setOpen(true);
        }, HELP_DELAY_MS);
      }}
      onPointerLeave={close}
      onPointerDown={close}
    >
      {children}
      {open && <HelpTip anchor={text} text={help} />}
    </span>
  );
}

/** The help itself, under its label and kept inside the window. */
function HelpTip({ anchor, text }: { anchor: RefObject<HTMLElement | null>; text: string }) {
  const tip = useRef<HTMLSpanElement>(null);
  const style = usePlaced(tip, (size, view) => {
    const box = anchor.current?.getBoundingClientRect();
    return anchored(
      {
        left: box?.left ?? 0,
        top: box?.top ?? 0,
        width: box?.width ?? 0,
        height: box?.height ?? 0,
      },
      size,
      view,
    );
  });
  return createPortal(
    <span ref={tip} className="dks-help" role="tooltip" style={style}>
      {text}
    </span>,
    document.body,
  );
}

interface SectionProps {
  title?: string;
  // Shown while the pointer rests on the title.
  help?: string;
  // Rows draw their own lines; other content, such as a list, goes in bare.
  bare?: boolean;
  // A quiet note at the title's far end, with its icon, such as "Drag to reorder".
  hint?: { icon?: IconName; text: string };
  // Controls at the title's far end, such as Add.
  tools?: ReactNode;
  children: ReactNode;
}

export function SettingsSection({
  title,
  help,
  bare = false,
  hint,
  tools,
  children,
}: SectionProps) {
  const id = useId();
  const titled = title !== undefined && title !== "";
  return (
    <section className="dks-sec" aria-labelledby={titled ? id : undefined}>
      {titled && (
        <div className="dks-sech">
          <h2 id={id}>
            <Helped help={help}>{title}</Helped>
          </h2>
          {hint !== undefined && (
            <span className="dks-hint">
              {hint.icon !== undefined && <Icon name={hint.icon} />}
              {hint.text}
            </span>
          )}
          {tools !== undefined && <span className="dks-tools">{tools}</span>}
        </div>
      )}
      {bare ? children : <div className="dks-rows">{children}</div>}
    </section>
  );
}

interface RowProps {
  label: ReactNode;
  // Shown while the pointer rests on the label.
  help?: string | undefined;
  // Before the label, such as a grip or an icon.
  leading?: ReactNode;
  // Names the control by the label.
  labelId?: string;
  // Between the label and the control: a few words, then a value or a bar.
  caption?: ReactNode;
  mid?: ReactNode;
  children?: ReactNode;
}

/** A label on the left, a value beside it where there is one, and its control on the right. */
export function SettingsRow({ label, help, leading, labelId, caption, mid, children }: RowProps) {
  const drawn = caption !== undefined || mid !== undefined;
  return (
    <div className={drawn ? "dks-row drawn" : "dks-row"}>
      <span className="dks-lab">
        {leading}
        <span id={labelId}>
          <Helped help={help}>{label}</Helped>
        </span>
      </span>
      {drawn && (
        <span className="dks-mid">
          {caption !== undefined && <span className="dks-cap">{caption}</span>}
          {mid !== undefined && <span className="dks-plot">{mid}</span>}
        </span>
      )}
      {children !== undefined && <span className="dks-ctl">{children}</span>}
    </div>
  );
}

/** A row with a switch named by its label. */
export function SwitchRow({
  label,
  on,
  onChange,
  disabled = false,
  help,
}: {
  label: string;
  help?: string;
  on: boolean;
  onChange: (on: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <SettingsRow label={label} help={help}>
      <Toggle checked={on} onChange={onChange} label={label} disabled={disabled} />
    </SettingsRow>
  );
}

interface ListRowProps {
  title: ReactNode;
  detail?: string | null;
  mono?: boolean;
  // A line under the detail in the wait colour, with the warning sign.
  warning?: string | null;
  // While set, the title is a field that edits it in place.
  rename?: { initial: string; done: (name: string | null) => void } | null;
  leading?: ReactNode;
  trailing?: ReactNode;
}

/** A list row: an icon, a title with an optional line under it, and its controls. */
export function SettingsListRow({
  title,
  detail,
  mono = false,
  warning,
  rename,
  leading,
  trailing,
}: ListRowProps) {
  return (
    <div className="dks-lrow">
      {leading}
      <span className="dks-ltext">
        {rename != null ? (
          <RenameField
            value={rename.initial}
            label="Name"
            className="dks-lrename"
            onCommit={(name) => {
              rename.done(name);
            }}
            onCancel={() => {
              rename.done(null);
            }}
          />
        ) : (
          <span className="dks-ltitle">{title}</span>
        )}
        {detail != null && detail !== "" && (
          <span className={mono ? "dks-ldetail mono" : "dks-ldetail"}>{detail}</span>
        )}
        {warning != null && warning !== "" && <WarningLine text={warning} />}
      </span>
      {trailing !== undefined && <span className="dks-ctl">{trailing}</span>}
    </div>
  );
}

/** A line in the wait colour with the warning sign. */
export function WarningLine({ text }: { text: string }) {
  return (
    <span className="dks-warn">
      <svg viewBox="0 0 12 12" aria-hidden="true">
        <path d="M6 1.5 11 10.5H1z" />
        <path d="M6 5v2.4M6 8.9v.1" />
      </svg>
      {text}
    </span>
  );
}

/** A round mark, filled while on: the one choice of several (B173). */
export function RadioMark({ on }: { on: boolean }) {
  return <span className={on ? "dks-radio on" : "dks-radio"} aria-hidden="true" />;
}

/** A boxed checkmark, filled while on: any of several choices. */
export function CheckBox({ on }: { on: boolean }) {
  return (
    <span className={on ? "dks-check on" : "dks-check"} aria-hidden="true">
      <svg viewBox="0 0 12 12">
        <path d="M2.8 6.2 5 8.4l4.2-4.8" />
      </svg>
    </span>
  );
}

/** A list's square badge: a letter or two, or an icon. */
export function Badge({ text, icon }: { text?: string; icon?: IconName }) {
  return (
    <span className="dks-badge" aria-hidden="true">
      {icon !== undefined ? <Icon name={icon} /> : text}
    </span>
  );
}

/** Text in the secondary colour beside a control, in mono for paths and addresses. */
export function Value({ text, mono = false }: { text: string; mono?: boolean }) {
  return <span className={mono ? "dks-val mono" : "dks-val"}>{text}</span>;
}

/** The tabs in a page's header, such as a project's. */
export function SettingsTabs<T extends string>({
  tabs,
  selection,
  onSelect,
  label,
}: {
  tabs: readonly (readonly [T, string])[];
  selection: T;
  onSelect: (tab: T) => void;
  label: string;
}) {
  return (
    <div className="dks-tabs" role="tablist" aria-label={label}>
      {tabs.map(([tab, title]) => (
        <button
          key={tab}
          role="tab"
          aria-selected={tab === selection}
          className={tab === selection ? "on" : undefined}
          onClick={() => {
            onSelect(tab);
          }}
        >
          {title}
        </button>
      ))}
    </div>
  );
}

/** A short failure line under a control. */
export function Failure({ text }: { text: string }) {
  return <p className="dks-fail">{text}</p>;
}

/** A quiet line of text inside a section, such as "Loading" or an empty list. */
export function Note({ children }: { children: ReactNode }) {
  return <p className="dks-note">{children}</p>;
}

/** A heading's quiet action with a plus, such as New skill. */
export function AddButton({
  title,
  label,
  onClick,
}: {
  title: string;
  // Names it where the title alone does not say what is added.
  label?: string;
  onClick: () => void;
}) {
  return (
    <Button kind="plain" className="dks-addb" aria-label={label} onClick={onClick}>
      <Icon name="plus" />
      {title}
    </Button>
  );
}

/** The chevron at a dropdown's far end. */
export function DropChevron() {
  return (
    <svg className="dks-dropc" viewBox="0 0 10 10" aria-hidden="true">
      <path d="M2.2 3.8 5 6.6l2.8-2.8" />
    </svg>
  );
}

/**
 * The Mac's DropdownMenu (DropdownMenu.swift): a small soft button with the value and a
 * chevron, opening an anchored menu of the choices.
 */
export function Dropdown({
  label,
  title,
  items,
  width,
  mark,
  disabled = false,
}: {
  // Names the menu and the button for assistive technology.
  label: string;
  title: string;
  items: MenuEntry[] | (() => MenuEntry[]);
  // The button fits its text unless it is given one.
  width?: number;
  // Before the text, such as an engine's mark.
  mark?: ReactNode;
  disabled?: boolean;
}) {
  return (
    <Menu label={label} items={items} align="end">
      {(trigger) => (
        <button
          {...trigger}
          type="button"
          className="dks-drop"
          style={
            width === undefined ? undefined : ({ "--w": `${String(width)}px` } as CSSProperties)
          }
          aria-label={`${label}: ${title}`}
          disabled={disabled}
        >
          {mark}
          <span>{title}</span>
          <DropChevron />
        </button>
      )}
    </Menu>
  );
}
