import { useState } from "react";
import { isLocalModel } from "../../api/payloads.ts";
import type { AgentDefaults, Effort, PermissionMode, SessionMode } from "../../api/types.ts";
import {
  CLAUDE,
  effortAfterSwitching,
  modelLabel,
  standardEffort,
  supportsAuto,
  thinkingLevels,
} from "../../store/catalog.ts";
import { useStore } from "../../store/context.ts";
import { catalogFor, modelSections } from "../../store/selectors.ts";
import { Icon } from "../../ui/Icon.tsx";
import { ModelSheet } from "../chat/ModelSheet.tsx";
import { ModelMark } from "../../ui/options/ModelList.tsx";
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

/**
 * What new chats start with (B94, B102 items 27, 28): real choices only. The model menu has
 * a section per engine, and the model chosen picks the engine new chats run on; Thinking
 * and Permissions follow that model.
 */
function Choices({ defaults }: { defaults: AgentDefaults }) {
  const { state, actions } = useStore();
  const [choosing, setChoosing] = useState(false);
  const provider = defaults.provider ?? CLAUDE;
  const catalog = catalogFor(state, provider);
  const model = defaults.model ?? catalog.defaultModel;
  const levels = thinkingLevels(catalog, model);
  const effort = defaults.effort ?? standardEffort(levels);
  const permission = defaults.permission_mode ?? "default";
  const modes = PERMISSIONS.filter((o) => o.value !== "auto" || supportsAuto(catalog, model));
  const save = (change: Partial<AgentDefaults>) => {
    void actions.saveAgentDefaults({ ...defaults, ...change }, defaults);
  };
  const choose = (chosen: string, engine: string) => {
    const own = catalogFor(state, engine);
    save({
      provider: engine,
      model: chosen,
      effort: effortAfterSwitching(own, defaults.effort, chosen),
      permission_mode: permission === "auto" && !supportsAuto(own, chosen) ? "default" : permission,
    });
  };
  return (
    <Section title="New chats">
      <button
        className="srow pxset"
        aria-haspopup="dialog"
        aria-label={`Model: ${modelLabel(catalog, model)}`}
        onClick={() => {
          setChoosing(true);
        }}
      >
        <span>Model</span>
        <span className="pxv">
          <ModelMark provider={provider} local={isLocalModel(model)} />
          {modelLabel(catalog, model)}
          <Icon name="chevr" className="chv" />
        </span>
      </button>
      {choosing && (
        <ModelSheet
          sections={modelSections(state, provider, true)}
          provider={provider}
          model={model}
          onPick={choose}
          onClose={() => {
            setChoosing(false);
          }}
        />
      )}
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
