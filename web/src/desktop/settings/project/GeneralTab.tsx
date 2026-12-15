import { useEffect, useState } from "react";
import type { RepoConfig } from "../../../api/types.ts";
import { useActions, useStore } from "../../../store/context.ts";
import { useArchivedChats } from "../../../store/useLookups.ts";
import { useApi } from "../../context.ts";
import { Confirm } from "../../sheets/Alert.tsx";
import { Button } from "../../ui/controls.tsx";
import { shortPath, useSettingsChange } from "../config/util.ts";
import { Dropdown, SettingsRow, SettingsSection, Value } from "../rows.tsx";
import { LookSection } from "./LookSection.tsx";
import { TextAlert } from "./parts.tsx";
import type { SaveProject } from "./useProjectSaver.ts";
import { removalConsequence } from "./worktree.ts";

/** A project's folder, its git settings, its look, and Remove. */
export function GeneralTab({ repo, save }: { repo: RepoConfig; save: SaveProject }) {
  const api = useApi();
  const change = useSettingsChange();
  return (
    <>
      <SettingsSection title="Project">
        <SettingsRow label="Folder" mid={<Value text={shortPath(repo.path)} mono />}>
          <Button
            onClick={() => {
              change("Could not open the folder", () => api.openRepo(repo.name, "finder"));
            }}
          >
            Show in Files
          </Button>
        </SettingsRow>
        <SettingsRow label="Kind">
          <Value text={repo.git ? "Git repository" : "Plain folder"} />
        </SettingsRow>
        {repo.git && <GitRows repo={repo} save={save} />}
      </SettingsSection>
      <LookSection repo={repo} save={save} />
      <RemoveRow repo={repo} />
    </>
  );
}

function RemoveRow({ repo }: { repo: RepoConfig }) {
  const { state, actions } = useStore();
  const [removing, setRemoving] = useState(false);
  useArchivedChats();
  // Open and archived chats; the daemon deletes them with the project.
  const chats = Object.values(state.sessions)
    .filter((s) => s.repo === repo.name)
    .map((s) => s.id);
  return (
    <div className="dks-apart">
      <SettingsRow label="Remove from Nest">
        <Value text="Your files stay where they are" />
        <Button
          kind="danger"
          onClick={() => {
            setRemoving(true);
          }}
        >
          Remove
        </Button>
      </SettingsRow>
      {removing && (
        <Confirm
          title={`Remove ${repo.name} from Nest?`}
          message={removalConsequence(chats.length)}
          action="Remove"
          destructive
          onConfirm={() => void actions.removeRepo(repo.name, chats)}
          onClose={() => {
            setRemoving(false);
          }}
        />
      )}
    </div>
  );
}

function GitRows({ repo, save }: { repo: RepoConfig; save: SaveProject }) {
  const actions = useActions();
  const [branches, setBranches] = useState<string[]>([]);
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    let live = true;
    void actions.branches(repo.name).then((found) => {
      if (live && found !== null) setBranches(found);
    });
    return () => {
      live = false;
    };
  }, [actions, repo.name]);
  const url = repo.remote_url;
  return (
    <>
      <SettingsRow label="Default branch">
        <Dropdown
          label="Default branch"
          title={repo.default_branch ?? "-"}
          disabled={branches.length === 0}
          items={() =>
            branches.map((branch) => ({
              title: branch,
              checked: branch === repo.default_branch,
              onSelect: () => {
                if (branch !== repo.default_branch) {
                  save(repo.name, () => ({ default_branch: branch }));
                }
              },
            }))
          }
        />
      </SettingsRow>
      <SettingsRow label="Push to">
        <Button
          className={url === null ? undefined : "dkp-mono"}
          aria-label={url === null ? undefined : "Change the push address"}
          title={url ?? undefined}
          onClick={() => {
            setEditing(true);
          }}
        >
          <span>{url ?? "Set remote"}</span>
        </Button>
      </SettingsRow>
      {editing && (
        <TextAlert
          title={url === null ? "Set the push address" : "Change the push address"}
          message={`Nest pushes ${repo.name} only to this address.`}
          placeholder="git@github.com:you/repo.git"
          initial={url ?? ""}
          onSave={(text) => {
            const typed = text.trim();
            if (typed !== "") {
              save(repo.name, () => ({ remote_url: typed }), "Could not save the push address");
            }
          }}
          onClose={() => {
            setEditing(false);
          }}
        />
      )}
    </>
  );
}
