import { useCallback, useEffect, useState } from "react";
import type { ChatTrigger, RepoConfig, TriggerActivity } from "../../../api/types.ts";
import { useActions } from "../../../store/context.ts";
import {
  activityText,
  AUTHORS,
  canSaveTrigger,
  EMPTY_TRIGGERS,
  GITHUB_EVENTS,
  newTriggerDraft,
  NO_REMOTE,
  OUTSIDERS_WARNING,
  toggled,
  TRIGGER_MODES,
  TRIGGER_NOTE,
  triggerBody,
  triggerDraftOf,
  triggerProblem,
  triggerSummary,
  type TriggerDraft,
} from "../../../triggers/github.ts";
import { clockTime } from "../../pixies/habitText.ts";
import { Button, TextField, Toggle } from "../../ui/controls.tsx";
import { AddButton, Dropdown, Note, SettingsRow, SettingsSection, WarningLine } from "../rows.tsx";

// A project's GitHub triggers (B148): each one starts a chat here when its events happen on
// GitHub.

type Editing = { trigger: ChatTrigger | null } | null;

export function TriggersTab({ repo }: { repo: RepoConfig }) {
  const actions = useActions();
  const [editing, setEditing] = useState<Editing>(null);
  const [activity, setActivity] = useState<Record<string, TriggerActivity>>({});
  const triggers = repo.triggers ?? [];

  const load = useCallback(() => {
    void actions.triggerActivity(repo.name).then((found) => {
      if (found !== null) setActivity(Object.fromEntries(found.map((a) => [a.trigger_id, a])));
    });
  }, [actions, repo.name]);
  useEffect(() => {
    load();
    return actions.onEvent((event) => {
      if (event.type === "trigger.activity" && event.payload.repo === repo.name) load();
    });
  }, [actions, load, repo.name]);

  const now = new Date();
  return (
    <>
      <SettingsSection
        title="Triggers"
        help={TRIGGER_NOTE}
        tools={
          repo.remote_url !== null && (
            <AddButton
              title="Add trigger"
              onClick={() => {
                setEditing({ trigger: null });
              }}
            />
          )
        }
      >
        {repo.remote_url === null && <Note>{NO_REMOTE}</Note>}
        {repo.remote_url !== null && triggers.length === 0 && <Note>{EMPTY_TRIGGERS}</Note>}
        {triggers.map((trigger) => (
          <SettingsRow
            key={trigger.id}
            label={trigger.name}
            mid={
              <span className="dkp-trig">
                <span>{triggerSummary(trigger)}</span>
                <span>{activityText(activity[trigger.id], (iso) => clockTime(iso, now))}</span>
              </span>
            }
          >
            <Button
              aria-label={`Edit ${trigger.name}`}
              onClick={() => {
                setEditing({ trigger });
              }}
            >
              Edit
            </Button>
            <Toggle
              label={`${trigger.name} on`}
              checked={trigger.enabled}
              onChange={(on) => {
                void actions.setTriggerOn(repo.name, trigger.id, on);
              }}
            />
          </SettingsRow>
        ))}
      </SettingsSection>
      {editing !== null && (
        <TriggerEditor
          // Another trigger starts from its own values.
          key={editing.trigger?.id ?? "new"}
          repo={repo.name}
          trigger={editing.trigger}
          onClose={() => {
            setEditing(null);
          }}
        />
      )}
    </>
  );
}

