import { useEffect } from "react";
import type { RepoConfig } from "../../../api/types.ts";
import { NEW_SERVER } from "../../../screens/settings/configText.ts";
import { useStore } from "../../../store/context.ts";
import { Fireflies } from "../../../ui/Fireflies.tsx";
import { Button } from "../../ui/controls.tsx";
import { ConfigModalsProvider } from "../config/ConfigModals.tsx";
import { useConfigModals } from "../config/modals.ts";
import { ToolRow, ToolSection } from "../config/ToolRows.tsx";
import { AddButton } from "../rows.tsx";
import { fileName, useOpenPath } from "../config/util.ts";

/**
 * The project's own instructions files, skills and `.mcp.json` servers, with the editor and
 * forms of Instructions and tools over it.
 */
export function ToolsTab({ repo }: { repo: RepoConfig }) {
  return (
    <ConfigModalsProvider>
      <ProjectTools repo={repo} />
    </ConfigModalsProvider>
  );
}

// Only Claude reads a project's own skills and servers.
const CLAUDE = ["claude"];

function ProjectTools({ repo }: { repo: RepoConfig }) {
  const { state, actions } = useStore();
  const modals = useConfigModals();
  const config = state.settings.projectConfiguration[repo.name];
  useEffect(() => {
    void actions.loadProjectConfiguration(repo.name);
  }, [actions, repo.name]);
  const skills = `${repo.path}/.claude/skills`;
  const openPath = useOpenPath();
  if (config === undefined) {
    return (
      <div className="dkc-loading">
        <Fireflies />
      </div>
    );
  }
  return (
    <>
      <ToolSection
        title="Instructions"
        help="Agents read this project's own files on top of the shared ones."
      >
        {config.instructions.map((file) => {
          const name = fileName(file.path);
          const claude = name === "CLAUDE.md";
          return (
            <ToolRow
              key={file.path}
              name={name}
              help={claude ? undefined : "Read by Codex; Claude reads it when CLAUDE.md imports it"}
              detail={file.exists ? "" : "Not made yet"}
              engines={claude ? CLAUDE : ["codex"]}
            >
              <Button
                aria-label={`${file.exists ? "Edit" : "Create"} ${name}`}
                onClick={() => {
                  modals.edit({ path: file.path, title: name, note: repo.name });
                }}
              >
                {file.exists ? "Edit" : "Create"}
              </Button>
            </ToolRow>
          );
        })}
      </ToolSection>
      <ToolSection
        title="Project skills"
        tools={
          <>
            {openPath !== null && (
              <Button
                kind="plain"
                title=".claude/skills"
                onClick={() => {
                  openPath(skills, false, true);
                }}
              >
                Open folder
              </Button>
            )}
            <AddButton
              title="New skill"
              onClick={() => {
                modals.form({ skill: { repo: repo.name, folder: skills } });
              }}
            />
          </>
        }
      >
        {config.skills.map((skill) => (
          <ToolRow
            key={skill.path}
            name={skill.name}
            detail={skill.description ?? ""}
            engines={CLAUDE}
            menu={() => [
              {
                title: "Edit",
                onSelect: () => {
                  modals.edit({ path: skill.path, title: skill.name, note: "project skill" });
                },
              },
            ]}
          />
        ))}
      </ToolSection>
      <ToolSection
        title="MCP servers"
        tools={
          <>
            <Button
              kind="plain"
              className="dkp-mono"
              aria-label="Edit .mcp.json"
              onClick={() => {
                modals.edit({
                  path: `${repo.path}/.mcp.json`,
                  title: "MCP servers",
                  note: repo.name,
                });
              }}
            >
              .mcp.json
            </Button>
            <AddButton
              title="Add server"
              onClick={() => {
                modals.form({ server: NEW_SERVER, isNew: true, repo: repo.name });
              }}
            />
          </>
        }
      >
        {config.mcp_servers.map((server) => (
          <ToolRow
            key={server.name}
            name={server.name}
            detail={server.summary}
            mono
            engines={CLAUDE}
            menu={() => [
              {
                title: "Remove",
                danger: true,
                onSelect: () => void actions.deleteProjectMcpServer(repo.name, server.name),
              },
            ]}
          />
        ))}
      </ToolSection>
    </>
  );
}
