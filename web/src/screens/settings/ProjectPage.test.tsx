import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ApiError } from "../../api/client.ts";
import type { Artifact, RepoConfig, Session } from "../../api/types.ts";
import { fakeApi, type FakeApi } from "../../test/fakeApi.ts";
import { projectConfiguration, repo, session, skillItem } from "../../test/fixtures.ts";
import { renderApp } from "../../test/render.tsx";
import { openSettings } from "../../test/settings.ts";

function withRepos(
  repos: RepoConfig[] = [repo("todo-ui"), repo("narwhal")],
  sessions: Session[] = [],
  api: FakeApi = fakeApi(),
) {
  api.repos.mockResolvedValue(repos);
  api.sessions.mockImplementation((archived) =>
    Promise.resolve(sessions.filter((s) => (s.archived_at !== null) === archived)),
  );
  // The Mac answers with the project as changed.
  api.updateRepo.mockImplementation((name, patch) => {
    const before = repos.find((r) => r.name === name) ?? repo(name);
    const { icon, icon_color, default_branch, remote_url, default: mode, ...worktree } = patch;
    return Promise.resolve({
      ...before,
      ...(icon === undefined ? {} : { icon }),
      ...(icon_color === undefined ? {} : { icon_color }),
      ...(default_branch === undefined ? {} : { default_branch }),
      ...(remote_url === undefined ? {} : { remote_url }),
      worktree: {
        ...before.worktree,
        ...worktree,
        ...(mode === undefined ? {} : { default: mode }),
      },
    });
  });
  return api;
}

/**
 * The project's page, reached from the Settings list. Opening it from the Chats tab's
 * project menu, and going back there, belongs to that tab's tests (B102 stage 2, Lists).
 */
async function openFromProjects(...args: Parameters<typeof withRepos>) {
  const api = withRepos(...args);
  const rendered = await openSettings("todo-ui", { api });
  await screen.findByRole("heading", { level: 1, name: "todo-ui" });
  return rendered;
}

const tab = (name: string) =>
  within(screen.getByRole("group", { name: "Project settings" })).getByRole("button", { name });

const pressed = (group: HTMLElement) =>
  within(group)
    .getAllByRole("button")
    .filter((b) => b.getAttribute("aria-pressed") === "true")
    .map((b) => b.textContent);

