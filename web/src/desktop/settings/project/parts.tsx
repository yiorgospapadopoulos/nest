import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Button, TextField } from "../../ui/controls.tsx";
import { useOverlay, useRestoreFocus } from "../../ui/floating.ts";
import { SettingsRow } from "../rows.tsx";
import "../../sheets/sheets.css";
import "../config/config.css";
import "./project.css";

// A project page's controls, as ProjectPage.swift's lists and AddField and the Mac's
// DropdownMenu and text alert.

/** What a worktree gets: each in mono with its remove button, then what Nest suggests. */
export function ItemList({
  items,
  onRemove,
  suggested = [],
  onTake,
  children,
}: {
  items: readonly string[];
  onRemove: (index: number, item: string) => void;
  suggested?: readonly string[];
  onTake?: (item: string) => void;
  // The field that adds one, while it is open.
  children?: ReactNode;
}) {
  return (
    <span className="dkp-items">
      {items.map((item, index) => (
        <span key={`${String(index)}:${item}`} className="dkp-item">
          <code title={item}>{item}</code>
          <button
            type="button"
            title="Remove"
            aria-label={`Remove ${item}`}
            onClick={() => {
              onRemove(index, item);
            }}
          >
            <svg viewBox="0 0 8 8" aria-hidden="true">
              <path d="m1 1 6 6m0-6-6 6" />
            </svg>
          </button>
        </span>
      ))}
      {suggested.map((item) => (
        <span key={item} className="dkp-item idea">
          <code title={item}>{item}</code>
          <span>suggested</span>
          <Button
            aria-label={`Link ${item}`}
            onClick={() => {
              onTake?.(item);
            }}
          >
            Link it
          </Button>
        </span>
      ))}
      {children}
    </span>
  );
}

/** A field with Add; Return adds too, and Escape puts it away. */
export function AddField({
  placeholder,
  label,
  onAdd,
  onClose,
}: {
  placeholder: string;
  label: string;
  // Whether it was added, which empties the field.
  onAdd: (text: string) => boolean;
  onClose: () => void;
}) {
  const [text, setText] = useState("");
  const form = useRef<HTMLFormElement>(null);
  useLayoutEffect(() => {
    form.current?.querySelector("input")?.focus({ preventScroll: true });
  }, []);
  const add = () => {
    if (text.trim() !== "" && onAdd(text)) setText("");
  };
  return (
    <form
      ref={form}
      className="dkp-add"
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }}
      onSubmit={(event) => {
        event.preventDefault();
        add();
      }}
    >
      <TextField mono label={label} placeholder={placeholder} value={text} onChange={setText} />
      <Button type="submit" disabled={text.trim() === ""}>
        Add
      </Button>
    </form>
  );
}

/** A row whose button is its short text in mono, or `unset` while there is none. */
export function TextRow({
  label,
  help,
  value,
  unset,
  message,
  placeholder,
  mid,
  disabled = false,
  onSave,
}: {
  label: string;
  // Shown while the pointer rests on the label.
  help?: string;
  value: string | null;
  unset: string;
  // The line under the alert's title.
  message: string;
  placeholder: string;
  // What the text leads to, between the label and the button.
  mid?: ReactNode;
  disabled?: boolean;
  onSave: (text: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  return (
    <SettingsRow label={label} help={help} mid={mid}>
      <Button
        className={value === null ? undefined : "dkp-mono"}
        aria-label={`Change ${label}`}
        title={value ?? undefined}
        disabled={disabled}
        onClick={() => {
          setEditing(true);
        }}
      >
        <span>{value ?? unset}</span>
      </Button>
      {editing && (
        <TextAlert
          title={label}
          message={message}
          placeholder={placeholder}
          initial={value ?? ""}
          onSave={onSave}
          onClose={() => {
            setEditing(false);
          }}
        />
      )}
    </SettingsRow>
  );
}

/**
 * The Mac's alert with a text field: the title, the field, the line under it, Cancel and
 * Save. Return saves; Escape or Ctrl+W cancels.
 */
export function TextAlert({
  title,
  message,
  placeholder,
  initial,
  onSave,
  onClose,
}: {
  title: string;
  message: string;
  placeholder: string;
  initial: string;
  onSave: (text: string) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState(initial);
  const box = useRef<HTMLFormElement>(null);
  useRestoreFocus();
  useOverlay(onClose);
  useLayoutEffect(() => {
    const field = box.current?.querySelector("input");
    field?.focus({ preventScroll: true });
    field?.select();
  }, []);
  return createPortal(
    <div
      className="dks-alertscrim"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <form
        ref={box}
        className="dks-alert"
        role="alertdialog"
        aria-modal="true"
        aria-label={title}
        onKeyDown={(event) => {
          if (event.key !== "Escape") return;
          event.preventDefault();
          event.stopPropagation();
          onClose();
        }}
        onSubmit={(event) => {
          event.preventDefault();
          onClose();
          onSave(text);
        }}
      >
        <h2>{title}</h2>
        <p>{message}</p>
        <TextField
          className="dkp-alert-field"
          mono
          label={title}
          placeholder={placeholder}
          value={text}
          onChange={setText}
        />
        <div className="dks-alertb">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" kind="primary">
            Save
          </Button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
