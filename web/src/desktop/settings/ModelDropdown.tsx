import type { CSSProperties } from "react";
import { isLocalModel } from "../../api/payloads.ts";
import { ModelMark } from "../../ui/options/ModelList.tsx";
import type { ModelSection } from "../../store/selectors.ts";
import { ModelPicker } from "../chat/ModelPicker.tsx";
import { DropChevron } from "./rows.tsx";

/** A settings dropdown of the models, with the engine's mark, opening the composer's list. */
export function ModelDropdown({
  title,
  provider,
  model,
  sections,
  disabled,
  onPick,
}: {
  title: string;
  provider: string;
  model: string | null;
  sections: () => ModelSection[];
  disabled: boolean;
  onPick: (model: string, provider: string) => void;
}) {
  return (
    <ModelPicker
      label="Model"
      sections={sections}
      provider={provider}
      model={model}
      onPick={onPick}
    >
      {(trigger) => (
        <button
          {...trigger}
          className="dks-drop"
          style={{ "--w": "160px" } as CSSProperties}
          aria-label={`Model: ${title}`}
          disabled={disabled}
        >
          {!disabled && <ModelMark provider={provider} local={isLocalModel(model)} />}
          <span>{title}</span>
          <DropChevron />
        </button>
      )}
    </ModelPicker>
  );
}
