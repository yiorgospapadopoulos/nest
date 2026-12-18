"""Event type names. Clients filter on these strings, so treat them as a wire contract."""

from typing import Final

DEVICE_REVOKED: Final = "device.revoked"

# A repo was registered; global, `{name, repo}` as in REPO_UPDATED. Clients add it.
REPO_ADDED: Final = "repo.added"
# A repo was unregistered (its config deleted); global, the payload names it.
REPO_REMOVED: Final = "repo.removed"
# A repo's config changed on its own, such as a plain folder that became a git repository
# (D041); global, `{name, repo}` with the whole repo. Clients replace their copy.
REPO_UPDATED: Final = "repo.updated"
# The user reordered the projects (D090); global, `{order}` with every repo's name in the
# new order. Clients sort their list by it.
REPOS_REORDERED: Final = "repos.reordered"
# A git project's branch map may have changed (B96): Nest added or removed a worktree, or
# the poller saw its worktrees or the project folder's branch change; ephemeral and
# global, `{name}` of the repo. Clients read its branch map again.
REPO_BRANCHES_CHANGED: Final = "repo.branches_changed"

# A folder's dev server run (B108); ephemeral and global, matched to chats by `folder`.
# Its state or listening ports changed: `{folder, repo, status}` with the RunStatus that
# `GET /api/sessions/{id}/run` serves.
RUN_CHANGED: Final = "run.changed"
# What the run wrote, `{folder, text}`: raw, terminal escapes included, as read, so it may
# end mid-line. A start's first chunk is the `$ <command>` line.
RUN_OUTPUT: Final = "run.output"