describe("project page", () => {
  it("shows the project's folder and kind, in the address", async () => {
    await openFromProjects();

    expect(screen.getByRole("tab", { name: "Settings" })).toHaveAttribute("aria-selected", "true");
    expect(window.location.pathname).toBe("/settings/projects/todo-ui");
    expect(screen.getByText("/Users/me/todo-ui")).toBeInTheDocument();
    expect(screen.getByText("Git repository")).toBeInTheDocument();
  });

  it("opens from the Settings list and goes back to it", async () => {
    const { user } = await openSettings("narwhal", { api: withRepos() });

    expect(screen.getByRole("heading", { level: 1, name: "narwhal" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Back to Settings" }));
    expect(screen.getByRole("heading", { level: 1, name: "Settings" })).toBeInTheDocument();
    // Tapping the Settings tab again also goes back to the list.
    await user.click(screen.getByRole("button", { name: "narwhal" }));
    await user.click(screen.getByRole("tab", { name: "Settings" }));
    expect(screen.getByRole("heading", { level: 1, name: "Settings" })).toBeInTheDocument();
  });

  it("opens from its address", async () => {
    window.history.replaceState(null, "", "/settings/projects/narwhal");
    await renderApp({ api: withRepos() });

    expect(await screen.findByRole("heading", { level: 1, name: "narwhal" })).toBeInTheDocument();
    window.history.replaceState(null, "", "/");
  });

  it("sets the default branch from the local branches", async () => {
    const { user, api } = await openFromProjects();
    const branch = screen.getByLabelText("Default branch");
    await waitFor(() => {
      expect(
        within(branch)
          .getAllByRole("option")
          .map((o) => o.textContent),
      ).toEqual(["develop", "main"]);
    });

    await user.selectOptions(branch, "develop");

    expect(api.updateRepo).toHaveBeenCalledWith("todo-ui", { default_branch: "develop" });
    await waitFor(() => {
      expect(screen.getByLabelText("Default branch")).toHaveValue("develop");
    });
  });

  it("keeps the default branch when the Mac refuses it, and copes with none", async () => {
    const api = fakeApi();
    api.updateRepo.mockRejectedValueOnce(new ApiError(422, "no such branch"));
    const { user } = await openFromProjects(
      [{ ...repo("todo-ui"), default_branch: null }],
      undefined,
      api,
    );
    const branch = screen.getByLabelText("Default branch");
    await waitFor(() => {
      expect(within(branch).getAllByRole("option")).toHaveLength(3);
    });

    await user.selectOptions(branch, "main");

    expect(await screen.findByText("no such branch")).toBeInTheDocument();
    expect(branch).toHaveValue("");
  });

  it("keeps the default branch listed when the branches cannot load", async () => {
    const api = fakeApi();
    api.branches.mockRejectedValue(new ApiError(409, "not a git repository"));
    await openFromProjects(undefined, undefined, api);

    expect(await screen.findByText("not a git repository")).toBeInTheDocument();
    expect(
      within(screen.getByLabelText("Default branch"))
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["main"]);
  });

  it("changes where the project pushes after a confirmation", async () => {
    const { user, api } = await openFromProjects();
    expect(screen.getByText("git@github.com:me/todo-ui.git")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Change" }));
    const field = screen.getByLabelText("Remote address");
    await user.clear(field);
    await user.type(field, "git@github.com:me/other.git");
    await user.click(screen.getByRole("button", { name: "Next" }));
    const confirm = await screen.findByRole("alertdialog", {
      name: "Push todo-ui to git@github.com:me/other.git?",
    });
    await user.click(within(confirm).getByRole("button", { name: "Push here" }));

    expect(api.updateRepo).toHaveBeenCalledWith("todo-ui", {
      remote_url: "git@github.com:me/other.git",
    });
    expect(await screen.findByText("git@github.com:me/other.git")).toBeInTheDocument();
  });

  it("sets a remote where none is recorded, and can be cancelled", async () => {
    const { user, api } = await openFromProjects([{ ...repo("todo-ui"), remote_url: null }]);
    expect(screen.getByText("No remote yet")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Set remote" }));
    await user.click(screen.getByRole("button", { name: "Close" }));
    await user.click(screen.getByRole("button", { name: "Set remote" }));
    await user.type(screen.getByLabelText("Remote address"), "git@x:y.git");
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Cancel" }),
    );

    expect(api.updateRepo).not.toHaveBeenCalled();
  });

  it("sets where the project's new chats work", async () => {
    const { user, api } = await openFromProjects();
    await user.click(tab("Chats and worktrees"));
    const modes = screen.getByRole("group", { name: "Work in" });

    expect(pressed(modes)).toEqual(["New worktree"]);
    await user.click(within(modes).getByRole("button", { name: "Current branch" }));
    await waitFor(() => {
      expect(pressed(modes)).toEqual(["Current branch"]);
    });
    await user.click(within(modes).getByRole("button", { name: "Same as Settings" }));

    expect(api.updateRepo.mock.calls).toEqual([
      ["todo-ui", { default: false }],
      ["todo-ui", { default: null }],
    ]);
  });

  it("keeps where chats work when the Mac refuses", async () => {
    const api = withRepos();
    api.updateRepo.mockRejectedValueOnce(new ApiError(500, "Could not write the config"));
    const { user } = await openFromProjects(undefined, undefined, api);
    await user.click(tab("Chats and worktrees"));

    await user.click(screen.getByRole("button", { name: "Current branch" }));

    expect(await screen.findByText("Could not write the config")).toBeInTheDocument();
    expect(pressed(screen.getByRole("group", { name: "Work in" }))).toEqual(["New worktree"]);
  });

  it("adds and removes linked files and setup commands, and sets the time limit", async () => {
    const configured = {
      ...repo("todo-ui"),
      worktree: {
        ...repo("todo-ui").worktree,
        default: null,
        link: [".env"],
        setup_timeout_seconds: 120,
      },
    };
    const { user, api } = await openFromProjects([configured]);
    await user.click(tab("Chats and worktrees"));

    await user.click(screen.getByRole("button", { name: "Add to Setup commands" }));
    await user.type(screen.getByRole("textbox", { name: "Setup commands" }), "npm ci{Enter}");
    await waitFor(() => {
      expect(api.updateRepo).toHaveBeenCalledWith("todo-ui", { setup: ["npm ci"] });
    });
    // One already there is not added again.
    await user.click(screen.getByRole("button", { name: "Add to Linked files" }));
    await user.type(screen.getByRole("textbox", { name: "Linked files" }), ".env{Enter}");
    expect(api.updateRepo).not.toHaveBeenCalledWith("todo-ui", { link: [".env", ".env"] });
    await user.click(screen.getByRole("button", { name: "Remove .env" }));
    await waitFor(() => {
      expect(api.updateRepo).toHaveBeenCalledWith("todo-ui", { link: [] });
    });

    const limit = screen.getByLabelText("Setup time limit");
    expect(
      within(limit)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["2 minutes", "5 minutes", "15 minutes", "30 minutes"]);
    await user.selectOptions(limit, "30");
    expect(api.updateRepo).toHaveBeenCalledWith("todo-ui", { setup_timeout_seconds: 1800 });
  });

  it("sets the project's own worktree choices, and follows the default again", async () => {
    const { user, api } = await openFromProjects();
    await user.click(tab("Chats and worktrees"));
    const clean = screen.getByRole("group", { name: "Remove merged worktrees" });

    expect(pressed(clean)).toEqual(["Same as Settings"]);
    await user.click(within(clean).getByRole("button", { name: "On" }));
    await waitFor(() => {
      expect(pressed(clean)).toEqual(["On"]);
    });
    await user.click(within(clean).getByRole("button", { name: "Same as Settings" }));
    await user.click(screen.getByRole("button", { name: "Change Worktrees folder" }));
    await user.type(screen.getByRole("textbox", { name: "Worktrees folder" }), "~/wt{Enter}");
    await waitFor(() => {
      expect(screen.getByText("~/wt")).toBeInTheDocument();
    });
    await user.click(screen.getByRole("button", { name: "Change Worktrees folder" }));
    await user.clear(screen.getByRole("textbox", { name: "Worktrees folder" }));
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => {
      expect(api.updateRepo.mock.calls).toEqual([
        ["todo-ui", { clean_merged: true }],
        ["todo-ui", { clean_merged: null }],
        ["todo-ui", { folder: "~/wt" }],
        ["todo-ui", { folder: null }],
      ]);
    });
  });

  it("sets the tab icon and its colour", async () => {
    const { user, api } = await openFromProjects();
    api.updateRepo.mockResolvedValue({ ...repo("todo-ui"), icon: "moth" });
    expect(screen.queryByRole("group", { name: "Sprite" })).toBeNull();
    expect(screen.getByRole("button", { name: "Default colour" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Pixie sprite" }));
    expect(api.updateRepo).toHaveBeenLastCalledWith("todo-ui", { icon: "bluebell" });
    const sprites = await screen.findByRole("group", { name: "Sprite" });
    await user.click(within(sprites).getByRole("button", { name: "moth" }));
    expect(api.updateRepo).toHaveBeenLastCalledWith("todo-ui", { icon: "moth" });
    await user.click(screen.getByRole("button", { name: "Colour #46A758" }));
    expect(api.updateRepo).toHaveBeenLastCalledWith("todo-ui", { icon_color: "#46A758" });
    await user.click(screen.getByRole("button", { name: "Default colour" }));
    expect(api.updateRepo).toHaveBeenLastCalledWith("todo-ui", { icon_color: null });
  });

  it("keeps a chosen sprite when switching from initials and back", async () => {
    const styled = { ...repo("todo-ui"), icon: "dragonfly" as const, icon_color: "#46A758" };
    const { user, api } = await openFromProjects([styled]);

    expect(
      within(screen.getByRole("group", { name: "Sprite" })).getByRole("button", {
        name: "dragonfly",
      }),
    ).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "Pixie sprite" }));
    expect(api.updateRepo).toHaveBeenLastCalledWith("todo-ui", { icon: "dragonfly" });
    await user.click(screen.getByRole("button", { name: "Initials" }));
    expect(api.updateRepo).toHaveBeenLastCalledWith("todo-ui", { icon: null });
  });

  it("counts the project's artifacts and has the Artifacts view button", async () => {
    const api = fakeApi();
    api.artifacts.mockResolvedValue([{ id: "a" } as Artifact, { id: "b" } as Artifact]);
    const { user } = await openFromProjects(undefined, undefined, api);
    await user.click(tab("Chats and worktrees"));

    expect(await screen.findByText("2 artifacts")).toBeInTheDocument();
    expect(api.artifacts).toHaveBeenCalledWith({ repo: "todo-ui" });
    // The Artifacts view opens on this project, with every project one tap away.
    await user.click(screen.getByRole("button", { name: "Open Artifacts view" }));
    const sheet = await screen.findByRole("dialog", { name: "Artifacts" });
    expect(within(sheet).getByRole("button", { name: "This project" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(within(sheet).getByRole("button", { name: "All" })).toBeInTheDocument();
    expect(api.artifacts).toHaveBeenLastCalledWith({ repo: "todo-ui" });
    await user.click(within(sheet).getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("dialog", { name: "Artifacts" })).not.toBeInTheDocument();
  });

  it.each([
    ["one artifact", () => Promise.resolve([{ id: "a" } as Artifact]), "1 artifact"],
    ["no artifacts", () => Promise.resolve([]), "None yet"],
    [
      "no Artifacts on the Mac yet",
      () => Promise.reject(new ApiError(404, "Not Found")),
      "None yet",
    ],
  ])("says so for %s", async (_, answer, text) => {
    const api = fakeApi();
    api.artifacts.mockImplementation(answer);
    const { user } = await openFromProjects(undefined, undefined, api);
    await user.click(tab("Chats and worktrees"));

    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(screen.queryByText("Not Found")).not.toBeInTheDocument();
  });

  it("ignores a count that arrives after leaving the tab", async () => {
    const api = fakeApi();
    let finish: (value: Artifact[]) => void = () => undefined;
    api.artifacts.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const { user } = await openFromProjects(undefined, undefined, api);
    await user.click(tab("Chats and worktrees"));
    expect(screen.getByText("Loading...")).toBeInTheDocument();
    await user.click(tab("General"));

    finish([]);
    await waitFor(() => {
      expect(screen.queryByText("None yet")).not.toBeInTheDocument();
    });
  });

  it("shows no worktree settings for a plain folder", async () => {
    const folder = { ...repo("todo-ui"), git: false, default_branch: null };
    const { user } = await openFromProjects([folder]);

    expect(
      within(screen.getByRole("group", { name: "Project settings" }))
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["General", "Chats and worktrees", "Instructions and tools"]);
    expect(screen.getByText("Plain folder")).toBeInTheDocument();
    expect(screen.queryByLabelText("Default branch")).toBeNull();
    await user.click(tab("Chats and worktrees"));
    expect(screen.getByRole("region", { name: "Artifacts" })).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Work in" })).toBeNull();
  });

  it("remove a project without chats after confirming; its folder stays", async () => {
    const { user, api } = await openFromProjects();
    const remove = () => screen.getByRole("button", { name: "Remove" });

    await user.click(remove());
    await user.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Cancel" }),
    );
    expect(api.removeRepo).not.toHaveBeenCalled();
    await user.click(remove());
    const confirm = await screen.findByRole("alertdialog", { name: "Remove todo-ui?" });
    expect(confirm).toHaveTextContent("Nest forgets this project. Its folder stays as it is.");
    expect(confirm).not.toHaveTextContent("deleted");
    await user.click(within(confirm).getByRole("button", { name: "Remove" }));

    expect(api.removeRepo).toHaveBeenCalledWith("todo-ui", false);
    expect(await screen.findByText("Removed todo-ui")).toBeInTheDocument();
    // Back on the list, where it was opened from.
    expect(await screen.findByRole("heading", { level: 1, name: "Settings" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "todo-ui" })).not.toBeInTheDocument();
  });

  it("say that removing deletes the project's chats, and delete them", async () => {
    const chats = [
      session({ id: "a" }),
      session({ id: "b", archived_at: "2026-10-06T11:00:00Z" }),
      session({ id: "c", repo: "narwhal" }),
    ];
    const { user, api } = await openFromProjects(undefined, chats);

    await user.click(screen.getByRole("button", { name: "Remove" }));
    const confirm = await screen.findByRole("alertdialog", { name: "Remove todo-ui?" });
    // B96: the branches stay; only the worktrees go (B102 item 30).
    expect(confirm).toHaveTextContent(
      "Its 2 chats are deleted for good, with their worktrees and history; their branches stay.",
    );
    await user.click(within(confirm).getByRole("button", { name: "Remove" }));

    expect(api.removeRepo).toHaveBeenCalledWith("todo-ui", true);
    expect(await screen.findByText("Removed todo-ui")).toBeInTheDocument();
  });

  it("say one chat in the singular, and keep the project when removing fails", async () => {
    const api = fakeApi();
    api.removeRepo.mockRejectedValueOnce(
      new ApiError(409, "repo 'todo-ui' still has 2 session(s)"),
    );
    const { user } = await openFromProjects(undefined, [session()], api);

    await user.click(screen.getByRole("button", { name: "Remove" }));
    const confirm = await screen.findByRole("alertdialog", { name: "Remove todo-ui?" });
    expect(confirm).toHaveTextContent(
      "Its chat is deleted for good, with its worktree and history; its branch stays.",
    );
    await user.click(within(confirm).getByRole("button", { name: "Remove" }));

    expect(await screen.findByText("repo 'todo-ui' still has 2 session(s)")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "todo-ui" })).toBeInTheDocument();
  });

  it("closes when the project is removed on the Mac", async () => {
    const { push } = await openSettings("todo-ui", { api: withRepos() });

    push({ type: "repo.removed", payload: { name: "todo-ui" } });

    expect(await screen.findByRole("heading", { level: 1, name: "Settings" })).toBeInTheDocument();
  });
});

describe("project configuration", () => {
  async function openConfiguration(api = fakeApi()) {
    const rendered = await openSettings("todo-ui", { api: withRepos(undefined, [], api) });
    await rendered.user.click(tab("Instructions and tools"));
    return rendered;
  }

  it("shows the project's instructions, skills and MCP servers, Claude only", async () => {
    const api = fakeApi();
    api.projectConfiguration.mockResolvedValue(
      projectConfiguration({
        instructions: [
          { path: "/Users/me/todo-ui/AGENTS.md", exists: false },
          { path: "/Users/me/todo-ui/CLAUDE.md", exists: true },
          { path: "/Users/me/todo-ui/docs/AGENTS.md", exists: true },
        ],
        skills: [
          skillItem({
            name: "publish-site",
            description: "Builds the PDF",
            source: "project",
            path: "/Users/me/todo-ui/.claude/skills/publish-site/SKILL.md",
          }),
          skillItem({ name: "bare", description: null, source: "project" }),
        ],
        mcp_servers: [{ name: "lighthouse", summary: "npx lighthouse-mcp", transport: "stdio" }],
      }),
    );
    const { user } = await openConfiguration(api);

    expect(api.projectConfiguration).toHaveBeenCalledWith("todo-ui");
    const instructions = await screen.findByRole("region", { name: "Instructions" });
    expect(within(instructions).getByText("Not made yet")).toBeInTheDocument();
    expect(within(instructions).getByText("Read by Claude")).toBeInTheDocument();
    expect(
      within(instructions).getByText("Read by Codex; Claude reads it when CLAUDE.md imports it"),
    ).toBeInTheDocument();
    expect(within(instructions).getByRole("button", { name: "Create AGENTS.md" })).toBeVisible();
    const skills = screen.getByRole("region", { name: "Skills" });
    expect(within(skills).getByText(".claude/skills · Claude only")).toBeInTheDocument();
    expect(within(skills).getByText("Builds the PDF")).toBeInTheDocument();
    const servers = screen.getByRole("region", { name: "MCP servers" });
    expect(within(servers).getByText(".mcp.json · Claude only")).toBeInTheDocument();
    expect(within(servers).getByText("npx lighthouse-mcp")).toBeInTheDocument();
    expect(screen.queryByText(/Open in VS Code|Open folder/)).toBeNull();

    await user.click(within(instructions).getByRole("button", { name: "Edit CLAUDE.md" }));
    const editor = await screen.findByRole("dialog", { name: "CLAUDE.md" });
    expect(editor).toHaveTextContent("~/todo-ui/CLAUDE.md · todo-ui");
    await user.click(within(editor).getByRole("button", { name: "Cancel" }));

    await user.click(within(skills).getByRole("button", { name: "Edit publish-site" }));
    expect(await screen.findByRole("dialog", { name: "publish-site" })).toHaveTextContent(
      "project skill",
    );
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    await user.click(within(servers).getByRole("button", { name: "Edit .mcp.json" }));
    expect(await screen.findByRole("dialog", { name: "MCP servers" })).toHaveTextContent(
      "~/todo-ui/.mcp.json · todo-ui",
    );
  });

  it("waits for the project's part, and follows changes on disk", async () => {
    const api = fakeApi();
    let first: (value: ReturnType<typeof projectConfiguration>) => void = () => undefined;
    api.projectConfiguration
      .mockReturnValueOnce(
        new Promise((resolve) => {
          first = resolve;
        }),
      )
      .mockResolvedValue(
        projectConfiguration({
          skills: [skillItem({ name: "fresh", source: "project" })],
        }),
      );
    const { push } = await openConfiguration(api);
    expect(screen.getByText("Loading...")).toBeInTheDocument();
    first(projectConfiguration());
    expect(await screen.findByText("No project skills yet")).toBeInTheDocument();
    expect(screen.getByText("No project servers yet")).toBeInTheDocument();

    push({ type: "configuration.changed", payload: { scope: "repo", repo: "narwhal" } });
    push({ type: "configuration.changed", payload: { scope: "repo", repo: "todo-ui" } });
    expect(await screen.findByText("fresh")).toBeInTheDocument();
    expect(api.projectConfiguration).toHaveBeenCalledTimes(2);
  });

  it("makes a project skill and opens it", async () => {
    const api = fakeApi();
    const { user } = await openConfiguration(api);
    await user.click(await screen.findByRole("button", { name: "New skill" }));

    const form = screen.getByRole("dialog", { name: "New skill" });
    expect(form).toHaveTextContent(
      "Made in the project's .claude/skills, which only Claude reads.",
    );
    await user.type(within(form).getByLabelText("Name"), "publish-site");
    await user.click(within(form).getByRole("button", { name: "Create" }));

    expect(api.createProjectSkill).toHaveBeenCalledWith("todo-ui", "publish-site", "");
    expect(await screen.findByRole("dialog", { name: "publish-site" })).toHaveTextContent(
      "~/todo-ui/.claude/skills/publish-site/SKILL.md · project skill",
    );
  });

  it("adds a server to the project's .mcp.json, and removes one", async () => {
    const api = fakeApi();
    const withServer = projectConfiguration({
      mcp_servers: [{ name: "lighthouse", summary: "npx lighthouse-mcp", transport: "stdio" }],
    });
    api.projectConfiguration.mockResolvedValue(withServer);
    api.putProjectMcpServer.mockResolvedValue(withServer);
    const { user } = await openConfiguration(api);

    await user.click(await screen.findByRole("button", { name: "Add server" }));
    const form = screen.getByRole("dialog", { name: "Add server" });
    expect(form).toHaveTextContent("Saved in the project's .mcp.json, which only Claude reads.");
    await user.type(within(form).getByLabelText("Name"), "docs");
    await user.click(within(form).getByRole("button", { name: "HTTP" }));
    await user.type(within(form).getByLabelText("URL"), "https://docs.example.com/mcp");
    await user.click(within(form).getByRole("button", { name: "Add" }));
    expect(api.putProjectMcpServer).toHaveBeenCalledWith("todo-ui", "docs", {
      transport: "http",
      url: "https://docs.example.com/mcp",
      headers: {},
    });
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Add server" })).toBeNull();
    });

    await user.click(screen.getByRole("button", { name: "Remove lighthouse" }));
    expect(api.deleteProjectMcpServer).toHaveBeenCalledWith("todo-ui", "lighthouse");
  });
});
