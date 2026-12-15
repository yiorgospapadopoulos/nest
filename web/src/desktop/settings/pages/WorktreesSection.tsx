import type { WorktreeSettings } from "../../../api/types.ts";
import { useActions, useStore } from "../../../store/context.ts";
import { TextRow } from "../project/parts.tsx";
import { ownText } from "../project/worktree.ts";
import { SettingsSection, SwitchRow } from "../rows.tsx";
import "./plots.css";

// What a new branch would be called, after the prefix.
const SAMPLE_BRANCH = "fix-login";

/** How Nest makes and tidies worktrees in every project (B141); a project can choose its own. */
export function WorktreesSection({ settings }: { settings: WorktreeSettings | null }) {
  const { state } = useStore();
  const actions = useActions();
  const save = (change: Partial<WorktreeSettings>) => {
    if (settings !== null)
      void actions.saveSection("worktrees", { ...settings, ...change }, settings);
  };
  const disabled = settings === null;
  const project = state.repos[0]?.name;
  const prefix = settings?.branch_prefix ?? null;
  return (
    <SettingsSection
      title="Worktrees"
      help="A worktree is a second copy of a project on its own branch, so a chat can work without touching your files."
    >
      <TextRow
        label="Worktrees folder"
        help="Where new worktrees are made. Empty keeps them inside each project."
        value={settings?.folder ?? null}
        unset="Inside each project"
        message="Each project gets a folder in it. Leave it empty to keep them inside each project."
        placeholder="~/worktrees"
        disabled={disabled}
        {...(settings !== null &&
          project !== undefined && {
            mid: (
              <code className="dksp-branch">
                {settings.folder === null
                  ? `${project}/.claude/worktrees`
                  : `${settings.folder}/${project}`}
              </code>
            ),
          })}
        onSave={(text) => {
          save({ folder: ownText(text) });
        }}
      />
      <TextRow
        label="Branch name prefix"
        help="New worktree branches start with this."
        value={prefix}
        unset="-"
        message="New worktree branches start with this."
        placeholder="agent/"
        disabled={disabled}
        {...(prefix !== null && {
          mid: (
            <code className="dksp-branch">
              {prefix}
              <b>{SAMPLE_BRANCH}</b>
            </code>
          ),
        })}
        onSave={(text) => {
          save({ branch_prefix: text.trim() });
        }}
      />
      <SwitchRow
        label="Check out submodules"
        help="Also checks out the project's git submodules in each new worktree."
        on={settings?.submodules ?? false}
        disabled={disabled}
        onChange={(submodules) => {
          save({ submodules });
        }}
      />
      <SwitchRow
        label="Remove merged worktrees"
        help="Removes Nest's worktrees that hold nothing new and that no open chat uses."
        on={settings?.clean_merged ?? false}
        disabled={disabled}
        onChange={(clean_merged) => {
          save({ clean_merged });
        }}
      />
    </SettingsSection>
  );
}
