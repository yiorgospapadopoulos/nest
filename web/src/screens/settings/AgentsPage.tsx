import { Fragment } from "react";
import type {
  AgentDefaults,
  Effort,
  ModelOption,
  PermissionMode,
  SessionMode,
} from "../../api/types.ts";
import {
  CLAUDE,
  effortAfterSwitching,
  modelLabel,
  standardEffort,
  supportsAuto,
  thinkingLevels,
  type ModelCatalog,
} from "../../store/catalog.ts";
import { useStore } from "../../store/context.ts";
import { catalogFor, modelSections, sectionKey } from "../../store/selectors.ts";
import {
  COMPACT_AT_PICKS,
  COMPACT_AT_TITLE,
  compactAtPick,
  effortLabel,
  pickedCompactAt,
  PERMISSIONS,
  SANDBOX_DEFAULTS,
  SANDBOX_HELP,
  SANDBOX_TITLE,
} from "../chat/options.ts";
import {
  KEEP_AWAKE_TITLE,
  STARTED_CHATS_CHOICES,
  STARTED_CHATS_TITLE,
  startedChatsLabel,
  withCurrent,
} from "./choices.ts";
import { Loading, Section, SegRow, SelectRow, SwitchRow, type Choice } from "./rows.tsx";
import { StuckChats } from "./StuckChats.tsx";
import { WorktreeDefaults } from "./WorktreeDefaults.tsx";

const MODES: Choice<SessionMode>[] = [
  { value: "in_place", label: "Current branch" },
  { value: "worktree", label: "New worktree" },
];

/** New chats, worktrees and stuck chats (B81); each change is saved to the Mac at once. */
export function AgentsPage() {
  const { state } = useStore();
  const defaults = state.agentDefaults;
  return (
    <>
      {defaults === null ? <Loading title="New chats" /> : <Choices defaults={defaults} />}
      <WorktreeDefaults />
      <StuckChats />
    </>
  );
}

// A model's choice in the menu: its engine and its value, which has no spaces.
const choiceOf = (provider: string, model: string) => `${provider} ${model}`;

/**
 * What new chats start with (B94, B102 items 27, 28): real choices only. The model menu has
 * a section per engine, and the model chosen picks the engine new chats run on; Thinking
 * and Permissions follow that model.
 */
