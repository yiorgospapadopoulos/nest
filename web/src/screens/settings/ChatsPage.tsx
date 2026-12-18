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
} from "../chat/options.ts";
import { SUGGESTED_REPLIES_TITLE } from "./choices.ts";
import { Loading, Section, SegRow, SelectRow, SwitchRow, type Choice } from "./rows.tsx";
import { StuckChats } from "./StuckChats.tsx";
import { WorktreeDefaults } from "./WorktreeDefaults.tsx";

const MODES: Choice<SessionMode>[] = [
  { value: "in_place", label: "Current branch" },
  { value: "worktree", label: "New worktree" },
];

/**
 * What new chats start with, the chat list, worktrees and stuck chats (B81); each change is
 * saved to the Mac at once.
 */
export function ChatsPage() {
  const { state } = useStore();
  const defaults = state.agentDefaults;
  return (
    <>
      {defaults === null ? <Loading title="New chats" /> : <Choices defaults={defaults} />}
      {defaults !== null && <MessageBox defaults={defaults} />}
      <ChatList />
      <WorktreeDefaults />
      <StuckChats />
    </>
  );
}

/**
 * What new chats start with (B94, B102 items 27, 28): real choices only. The model menu has
 * a section per engine, and the model chosen picks the engine new chats run on; Thinking
 * and Permission mode follow that model.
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
        <label htmlFor="default-permission">Permission mode</label>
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
      <SegRow
        label="Work in"
        value={defaults.mode}
        choices={MODES}
        onChange={(mode) => {
          save({ mode });
        }}
      />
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
    </Section>
  );
}

/** Suggested replies in the empty message box (B179), kept with the agent defaults. */
function MessageBox({ defaults }: { defaults: AgentDefaults }) {
  const { actions } = useStore();
  const on = defaults.suggest_replies ?? true;
  return (
    <Section title="Message box">
      <SwitchRow
        label={SUGGESTED_REPLIES_TITLE}
        on={on}
        onToggle={() => {
          void actions.saveAgentDefaults({ ...defaults, suggest_replies: !on }, defaults);
        }}
      />
    </Section>
  );
}

/** Which chats the list keeps and shows. */
function ChatList() {
  const { state, actions } = useStore();
  return (
    <Section title="Chat list">
      <ArchiveRow />
      <SwitchRow
        label="Show automated chats"
        on={state.showAutomated}
        onToggle={() => {
          void actions.setShowAutomated(!state.showAutomated);
        }}
      />
    </Section>
  );
}

// Archive chats idle for this many days; null never (D104).
const ARCHIVE_DAYS = [null, 1, 2, 3, 7, 30, 90];

function archiveChoices(current: number | null): Choice<number | null>[] {
  const days = ARCHIVE_DAYS.includes(current) ? ARCHIVE_DAYS : [...ARCHIVE_DAYS, current];
  return days.map((d) => ({
    value: d,
    label: d === null ? "Never" : d === 1 ? "1 day" : `${String(d)} days`,
  }));
}

/** When idle chats are archived (D104). */
function ArchiveRow() {
  const { state, actions } = useStore();
  const settings = state.settings.storage;
  const limit = settings?.archive_after_days ?? null;
  return (
    <SelectRow
      label="Archive chats idle for"
      value={limit}
      disabled={settings === null}
      choices={archiveChoices(limit)}
      onChange={(days) => {
        if (settings !== null) {
          void actions.saveSection("storage", { archive_after_days: days }, settings);
        }
      }}
    />
  );
}
