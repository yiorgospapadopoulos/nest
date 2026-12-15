import { useState } from "react";
import type { RepoConfig } from "../../../api/types.ts";
import { projectTabs, type ProjectTab } from "../catalog.ts";
import { HeaderTools } from "../header.tsx";
import { GeneralTab } from "../project/GeneralTab.tsx";
import { ToolsTab } from "../project/ToolsTab.tsx";
import { TriggersTab } from "../project/TriggersTab.tsx";
import { useProjectSaver } from "../project/useProjectSaver.ts";
import { WorktreesTab } from "../project/WorktreesTab.tsx";
import { SettingsTabs } from "../rows.tsx";
import "../project/project.css";

/** A project's settings in tabs beside its name (B81); changes save as they are made. */
export function ProjectPage({ repo }: { repo: RepoConfig }) {
  const [chosen, setChosen] = useState<ProjectTab>("General");
  const save = useProjectSaver();
  const tabs = projectTabs(repo.git);
  const tab = tabs.includes(chosen) ? chosen : "General";
  return (
    <>
      <HeaderTools>
        <span className="dkp-tabs">
          <SettingsTabs
            label="Project settings"
            tabs={tabs.map((t) => [t, t] as const)}
            selection={tab}
            onSelect={setChosen}
          />
        </span>
      </HeaderTools>
      {tab === "General" && <GeneralTab repo={repo} save={save} />}
      {tab === "Chats and worktrees" && <WorktreesTab repo={repo} save={save} />}
      {tab === "Instructions and tools" && <ToolsTab repo={repo} />}
      {tab === "Triggers" && <TriggersTab repo={repo} />}
    </>
  );
}