# Agent sessions; all carry the session id. SESSION_DELTA is ephemeral (never stored).
SESSION_CREATED: Final = "session.created"
# Renamed, pinned, archived or new controls; carries the changed fields and the session.
SESSION_UPDATED: Final = "session.updated"
SESSION_STATE: Final = "session.state"
# Where the session works now, `{path, branch, base_ref, linked, missing, existing, failed}`;
# a chat that moved (B119) adds `{mode, worktree_path, earlier_worktrees}`, with `path` its
# folder and `branch` null in the project folder, and a `session.updated` follows.
SESSION_WORKSPACE: Final = "session.workspace"
SESSION_SETUP_FAILED: Final = "session.setup_failed"
SESSION_USER_MESSAGE: Final = "session.user_message"
SESSION_MESSAGE: Final = "session.message"
SESSION_DELTA: Final = "session.delta"
# The main agent started (`{active: true}`) or finished a thinking block; ephemeral (D045).
SESSION_THINKING: Final = "session.thinking"
# Thinking text as it is written, `{text, parent_tool_use_id}` (null for the main agent);
# ephemeral, the finished block arrives in a SESSION_MESSAGE (B59).
SESSION_THINKING_DELTA: Final = "session.thinking_delta"
# A subagent's text as it is written, `{text, parent_tool_use_id}` naming the Agent call
# that started it; ephemeral, like SESSION_DELTA for the main agent (B59).
SESSION_SUBAGENT_DELTA: Final = "session.subagent_delta"
# A hook from the user's setup finished with something to show (B59): `{hook_id,
# hook_name, hook_event, outcome, exit_code, system_message, output}`; stored, also
# between turns.
SESSION_HOOK: Final = "session.hook"
SESSION_RESULT: Final = "session.result"
# The engine's guess at the user's next message, `{text}`, after a turn (B179); `{text:
# null}` when it goes: a turn starts or the chat is rewound. Ephemeral, never in the
# transcript; `GET /api/sessions/{id}` has the current one as `suggestion`.
SESSION_SUGGESTION: Final = "session.suggestion"
# A note for the transcript, `{kind, text}`: compacted, cleared, model_fallback or
# api_retry (the first of a turn). Clients show the text as a muted line.
SESSION_NOTICE: Final = "session.notice"
# Not a session event (its events are deleted with it): the payload names the session.
SESSION_DELETED: Final = "session.deleted"
# Snapshots of the agent's task list and of its agents (main and subagents).
SESSION_TASKS: Final = "session.tasks"
SESSION_AGENTS: Final = "session.agents"
# A subagent or background command the engine runs as a task started, moved to the
# background or finished; stored, possibly between turns. Tracking reads it.
SESSION_AGENT_TASK: Final = "session.agent_task"
# The whole task list an engine's own plan reports (Codex, ACP; B112): `{steps: [{text,
# status}], parent_tool_use_id}`, null for the main agent, else the call that started the
# subagent or called pixie. Stored; tracking reads it as Claude's TaskCreate and TaskUpdate.
SESSION_PLAN: Final = "session.plan"
# A pixie called with call_pixie paused at the usage limit (`paused: true`) or went on
# (`false`), `{tool_use_id, paused}` (B112). Stored; tracking shows it on the call's row.
SESSION_AGENT_PAUSED: Final = "session.agent_paused"
# The session's queued follow-up messages after any change, oldest first (D032); those
# written into the running turn are `sent` until the agent reads them (B59).
SESSION_QUEUED: Final = "session.queued"
# The conversation was rewound to before the user message of event `message` (B59): the
# session's events `message` to `through` are deleted; clients drop them too. Events after
# `through` (what the cut run said as it opened) stay. `{message, through, text,
# attachments}`, the message for the composer.
SESSION_REWOUND: Final = "session.rewound"
# How full the agent's context window is, after each turn (D032).
SESSION_CONTEXT: Final = "session.context"
# The session's pull request status on GitHub changed (D034): `{pr}`.
SESSION_PR: Final = "session.pr"
# The review comments on the session's pull request changed, or which of them went to
# the agent (B101): `{review}` as in the session's `review`.
SESSION_PR_REVIEW: Final = "session.pr_review"
# The session looks stuck, `{reason, since, details}` as in the session's `stuck`, or no
# longer does, `{reason}` of the flag that cleared (D036).
SESSION_STUCK: Final = "session.stuck"
SESSION_UNSTUCK: Final = "session.unstuck"
# The chat paused at the usage limit, `{limit_pause}` as in the session's `limit_pause`
# (B78); its messages wait until the daemon goes on at `resume_at`. The pause cleared,
# `{reason}`: `reset` (the daemon goes on), `resumed` (Resume now or Send now), `stopped`
# (the user's Stop), `archived` or `closed`. Both follow the `session.updated` of the field.
SESSION_LIMIT_PAUSED: Final = "session.limit_paused"
SESSION_LIMIT_CLEARED: Final = "session.limit_cleared"
# Autopilot settled something for the user (B120), `{decision}` with the whole decision as
# on the run; stored, at that place in the transcript. A called pixie's goes to the chat
# that owns the run.
SESSION_AUTOPILOT_DECISION: Final = "session.autopilot_decision"
# An Autopilot run ended (B120), `{report}`; stored, after the agent's last message of the
# run, and it stays in the chat like a message.
SESSION_AUTOPILOT_REPORT: Final = "session.autopilot_report"

# The approval queue; each carries the full item and its session id.
APPROVAL_CREATED: Final = "approval.created"
APPROVAL_RESOLVED: Final = "approval.resolved"

# Git actions the daemon performs after the user approves a session's work.
GIT_COMMITTED: Final = "git.committed"
GIT_PUSHED: Final = "git.pushed"
GIT_FAILED: Final = "git.failed"
PR_OPENED: Final = "pr.opened"
# The daemon merged the session's pull request after the user approved: `{url, method}`.
PR_MERGED: Final = "pr.merged"

# Something the user should hear about; delivery channels subscribe to these.
NOTIFY: Final = "notify"

# The connectors list (MCP servers and claude.ai connectors) after a status changed; global.
CONNECTORS_UPDATED: Final = "connectors.updated"

# The Claude Code chats of some repos changed (new, updated, adopted, archived, opened or
# closed in Claude Code); ephemeral and global, the payload names the repos. Clients list
# them again.
CLAUDE_CHATS_UPDATED: Final = "claude_chats.updated"

