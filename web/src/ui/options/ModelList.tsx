import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { LocalEngine, ModelOption } from "../../api/types.ts";
import { EngineMark } from "../EngineMark.tsx";
import { isSelected } from "../../store/catalog.ts";
import { useStore } from "../../store/context.ts";
import { LOCAL_ENGINE_TITLE, LOCAL_TITLE } from "../../store/local.ts";
import { sectionKey, type ModelSection } from "../../store/selectors.ts";
import { Icon } from "../Icon.tsx";
import { localEngineName } from "../../screens/settings/accountText.ts";
import "../../styles/options.css";

const LOCAL_ENGINES: LocalEngine[] = ["claude", "codex"];

interface Props {
  sections: ModelSection[];
  // The engine and model now.
  provider: string;
  model: string | null;
  onPick: (model: string, provider: string) => void;
  // Whether an engine's models can be chosen; without it, as the section says.
  canRunOn?: (provider: string) => boolean;
  // Which engine local chats run on, for a chat's own list.
  localEngine?: boolean;
  onAddLocal?: (() => void) | undefined;
}

/** A model's mark: its engine's, or a computer for one on the user's own server. */
export function ModelMark({ provider, local }: { provider: string; local: boolean }) {
  return (
    <span className="op-mark" aria-hidden="true">
      {local ? <Icon name="devices" /> : <EngineMark provider={provider} size={14} />}
    </span>
  );
}

/**
 * Every engine with its mark, name and plan (or why it cannot run) beside its models. A
 * long list shows four models and scrolls by itself (B177.8.12). Real models only (B94);
 * local ones weak at tools say so, and a stopped server's are left out, but for the one in
 * use, which is greyed with why (B116, B177.8.12).
 */
export function ModelList({
  sections,
  provider,
  model,
  onPick,
  canRunOn,
  localEngine = false,
  onAddLocal,
}: Props) {
  const { state, actions } = useStore();
  const local = state.local.list;
  const hasLocal = local !== null && local.models.length > 0;
  const addLocal = onAddLocal !== undefined && (
    <button type="button" className="op-row" onClick={onAddLocal}>
      <span className="op-name">Add local model…</span>
    </button>
  );
  return (
    <div className="op-models">
      {sections.map((section) => {
        const choosable = canRunOn?.(section.provider) ?? section.available;
        const isChecked = (option: ModelOption) =>
          section.provider === provider && isSelected(section.catalog, option, model);
        const isStopped = (option: ModelOption) =>
          section.unavailable?.includes(option.value) === true;
        const models = section.catalog.models.filter((m) => !isStopped(m) || isChecked(m));
        const add = section.local === true && addLocal;
        if (section.local === true && models.length === 0 && add === false) return null;
        return (
          <div key={sectionKey(section)} className="op-eng" role="group" aria-label={section.title}>
            <div className="op-engh">
              <ModelMark
                provider={section.provider}
                local={section.local === true || section.engineLocal === true}
              />
              <span>
                {section.title}
                {section.detail !== "" && <small>{section.detail}</small>}
              </span>
            </div>
            <div>
              {models.length === 0 && section.local !== true && (
                <p className="op-none">Models unavailable</p>
              )}
              {models.length > 0 && (
                <FourRows label={section.title}>
                  {models.map((option) => (
                    <ModelRow
                      key={option.value}
                      option={option}
                      checked={isChecked(option)}
                      stopped={isStopped(option)}
                      weak={section.weak?.includes(option.value) === true}
                      disabled={!choosable}
                      onPick={() => {
                        onPick(option.value, section.provider);
                      }}
                    />
                  ))}
                </FourRows>
              )}
              {add}
            </div>
          </div>
        );
      })}
      {!hasLocal && addLocal !== false && (
        <div className="op-eng" role="group" aria-label={LOCAL_TITLE}>
          <div className="op-engh">
            <ModelMark provider="" local />
            <span>{LOCAL_TITLE}</span>
          </div>
          <div>{addLocal}</div>
        </div>
      )}
      {localEngine && hasLocal && (
        <div className="op-eng" role="group" aria-label={LOCAL_ENGINE_TITLE}>
          <div className="op-engh">
            <span>{LOCAL_ENGINE_TITLE}</span>
          </div>
          <div role="radiogroup" aria-label={LOCAL_ENGINE_TITLE}>
            {LOCAL_ENGINES.map((engine) => (
              <button
                key={engine}
                type="button"
                className="op-row"
                role="radio"
                aria-checked={local.engine === engine}
                onClick={() => {
                  if (engine !== local.engine) void actions.setLocalEngine(engine);
                }}
              >
                <span className="op-name">{localEngineName(engine)}</span>
                <Icon name="check" className="op-ck" />
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** An engine's models: four in sight, the rest by scrolling this list alone. */
function FourRows({ label, children }: { label: string; children: ReactNode }) {
  const list = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);
  const look = () => {
    const el = list.current;
    if (el !== null) setMore(el.scrollTop + el.clientHeight < el.scrollHeight - 1);
  };
  // Opens on the model now, wherever it is in the list.
  useLayoutEffect(() => {
    const el = list.current;
    const row = el?.querySelector<HTMLElement>("[aria-checked='true']");
    if (el != null && row != null) {
      el.scrollTop = row.offsetTop - el.offsetTop - (el.clientHeight - row.offsetHeight) / 2;
    }
    look();
  }, []);
  return (
    <div
      ref={list}
      className="op-list"
      role="radiogroup"
      aria-label={label}
      data-more={more || undefined}
      onScroll={look}
    >
      {children}
    </div>
  );
}

/** "Weak at tools: edits may fail" beside a name is "Weak at tools"; its title says the rest. */
const inShort = (why: string) => why.split(":")[0] ?? why;

function ModelRow({
  option,
  checked,
  stopped,
  weak,
  disabled,
  onPick,
}: {
  option: ModelOption;
  checked: boolean;
  stopped: boolean;
  weak: boolean;
  disabled: boolean;
  onPick: () => void;
}) {
  return (
    <button
      type="button"
      className="op-row"
      role="radio"
      aria-checked={checked}
      data-model={option.value}
      data-autofocus={checked ? true : undefined}
      disabled={disabled || stopped}
      title={option.description === "" ? undefined : option.description}
      onClick={onPick}
    >
      <span className="op-name">{option.display_name}</span>
      {(weak || stopped) && (
        <small className={weak ? "wn" : undefined}>{inShort(option.description)}</small>
      )}
      <Icon name="check" className="op-ck" />
    </button>
  );
}
