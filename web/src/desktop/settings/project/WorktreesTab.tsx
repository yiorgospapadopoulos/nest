import { useEffect, useState } from "react";
import type { RepoConfig, WorktreeConfig } from "../../../api/types.ts";
import { useActions, useStore } from "../../../store/context.ts";
import { useApi } from "../../context.ts";
import { useShell } from "../../shell/context.ts";
import { Button } from "../../ui/controls.tsx";
import { shortPath } from "../config/util.ts";
import { AddButton, Dropdown, SettingsRow, SettingsSection, Value } from "../rows.tsx";
import { AddField, ItemList, TextRow } from "./parts.tsx";
import type { SaveProject } from "./useProjectSaver.ts";
import {
  addLink,
  addSetup,
  ownChoice,
  ownText,
  ownValue,
  removeLink,
  removeSetup,
  setupTimeoutChoices,
  setupTimeoutLabel,
  worktreePatch,
  type OwnChoice,
} from "./worktree.ts";
import "../pages/plots.css";

type WorkIn = "default" | "branch" | "worktree";
const WORK_IN: { value: WorkIn; label: string }[] = [
  { value: "default", label: "Same as Settings" },
  { value: "branch", label: "Current branch" },
  { value: "worktree", label: "New worktree" },
];
const workIn = (value: boolean | null): WorkIn =>
  value === null ? "default" : value ? "worktree" : "branch";

const OWN_CHOICES: { value: OwnChoice; label: string }[] = [
  { value: "default", label: "Same as Settings" },
  { value: "on", label: "On" },
  { value: "off", label: "Off" },
];

/** Where the project's new chats work, what its worktrees get, and what its chats saved. */
export function WorktreesTab({ repo, save }: { repo: RepoConfig; save: SaveProject }) {
  // Each change applies to the settings as last saved, not as this view shows them.
  const own = (change: (config: WorktreeConfig) => Partial<WorktreeConfig>) => {
    save(repo.name, (r) => worktreePatch(r.worktree, { ...r.worktree, ...change(r.worktree) }));
  };
  return (
    <>
      <SettingsSection title="New chats">
        <WorkInRow repo={repo} own={own} />
      </SettingsSection>
      <SettingsSection title="When Nest makes a worktree">
        <LinkedFilesRow repo={repo} own={own} />
        <SetupCommandsRow repo={repo} own={own} />
        <SetupLimitRow repo={repo} save={save} />
      </SettingsSection>
      <OwnSection repo={repo} own={own} />
      <ArtifactsSection repo={repo} />
    </>
  );
}

interface RowProps {
  repo: RepoConfig;
  own: (change: (config: WorktreeConfig) => Partial<WorktreeConfig>) => void;
}

function WorkInRow({ repo, own }: RowProps) {
  const chosen = workIn(repo.worktree.default);
  return (
    <SettingsRow label="Work in">
      <Dropdown
        label="Work in"
        title={WORK_IN.find((choice) => choice.value === chosen)?.label ?? "-"}
        items={() =>
          WORK_IN.map((choice) => ({
            title: choice.label,
            checked: choice.value === chosen,
            onSelect: () => {
              own(() => ({
                default: choice.value === "default" ? null : choice.value === "worktree",
              }));
            },
          }))
        }
      />
    </SettingsRow>
  );
}

