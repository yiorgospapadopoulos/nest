import type { Ref } from "react";
import { isLocalModel } from "../../api/payloads.ts";
import { shortChoiceLabel } from "../../screens/chat/options.ts";
import { useOptionWords, type ChatOptions } from "./chatOptions.ts";
import { ContextRing } from "./ContextRing.tsx";
import { ModelMark } from "./ModelList.tsx";
import { useSummaryFit } from "./summaryFit.ts";
import "../../styles/options.css";

interface Props {
  options: ChatOptions;
  open: boolean;
  disabled?: boolean;
  onOpen: () => void;
  // What the panel opens from.
  button?: Ref<HTMLButtonElement>;
}

/**
 * The composer's one control for what a chat runs with (B177.8.12): model, thinking, mode
 * and context in a line that opens the panel. In a narrow place it takes the short words,
 * then gives up the percentage, the thinking and the mode, whole, before the name is cut.
 */
export function OptionsSummary({ options, open, disabled = false, onOpen, button }: Props) {
  const words = useOptionWords(options);
  const fit = useSummaryFit();
  const { choices } = options;
  const { context } = words;
  if (choices === null && context === null) return null;
  const thinking = words.levels.length === 0 ? null : words.effort;
  const name = [
    ...(choices === null
      ? []
      : [
          `Model: ${words.model}`,
          `Thinking: ${words.levels.length === 0 ? "not available" : (thinking ?? "not set")}`,
          `Permission mode: ${words.permission}`,
        ]),
    ...(context === null ? [] : [`Context ${String(context.percent)} percent`]),
  ].join(", ");
  return (
    <span ref={fit} className="op-fit">
      <button
        ref={button}
        type="button"
        className="op-sum"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={name}
        title={name}
        disabled={disabled}
        onClick={onOpen}
      >
        {choices !== null && (
          <>
            {!isLocalModel(choices.model) && (
              <ModelMark provider={choices.provider} local={false} />
            )}
            <b>
              <Label kind="model" text={words.model} />
            </b>
            {thinking !== null && (
              <span className="op-part" data-drop="2">
                <Label kind="effort" text={thinking} />
              </span>
            )}
            <span
              className={`op-part${options.locked ? " bad" : words.mode === "bypassPermissions" ? " wn" : ""}`}
              data-drop="3"
            >
              <Label kind="permission" text={words.permission} />
            </span>
          </>
        )}
        {context !== null && (
          <>
            <span className="op-part">
              <ContextRing percent={context.percent} high={context.high} />
            </span>
            <span className={context.high ? "op-pct wn" : "op-pct"} data-drop="1">
              {context.percent}%
            </span>
          </>
        )}
      </button>
    </span>
  );
}

/** A word and its short form, of which the stylesheet shows the one that fits. */
function Label({ kind, text }: { kind: "model" | "effort" | "permission"; text: string }) {
  const short = shortChoiceLabel(kind, text);
  if (short === text) return <>{text}</>;
  return (
    <>
      <span className="op-long">{text}</span>
      <span className="op-short">{short}</span>
    </>
  );
}
