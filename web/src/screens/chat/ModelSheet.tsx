import type { ModelSection } from "../../store/selectors.ts";
import { ActionSheet } from "../../ui/Sheet.tsx";
import { ModelList } from "../../ui/options/ModelList.tsx";
import { moveFocus } from "../../ui/options/moveFocus.ts";
import { PICKER_TITLES } from "./options.ts";

interface Props {
  sections: ModelSection[];
  // The engine and model now.
  provider: string;
  model: string | null;
  onPick: (model: string, provider: string) => void;
  canRunOn?: (provider: string) => boolean;
  onClose: () => void;
}

/** The options panel's model list in a sheet of its own; choosing a model closes it. */
export function ModelSheet({ onPick, onClose, ...list }: Props) {
  return (
    <ActionSheet label={PICKER_TITLES.model} panel onClose={onClose}>
      <div className="op-scroll" onKeyDown={moveFocus}>
        <ModelList
          {...list}
          onPick={(model, provider) => {
            onPick(model, provider);
            onClose();
          }}
        />
      </div>
    </ActionSheet>
  );
}