function LinkedFilesRow({ repo, own }: RowProps) {
  const actions = useActions();
  const api = useApi();
  const [adding, setAdding] = useState(false);
  const { link } = repo.worktree;
  // Gitignored files worth linking, read once per project (the Mac's first five).
  const [suggestions, setSuggestions] = useState<string[]>([]);
  useEffect(() => {
    let current = true;
    api.linkSuggestions(repo.name).then(
      (found) => {
        if (current) setSuggestions(found);
      },
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [api, repo.name]);
  const add = (path: string) => {
    own((config) => ({ link: addLink(config.link, path) ?? config.link }));
  };
  const suggested = suggestions.filter((p) => !link.includes(p)).slice(0, 5);
  return (
    <SettingsRow
      label="Linked files"
      mid={
        link.length + suggested.length === 0 && !adding ? undefined : (
          <ItemList
            items={link}
            onRemove={(_, path) => {
              own((config) => ({ link: removeLink(config.link, path) }));
            }}
            suggested={suggested}
            onTake={(path) => {
              add(path);
              setSuggestions((list) => list.filter((p) => p !== path));
            }}
          >
            {adding && (
              <AddField
                label="Linked file"
                placeholder="Path in the project, such as .env"
                onAdd={(text) => {
                  if (addLink(link, text) === null) {
                    actions.toast("Use a path inside the project that is not linked yet", "error");
                    return false;
                  }
                  add(text);
                  return true;
                }}
                onClose={() => {
                  setAdding(false);
                }}
              />
            )}
          </ItemList>
        )
      }
    >
      <AddButton
        title="Add"
        label="Add a linked file"
        onClick={() => {
          setAdding(!adding);
        }}
      />
    </SettingsRow>
  );
}

function SetupCommandsRow({ repo, own }: RowProps) {
  const [adding, setAdding] = useState(false);
  const { setup } = repo.worktree;
  return (
    <SettingsRow
      label="Setup commands"
      mid={
        setup.length === 0 && !adding ? undefined : (
          <ItemList
            items={setup}
            onRemove={(index, command) => {
              own((config) => ({ setup: removeSetup(config.setup, command, index) }));
            }}
          >
            {adding && (
              <AddField
                label="Setup command"
                placeholder="Command, such as npm ci"
                onAdd={(text) => {
                  if (addSetup(setup, text) === null) return false;
                  own((config) => ({ setup: addSetup(config.setup, text) ?? config.setup }));
                  return true;
                }}
                onClose={() => {
                  setAdding(false);
                }}
              />
            )}
          </ItemList>
        )
      }
    >
      <AddButton
        title="Add"
        label="Add a setup command"
        onClick={() => {
          setAdding(!adding);
        }}
      />
    </SettingsRow>
  );
}

function SetupLimitRow({ repo, save }: { repo: RepoConfig; save: SaveProject }) {
  const seconds = repo.worktree.setup_timeout_seconds;
  return (
    <SettingsRow label="Setup time limit">
      <Dropdown
        label="Setup time limit"
        title={setupTimeoutLabel(seconds)}
        items={() =>
          setupTimeoutChoices(seconds).map((choice) => ({
            title: setupTimeoutLabel(choice),
            checked: choice === seconds,
            onSelect: () => {
              save(repo.name, () => ({ setup_timeout_seconds: choice }));
            },
          }))
        }
      />
    </SettingsRow>
  );
}

// What a new branch would be called, after the prefix.
const SAMPLE_BRANCH = "fix-login";

/** The choices a project can make for itself, beside what they come to now. */
function OwnSection({ repo, own }: RowProps) {
  const { state } = useStore();
  const shared = state.settings.worktrees;
  const config = repo.worktree;
  const prefix = config.branch_prefix ?? shared?.branch_prefix ?? null;
  const folder =
    config.folder ??
    (shared === null
      ? null
      : shared.folder === null
        ? `${repo.name}/.claude/worktrees`
        : `${shared.folder.replace(/\/$/, "")}/${repo.name}`);
  return (
    <SettingsSection title="Worktrees">
      <TextRow
        label="Worktrees folder"
        value={config.folder}
        unset="Same as Settings"
        message="Leave it empty for the same as Settings."
        placeholder="~/worktrees/project"
        mid={folder === null ? undefined : <Value text={shortPath(folder)} mono />}
        onSave={(text) => {
          own(() => ({ folder: ownText(text) }));
        }}
      />
      <TextRow
        label="Branch name prefix"
        value={config.branch_prefix}
        unset="Same as Settings"
        message="Leave it empty for the same as Settings."
        placeholder="agent/"
        mid={
          prefix === null ? undefined : (
            <code className="dksp-branch">
              {prefix}
              <b>{SAMPLE_BRANCH}</b>
            </code>
          )
        }
        onSave={(text) => {
          own(() => ({ branch_prefix: ownText(text) }));
        }}
      />
      <OwnRow
        label="Check out submodules"
        value={config.submodules}
        shared={shared?.submodules ?? null}
        onChange={(submodules) => {
          own(() => ({ submodules }));
        }}
      />
      <OwnRow
        label="Remove merged worktrees"
        value={config.clean_merged}
        shared={shared?.clean_merged ?? null}
        onChange={(clean_merged) => {
          own(() => ({ clean_merged }));
        }}
      />
    </SettingsSection>
  );
}

/** A switch of the project's own, or the same as in Settings. */
function OwnRow({
  label,
  value,
  shared,
  onChange,
}: {
  label: string;
  value: boolean | null;
  shared: boolean | null;
  onChange: (value: boolean | null) => void;
}) {
  const chosen = ownChoice(value);
  const used = value ?? shared;
  return (
    <SettingsRow label={label} mid={used === null ? undefined : used ? "On" : "Off"}>
      <Dropdown
        label={label}
        title={OWN_CHOICES.find((choice) => choice.value === chosen)?.label ?? "-"}
        items={() =>
          OWN_CHOICES.map((choice) => ({
            title: choice.label,
            checked: choice.value === chosen,
            onSelect: () => {
              onChange(ownValue(choice.value));
            },
          }))
        }
      />
    </SettingsRow>
  );
}

/** How many artifacts the project's chats saved, and the Artifacts view (B79). */
function ArtifactsSection({ repo }: { repo: RepoConfig }) {
  const actions = useActions();
  const shell = useShell();
  const [count, setCount] = useState<number | null>(null);
  useEffect(() => {
    let live = true;
    void actions.artifactCount(repo.name).then((found) => {
      if (live) setCount(found);
    });
    return () => {
      live = false;
    };
  }, [actions, repo.name]);
  const text =
    count === null || count === 0
      ? "None yet"
      : count === 1
        ? "1 artifact"
        : `${String(count)} artifacts`;
  return (
    <SettingsSection title="Artifacts">
      <SettingsRow label="Saved in this project" mid={text}>
        <Button
          onClick={() => {
            shell.openArtifacts(repo.name);
          }}
        >
          Open Artifacts view
        </Button>
      </SettingsRow>
    </SettingsSection>
  );
}