# Claude's subscription usage windows, `{five_hour, seven_day}`; global, not per session.
USAGE_UPDATED: Final = "usage.updated"
# Another engine's usage windows (B91), `{provider: "codex", five_hour, seven_day}`; global.
USAGE_PROVIDER_UPDATED: Final = "usage.provider_updated"
# A usage window first reached `[usage] warn_percent` in its period (D104); global,
# `{window: "five_hour" | "seven_day", utilization (0 to 1), resets_at}`.
USAGE_WARNING: Final = "usage.warning"

# Pixies (D072); global. A pixie was created or changed, `{pixie}` with the whole pixie,
# or deleted, `{pixie_id}`. Clients replace or drop their copy.
PIXIE_UPDATED: Final = "pixie.updated"
PIXIE_DELETED: Final = "pixie.deleted"
# Pixie teams (B40); global. A team was created or changed (a new leader too), `{team}`
# with the whole team, or deleted, `{id}`; its pixies are announced first, without it.
PIXIE_TEAM_UPDATED: Final = "pixie_team.updated"
PIXIE_TEAM_DELETED: Final = "pixie_team.deleted"
# A card in a pixie's chat, stored as one of its session events (B41): `{kind, session_id}`.
# `session`: a chat the pixie started, shown with its live state; `pr`: that chat's pull
# request, shown with its checks and review state. Clients render both from their stores.
# B42 adds `{kind: "report", report_id}`, `{kind: "choices", options}` (reply buttons) and
# `{kind: "habit_suggestion", habit: {name, prompt, schedule, triggers}}`.
PIXIE_CARD: Final = "pixie.card"
# A pixie reported something (B42), `{report}` with the whole report; global. Read reports
# follow as `{ids}`.
PIXIE_REPORT: Final = "pixie.report"
PIXIE_REPORT_READ: Final = "pixie.report_read"
# Pixie habits (B42); global. A habit was created or changed, or its runs moved its last
# run or next due time, `{habit}` with the whole habit; or deleted, `{id, pixie_id}`. A
# run's outcome changed (queued, running, then how it ended), `{run}`.
HABIT_UPDATED: Final = "habit.updated"
HABIT_DELETED: Final = "habit.deleted"
HABIT_RUN_UPDATED: Final = "habit.run_updated"
# A project's GitHub trigger took an event (B148): `{repo, activity}`, the trigger's last
# activity as `GET /api/repos/{name}/triggers/activity` lists it; global.
TRIGGER_ACTIVITY: Final = "trigger.activity"

# The pixies a project chat called, as its group (B46): `{group}`, its solo pixies and
# teams as `GET /api/sessions/{id}/pixies` lists them; after a call starts, changes state
# or continues, and after Send away. Stored.
SESSION_PIXIES: Final = "session.pixies"

