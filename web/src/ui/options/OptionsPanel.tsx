import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { tokens } from "../../format.ts";
import { useStore } from "../../store/context.ts";
import { isLocalModel } from "../../api/payloads.ts";
import { modelSections } from "../../store/selectors.ts";
import { Icon } from "../Icon.tsx";
import {
  COMPACT_AT,
  COMPACT_AT_TITLE,
  effortLabel,
  PICKER_TITLES,
  SANDBOX_TITLE,
  shortChoiceLabel,
} from "../../screens/chat/options.ts";
import { useCompactAt } from "../../screens/chat/useCompactAt.ts";
import { useOptionWords, type ChatOptions } from "./chatOptions.ts";
import { ContextRing } from "./ContextRing.tsx";
import { ModelList, ModelMark } from "./ModelList.tsx";
import { moveFocus } from "./moveFocus.ts";
import "../../styles/options.css";

interface Props {
  options: ChatOptions;
  // What takes the keyboard as it opens: the modes for `/permissions`.
  start?: "model" | "permission";
  // The phone's: short words in the rows of choices.
  short?: boolean;
  onAddLocal?: (() => void) | undefined;
  onClose: () => void;
}

/**
 * Everything the summary names, in one panel (B177.8.12): the model opens its list in the
 * panel's place and comes back, the rest is chosen where it stands. Arrows move between the
 * choices and choose nothing; Escape leaves the model list, then the panel.
 */
export function OptionsPanel({
  options,
  start = "model",
  short = false,
  onAddLocal,
  onClose,
}: Props) {
  const { state } = useStore();
  const { session, choices, locked, sandbox } = options;
  const words = useOptionWords(options);
  const compactAt = useCompactAt(session);
  const [models, setModels] = useState(false);
  const modelRow = useRef<HTMLButtonElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  // Each view takes the keyboard as it replaces the other; the panel's opener gives it first.
  const shown = useRef(models);
  useLayoutEffect(() => {
    if (shown.current === models) return;
    shown.current = models;
    const list = scroller.current;
    const row = models
      ? (list?.querySelector<HTMLElement>("[data-autofocus]") ??
        list?.querySelector<HTMLElement>("button:not(:disabled)"))
      : modelRow.current;
    row?.focus();
  }, [models]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape" && models) {
      event.preventDefault();
      event.stopPropagation();
      setModels(false);
    } else moveFocus(event);
  };

  if (models && choices !== null) {
    return (
      <div className="op-panel" onKeyDown={onKeyDown}>
        <button
          type="button"
          className="op-back"
          aria-label="Back"
          onClick={() => {
            setModels(false);
          }}
        >
          <Icon name="chevl" />
          {PICKER_TITLES.model}
        </button>
        <div ref={scroller} className="op-scroll">
          <ModelList
            sections={modelSections(state, choices.provider, session === undefined)}
            provider={choices.provider}
            model={choices.model}
            localEngine
            onAddLocal={onAddLocal}
            onPick={(model, provider) => {
              options.onModel(model, provider);
              setModels(false);
            }}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="op-panel" onKeyDown={onKeyDown}>
      <div ref={scroller} className="op-scroll">
        {choices !== null && (
          <>
            <Field title={PICKER_TITLES.model}>
              <button
                ref={modelRow}
                type="button"
                className="op-row"
                aria-haspopup="true"
                aria-label={`${PICKER_TITLES.model}: ${words.model}`}
                data-autofocus={start === "model" ? true : undefined}
                onClick={() => {
                  setModels(true);
                }}
              >
                <ModelMark provider={choices.provider} local={isLocalModel(choices.model)} />
                <span className="op-name">{words.model}</span>
                <Icon name="chevr" className="op-go" />
              </button>
            </Field>
            <Field title={PICKER_TITLES.effort}>
              {words.levels.length === 0 ? (
                <p className="op-none">Not available for this model</p>
              ) : (
                <Segments
                  label={PICKER_TITLES.effort}
                  choices={words.levels.map((level) => ({
                    value: level,
                    label: effortLabel(level),
                    shown: short
                      ? shortChoiceLabel("effort", effortLabel(level))
                      : effortLabel(level),
                  }))}
                  value={choices.effort}
                  onPick={options.onEffort}
                />
              )}
            </Field>
            <Field title="Permissions" dim={locked}>
              <div role="radiogroup" aria-label={PICKER_TITLES.permission}>
                {words.modes.map((option) => {
                  const checked = option.value === words.mode;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      className="op-row two"
                      role="radio"
                      aria-checked={checked}
                      data-autofocus={start === "permission" && checked ? true : undefined}
                      disabled={locked}
                      onClick={() => {
                        options.onPermission(option.value);
                      }}
                    >
                      <span className="op-name">{option.label}</span>
                      <small className={warning(option.value, locked)}>{option.hint}</small>
                      <Icon name="check" className="op-ck" />
                    </button>
                  );
                })}
              </div>
            </Field>
            {sandbox !== null && (
              <Field title={SANDBOX_TITLE} dim={locked}>
                <button
                  type="button"
                  className="op-row sw-row"
                  role="switch"
                  aria-checked={sandbox.on}
                  aria-label={SANDBOX_TITLE}
                  disabled={locked}
                  onClick={() => {
                    sandbox.pick(!sandbox.on);
                  }}
                >
                  <small>Commands run in the engine&apos;s own sandbox</small>
                  <span className="op-sw" aria-hidden="true" />
                </button>
              </Field>
            )}
          </>
        )}
        {words.context !== null && (
          <Field title="Context">
            <div className="op-ctx">
              <ContextRing percent={words.context.percent} high={words.context.high} />
              <span>
                {`${tokens(words.context.used)} of ${tokens(words.context.limit)} tokens`}
              </span>
              <button
                type="button"
                className="op-btn"
                onClick={() => {
                  onClose();
                  options.onCompact();
                }}
              >
                Compact
              </button>
            </div>
          </Field>
        )}
        {words.context !== null && compactAt !== null && (
          <Field title={COMPACT_AT_TITLE}>
            <Segments
              label={COMPACT_AT_TITLE}
              choices={COMPACT_AT.map((option) => ({ ...option, shown: option.label }))}
              value={compactAt.value}
              onPick={compactAt.pick}
            />
          </Field>
        )}
      </div>
    </div>
  );
}

function warning(mode: string, locked: boolean): string | undefined {
  if (mode !== "bypassPermissions") return undefined;
  return locked ? "bad" : "wn";
}

function Field({
  title,
  dim = false,
  children,
}: {
  title: string;
  dim?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={dim ? "op-field dim" : "op-field"}>
      <span className="op-label" aria-hidden="true">
        {title}
      </span>
      <div>{children}</div>
    </div>
  );
}

function Segments<T extends string | number | null>({
  label,
  choices,
  value,
  onPick,
}: {
  label: string;
  choices: { value: T; label: string; shown: string }[];
  value: T | null;
  onPick: (value: T) => void;
}) {
  return (
    <div className="op-seg" role="radiogroup" aria-label={label} data-segments>
      {choices.map((choice) => (
        <button
          key={String(choice.value)}
          type="button"
          role="radio"
          aria-checked={choice.value === value}
          aria-label={choice.label}
          onClick={() => {
            onPick(choice.value);
          }}
        >
          {choice.shown}
        </button>
      ))}
    </div>
  );
}
