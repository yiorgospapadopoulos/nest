import { Icon } from "../../ui/Icon.tsx";
import { ActionSheet } from "../../ui/Sheet.tsx";
import type { Option } from "./options.ts";

/** An on/off row under the choices, such as the permission sheet's sandbox (B177.2). */
export interface SheetToggle {
  label: string;
  hint?: string;
  on: boolean;
  onChange: (on: boolean) => void;
}

interface Props {
  title: string;
  options: Option<string>[];
  value: string | null;
  onPick: (value: string) => void;
  onClose: () => void;
  toggle?: SheetToggle | null;
}

export function PickerSheet({ title, options, value, onPick, onClose, toggle = null }: Props) {
  return (
    <ActionSheet label={title} title={<b>{title}</b>} onClose={onClose}>
      {options.map((option) => (
        <button
          key={option.value}
          className="asi"
          role="menuitemradio"
          aria-checked={option.value === value}
          data-autofocus={option.value === value ? true : undefined}
          onClick={() => {
            onPick(option.value);
            onClose();
          }}
        >
          <span>
            <span>{option.label}</span>
            {option.hint !== undefined && <small>{option.hint}</small>}
          </span>
          <Icon name="check" className="ck2" />
        </button>
      ))}
      {toggle !== null && (
        <button
          className="asi asep"
          role="menuitemcheckbox"
          aria-checked={toggle.on}
          onClick={() => {
            toggle.onChange(!toggle.on);
          }}
        >
          <span>
            <span>{toggle.label}</span>
            {toggle.hint !== undefined && <small>{toggle.hint}</small>}
          </span>
          <Icon name="check" className="ck2" />
        </button>
      )}
    </ActionSheet>
  );
}