# Settings (D104); all global. The Claude account after a sign in, sign out or a failed
# sign in: `GET /api/accounts/claude`'s body plus `error` (null unless it failed).
ACCOUNT_CLAUDE: Final = "account.claude"
# The Codex account after a sign in, a cancelled or failed one, or a sign out (B94):
# `GET /api/accounts/codex`'s body with `error` (null unless signing in failed).
ACCOUNT_CODEX: Final = "account.codex"
# Every engine account (B98) after any change: added, signed in or out, a sign in's
# outcome, renamed, made active, removed, or new usage windows; `GET /api/accounts`'s body.
# ACCOUNT_CLAUDE and ACCOUNT_CODEX keep coming for the active accounts.
ACCOUNTS_CHANGED: Final = "accounts.changed"
# An ACP engine's install changed (B107), ephemeral and global: `{name, state, version,
# state_detail}` as in `GET /api/providers`. Clients load the providers again.
ENGINE_STATE: Final = "engine.state"
# The engine updates' state changed: a check or a prepare started or ended, an update is
# ready, or a notice came or went; ephemeral and global, `GET /api/updates`'s body.
UPDATES_CHANGED: Final = "updates.changed"
# Installing Claude Code: `{state: "running" | "done" | "failed", message}`, then the new
# `GET /api/claude-code` body as CLAUDE_CODE_UPDATED.
CLAUDE_CODE_INSTALL: Final = "claude_code.install"
CLAUDE_CODE_UPDATED: Final = "claude_code.updated"
# Plugins or marketplaces changed through Nest, `{}`; clients list them again.
EXTENSIONS_UPDATED: Final = "extensions.updated"
# Settings > Configuration (B97): an engine's setup files changed on disk, whoever changed
# them; ephemeral and global, `{scope: "user" | "repo", repo}` with the repo's name or
# null. Clients fetch the page (or the project's part) again.
CONFIGURATION_CHANGED: Final = "configuration.changed"
# Local models (B106) were added or removed, or their engine or `local_only` changed;
# ephemeral and global, `{}`. Clients fetch `GET /api/local/models` again.
LOCAL_MODELS_CHANGED: Final = "local_models.changed"
# Claude Code reported another list of models than before (B136), as after its first sign
# in; ephemeral and global, `{}`. Clients fetch `GET /api/models` again.
ENGINE_MODELS: Final = "engine.models"
# Artifacts (B79). The chat's agent saved one, at that place in its transcript (stored):
# `{artifact_id, version, title, kind, action}`, `action` `created` or `updated`, or
# `edited` when the user saved a document section in the reader (B88).
SESSION_ARTIFACT: Final = "session.artifact"
# Global, each with `unseen`, the count of artifacts whose latest version is not opened
# yet, and `unseen_by_repo`, that count of each project that has any (B160). Saved:
# `{artifact, action, version, unseen, unseen_by_repo}` with the whole artifact. Seen
# (opened while unseen) or deleted: `{artifact_id, unseen, unseen_by_repo}`.
ARTIFACT_SAVED: Final = "artifact.saved"
ARTIFACT_SEEN: Final = "artifact.seen"
ARTIFACT_DELETED: Final = "artifact.deleted"
# Ephemeral (B88): what an artifact's page stores changed, `{artifact_id, set, remove, clear,
# client}` with the new values, so the user's other open pages stay in step; `client` is
# the writer's own id, if it sent one, so it can skip its echo.
ARTIFACT_STORAGE: Final = "artifact.storage"
# Ephemeral (B88): an artifact's page asked Claude, `{artifact_id, state, remaining, limit}`,
# `state` `started` or `finished`, `remaining` the asks it has left today of `limit` a day;
# readers show it working.
ARTIFACT_ASK: Final = "artifact.ask"
# Settings > Performance (B115): a run started or finished, `{id, state}` with `state`
# `running`, `done` or `failed`; ephemeral and global. Open pages read `GET /api/perf`.
PERF_RUN: Final = "perf.run"
# Computer use (B150). A new screenshot of what the chat uses, after each look and action
# (ephemeral): `{target, label, seq}`; the PNG is at `GET /api/sessions/{id}/computer/frame`.
COMPUTER_FRAME: Final = "computer.frame"
# What the chat holds now (stored): `{targets}`, each `{key, name}`; empty when it let them
# go, its turn ended or Stop.
COMPUTER_STATE: Final = "computer.state"
# An outside client was switched on or off, or its level changed (B151); global,
# `{client}` with the whole client as Settings shows it.
OUTSIDE_CLIENT_CHANGED: Final = "outside_client.changed"
# Side chats (B177.8); ephemeral and per-session, never stored in the main chat transcript.
# Snapshot of the side chat after a message, completion, bring-back or error: `{side_chat}`.
SIDE_CHAT_UPDATED: Final = "side_chat.updated"
# Token-level streaming delta for the side chat reply: `{text}`.
SIDE_CHAT_DELTA: Final = "side_chat.delta"
# The side chat was closed or discarded: `{session_id}`.
SIDE_CHAT_CLOSED: Final = "side_chat.closed"