function Choices({ defaults }: { defaults: AgentDefaults }) {
  const { state, actions } = useStore();
  const provider = defaults.provider ?? CLAUDE;
  const catalog = catalogFor(state, provider);
  const model = defaults.model ?? catalog.defaultModel;
  const sections = modelSections(state, provider, true);
  const levels = thinkingLevels(catalog, model);
  const effort = defaults.effort ?? standardEffort(levels);
  const permission = defaults.permission_mode ?? "default";
  const modes = PERMISSIONS.filter((o) => o.value !== "auto" || supportsAuto(catalog, model));
  const listed = sections.some(
    (section) => section.provider === provider && isListed(section.catalog, model),
  );
  const save = (change: Partial<AgentDefaults>) => {
    void actions.saveAgentDefaults({ ...defaults, ...change }, defaults);
  };
  const choose = (value: string) => {
    const at = value.indexOf(" ");
    const engine = value.slice(0, at);
    const chosen = value.slice(at + 1);
    const own = catalogFor(state, engine);
    save({
      provider: engine,
      model: chosen,
      effort: effortAfterSwitching(own, defaults.effort, chosen),
      permission_mode: permission === "auto" && !supportsAuto(own, chosen) ? "default" : permission,
    });
  };
  // A stopped server's local models show, not choosable (B116).
  const items = (models: ModelOption[], engine: string, unavailable: string[] = []) =>
    models.map((m) => (
      <option
        key={m.value}
        value={choiceOf(engine, m.value)}
        disabled={unavailable.includes(m.value)}
      >
        {m.display_name}
      </option>
    ));
  return (
    <Section title="New chats">
      <div className="srow">
        <label htmlFor="default-model">Model</label>
        <select
          id="default-model"
          className="ssel"
          value={choiceOf(provider, model ?? "")}
          onChange={(event) => {
            choose(event.target.value);
          }}
        >
          {sections.map((section) =>
            sections.length === 1 ? (
              <Fragment key={sectionKey(section)}>
                {items(section.catalog.models, section.provider)}
              </Fragment>
            ) : (
              <optgroup
                key={sectionKey(section)}
                disabled={!section.available}
                label={
                  section.detail === "" ? section.title : `${section.title} · ${section.detail}`
                }
              >
                {items(section.catalog.models, section.provider, section.unavailable)}
              </optgroup>
            ),
          )}
          {!listed && (
            <option value={choiceOf(provider, model ?? "")}>{modelLabel(catalog, model)}</option>
          )}
        </select>
      </div>
      <div className="srow">
        <label htmlFor="default-effort">Thinking</label>
        {levels.length === 0 ? (
          <select id="default-effort" className="ssel" disabled value="">
            <option value="">Not available</option>
          </select>
        ) : (
          <select
            id="default-effort"
            className="ssel"
            value={String(effort)}
            onChange={(event) => {
              save({ effort: event.target.value as Effort });
            }}
          >
            {levels.map((level) => (
              <option key={level} value={level}>
                {effortLabel(level)}
              </option>
            ))}
            {effort !== null && !levels.includes(effort) && (
              <option value={effort}>{effortLabel(effort)}</option>
            )}
          </select>
        )}
      </div>
      <div className="srow">
        <label htmlFor="default-permission">Permissions</label>
        <select
          id="default-permission"
          className="ssel"
          value={permission}
          onChange={(event) => {
            save({ permission_mode: event.target.value as PermissionMode });
          }}
        >
          {modes.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
          {!modes.some((o) => o.value === permission) && (
            <option value={permission}>
              {PERMISSIONS.find((o) => o.value === permission)?.label ?? permission}
            </option>
          )}
        </select>
      </div>
      <div className="srow">
        <label htmlFor="default-compact-at">{COMPACT_AT_TITLE}</label>
        <select
          id="default-compact-at"
          className="ssel"
          value={compactAtPick(defaults.compact_at ?? null)}
          onChange={(event) => {
            save({ compact_at: pickedCompactAt(event.target.value) });
          }}
        >
          {COMPACT_AT_PICKS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>
      <SelectRow
        label={SANDBOX_TITLE}
        value={defaults.sandbox ?? "alone"}
        choices={SANDBOX_DEFAULTS}
        onChange={(sandbox) => {
          save({ sandbox });
        }}
      />
      <p className="srow note">{SANDBOX_HELP}</p>
      <SegRow
        label="Work in"
        value={defaults.mode}
        choices={MODES}
        onChange={(mode) => {
          save({ mode });
        }}
      />
      <StartedChatsRow />
      <KeepAwakeRow />
    </Section>
  );
}

/** How many chats one chat may have working at once (B177.8.1); 0 is off. */
function StartedChatsRow() {
  const { state, actions } = useStore();
  const limits = state.settings.limits;
  const value = limits?.max_spawned_chats ?? 0;
  return (
    <SelectRow
      label={STARTED_CHATS_TITLE}
      value={value}
      disabled={limits === null}
      choices={withCurrent(STARTED_CHATS_CHOICES, value).map((count) => ({
        value: count,
        label: startedChatsLabel(count),
      }))}
      onChange={(count) => {
        if (limits !== null) {
          void actions.saveSection("limits", { ...limits, max_spawned_chats: count }, limits);
        }
      }}
    />
  );
}

/** Whether the computer stays awake while any chat works (B177.1). */
function KeepAwakeRow() {
  const { state, actions } = useStore();
  const limits = state.settings.limits;
  return (
    <SwitchRow
      label={KEEP_AWAKE_TITLE}
      on={limits?.keep_awake ?? true}
      disabled={limits === null}
      onToggle={() => {
        if (limits !== null) {
          void actions.saveSection("limits", { ...limits, keep_awake: !limits.keep_awake }, limits);
        }
      }}
    />
  );
}

function isListed(catalog: ModelCatalog, model: string | null): boolean {
  return catalog.models.some((m) => m.value === model);
}
