import { useRef, useState, type ReactNode, type Ref } from "react";
import { ModelList } from "../../ui/options/ModelList.tsx";
import { moveFocus } from "../../ui/options/moveFocus.ts";
import type { ModelSection } from "../../store/selectors.ts";
import { Popover } from "../ui/Popover.tsx";

/** What the button that opens the list takes. */
export interface PickerTrigger {
  ref: Ref<HTMLButtonElement>;
  type: "button";
  "aria-haspopup": "dialog";
  "aria-expanded": boolean;
  onClick: () => void;
}

interface Props {
  label: string;
  sections: () => ModelSection[];
  provider: string;
  model: string | null;
  onPick: (model: string, provider: string) => void;
  canRunOn?: (provider: string) => boolean;
  side?: "above" | "below";
  children: (trigger: PickerTrigger) => ReactNode;
}

/** The composer's model list on a button of its own (B177.8.12); choosing a model closes it. */
export function ModelPicker({
  label,
  sections,
  provider,
  model,
  onPick,
  canRunOn,
  side = "below",
  children,
}: Props) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const close = () => {
    setOpen(false);
  };
  return (
    <>
      {children({
        ref: anchor,
        type: "button",
        "aria-haspopup": "dialog",
        "aria-expanded": open,
        onClick: () => {
          setOpen(!open);
        },
      })}
      {open && (
        <Popover
          anchor={anchor}
          label={label}
          side={side}
          align="end"
          className="op-pop"
          onClose={close}
        >
          <div className="op-scroll" onKeyDown={moveFocus}>
            <ModelList
              sections={sections()}
              provider={provider}
              model={model}
              {...(canRunOn === undefined ? {} : { canRunOn })}
              onPick={(picked, engine) => {
                close();
                onPick(picked, engine);
              }}
            />
          </div>
        </Popover>
      )}
    </>
  );
}
