import type { Session } from "../../api/types.ts";
import { CLAUDE } from "../../store/catalog.ts";
import { useStore } from "../../store/context.ts";
import { chatModel, modelSections } from "../../store/selectors.ts";
import { ModelPicker } from "./ModelPicker.tsx";

/** "Change model" as a button that opens the chat's model list, for a local chat's bars. */
export function ChangeModelMenu({
  session,
  kind = "soft",
  onPick,
  provider,
  model,
}: {
  session: Session | undefined;
  kind?: "soft" | "plain";
  // A new chat's choice; an open chat's model changes on the chat.
  onPick?: (model: string, provider: string) => void;
  provider?: string;
  model?: string | null;
}) {
  const { state, actions } = useStore();
  const own = provider ?? session?.provider ?? CLAUDE;
  const current = model ?? (session === undefined ? null : chatModel(state, session));
  return (
    <ModelPicker
      label="Change model"
      sections={() => modelSections(state, own, session === undefined)}
      provider={own}
      model={current}
      side="above"
      onPick={(picked, engine) => {
        if (onPick !== undefined) onPick(picked, engine);
        else if (session !== undefined) void actions.update(session.id, { model: picked });
      }}
    >
      {(trigger) => (
        <button {...trigger} className={`dk-btn k-${kind}`}>
          Change model
        </button>
      )}
    </ModelPicker>
  );
}