/** The trigger's form, under the list. */
function TriggerEditor({
  repo,
  trigger,
  onClose,
}: {
  repo: string;
  trigger: ChatTrigger | null;
  onClose: () => void;
}) {
  const actions = useActions();
  const [draft, setDraft] = useState<TriggerDraft>(() =>
    trigger === null ? newTriggerDraft() : triggerDraftOf(trigger),
  );
  const [saving, setSaving] = useState(false);
  const change = (patch: Partial<TriggerDraft>) => {
    setDraft((before) => ({ ...before, ...patch }));
  };
  const problem = triggerProblem(draft);
  const save = () => {
    if (!canSaveTrigger(draft) || saving) return;
    setSaving(true);
    void actions.saveTrigger(repo, trigger?.id ?? null, triggerBody(draft)).then((saved) => {
      setSaving(false);
      if (saved) onClose();
    });
  };
  const remove = () => {
    if (trigger === null) return;
    void actions.deleteTrigger(repo, trigger.id).then((deleted) => {
      if (deleted) onClose();
    });
  };
  return (
    <SettingsSection
      title={trigger === null ? "New trigger" : "Edit trigger"}
      tools={
        <>
          {trigger !== null && (
            <Button kind="danger" onClick={remove}>
              Delete
            </Button>
          )}
          <Button onClick={onClose}>Cancel</Button>
          <Button
            kind="primary"
            disabled={!canSaveTrigger(draft) || saving}
            title={problem ?? undefined}
            onClick={save}
          >
            {trigger === null ? "Add trigger" : "Save"}
          </Button>
        </>
      }
    >
      <SettingsRow
        label="Name"
        mid={
          <TextField
            className="dkp-wide"
            label="Name"
            placeholder="Fix failing CI on main"
            value={draft.name}
            onChange={(name) => {
              change({ name });
            }}
          />
        }
      />
      <SettingsRow
        label="When"
        mid={
          <span className="dkp-events" role="group" aria-label="When">
            {GITHUB_EVENTS.map((event) => {
              const on = draft.events.includes(event.value);
              return (
                <button
                  key={event.value}
                  type="button"
                  role="checkbox"
                  aria-checked={on}
                  onClick={() => {
                    change({ events: toggled(draft.events, event.value) });
                  }}
                >
                  {event.label}
                </button>
              );
            })}
          </span>
        }
      />
      <SettingsRow
        label="Labels"
        help="Commas between them, such as bug, urgent. Empty is any."
        mid={
          <TextField
            className="dkp-wide"
            label="Labels"
            placeholder="Any"
            value={draft.labels}
            onChange={(labels) => {
              change({ labels });
            }}
          />
        }
      />
      <SettingsRow
        label="Branches"
        help="Commas between them, such as main, release/*. Empty is any."
        mid={
          <TextField
            className="dkp-wide"
            label="Branches"
            placeholder="Any"
            value={draft.branches}
            onChange={(branches) => {
              change({ branches });
            }}
          />
        }
      />
      <SettingsRow
        label="From"
        mid={draft.authors === "members" ? undefined : <WarningLine text={OUTSIDERS_WARNING} />}
      >
        <Dropdown
          label="From"
          title={AUTHORS.find((a) => a.value === draft.authors)?.label ?? "-"}
          items={() =>
            AUTHORS.map((a) => ({
              title: a.label,
              checked: a.value === draft.authors,
              onSelect: () => {
                change({ authors: a.value });
              },
            }))
          }
        />
      </SettingsRow>
      <SettingsRow label="Runs with">
        <Dropdown
          label="Runs with"
          title={TRIGGER_MODES.find((m) => m.value === draft.mode)?.label ?? "-"}
          items={() =>
            TRIGGER_MODES.map((m) => ({
              title: m.label,
              checked: m.value === draft.mode,
              onSelect: () => {
                change({ mode: m.value });
              },
            }))
          }
        />
      </SettingsRow>
      <SettingsRow
        label="Start a chat with"
        mid={
          <textarea
            className="dkp-prompt"
            aria-label="What the chat should do"
            placeholder="Find why the checks failed and fix it."
            value={draft.prompt}
            onChange={(event) => {
              change({ prompt: event.target.value });
            }}
          />
        }
      />
      {problem !== null && draft.name.trim() !== "" && <Note>{problem}</Note>}
    </SettingsSection>
  );
}
