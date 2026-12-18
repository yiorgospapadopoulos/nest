// The daemon's JSON shapes (daemon/src/nestd/**/models.py), field for field.

export type JsonValue =
  string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };
export type JsonObject = Record<string, JsonValue>;

export type SessionState =
  "starting" | "running" | "waiting" | "idle" | "interrupted" | "failed" | "closed";
export type Effort = "low" | "medium" | "high" | "xhigh" | "max";
// "auto" only for models that support it (`ModelOption.supports_auto_mode`).
export type PermissionMode = "default" | "acceptEdits" | "bypassPermissions" | "plan" | "auto";
// How Claude continues after a plan is approved.
export type PlanMode = "acceptEdits" | "default" | "auto";
export type SessionMode = "worktree" | "in_place";

/** How full the conversation's context window is, after the last turn. */
export interface ContextUsage {
  // 0 to 100, may be fractional.
  percent: number;
  used: number;
  limit: number;
}

export type PrState = "open" | "merged" | "closed";
// Skipped and neutral checks never block a merge.
export type CheckState = "pending" | "success" | "failure" | "skipped";
// "none" when the pull request has no checks.
export type ChecksState = "pending" | "success" | "failure" | "none";

export interface PrCheck {
  name: string;
  state: CheckState;
  url: string | null;
}

/** A pull request's last known status on GitHub (D034). */
export interface PrStatus {
  number: number;
  url: string;
  title: string;
  state: PrState;
  checks: {
    state: ChecksState;
    // Skipped checks count as passed.
    passed: number;
    failed: number;
    pending: number;
    items: PrCheck[];
  };
  // Null while GitHub is still working it out.
  mergeable: boolean | null;
  merge_state: string | null;
  review_decision: string | null;
  head_sha: string | null;
  created_at: string | null;
  changed_at: string;
  updated_at: string;
  // The branch it merges into. This and `auto_merge` are missing on daemons before B149.
  base_branch?: string | null;
  // Set while GitHub's own auto-merge is on (B149).
  auto_merge?: { method: MergeMethod; enabled_at: string | null } | null;
}

export type MergeMethod = "squash" | "merge" | "rebase";

/** The user asked Nest to merge the pull request once its checks pass (B149). */
export interface MergeWhenReady {
  method: MergeMethod;
  delete_branch: boolean;
}

/** Moving a stacked chat's branch onto where the branch under it went (B149). */
export interface Restack {
  upstream: string;
  onto: string;
  fetch: string | null;
  // The branch it moves onto.
  base: string;
  // Set once the branch was rebased and only a push is left.
  rebased: string | null;
  error: string | null;
}

/** A chat whose branch starts from another open chat's branch (B149). */
export interface ChatStack {
  // The session id of the chat under this one.
  parent: string | null;
  parent_branch: string | null;
  // Set while the branch has to move.
  restack: Restack | null;
}

/** A guide for reviewing the pull request, written as a markdown artifact (B149). */
export interface PrGuide {
  state: "writing" | "ready" | "failed";
  // The pull request's head it was written for.
  head_sha: string | null;
  artifact_id: string | null;
  error: string | null;
  // Set once it was posted on the pull request.
  comment_url: string | null;
  written_at: string | null;
}

export type StuckReason = "waiting" | "silent" | "repeating";

/** Why a running chat looks stuck (D036). */
export interface StuckFlag {
  // waiting: on a prompt; silent: no output; repeating: the same tool call.
  reason: StuckReason;
  // When the condition began.
  since: string;
  // One sentence, such as "No new output for 12 minutes".
  details: string;
}

// Which usage limit paused a chat, as Claude Code names it (B78).
export type PauseWindow =
  "five_hour" | "seven_day" | "seven_day_opus" | "seven_day_sonnet" | "overage";

/** A chat paused at a usage limit until `resume_at`, when the daemon goes on (B78). */
export interface LimitPause {
  // Null when Claude Code did not say; a newer daemon may send names this list lacks.
  window: PauseWindow | null;
  resets_at: string | null;
  resume_at: string;
  since: string;
}

// The percentage of the weekly usage window at which an Autopilot run stops (B120).
export type WeeklyCap = 50 | 60 | 70 | 80 | 90;

// What may stop a run before the task is done; both null, it runs until done.
export interface AutopilotBudget {
  stop_after_minutes: number | null;
  weekly_cap: WeeklyCap | null;
}

export interface SetAutopilot extends Partial<AutopilotBudget> {
  on: boolean;
}

/** An option a question offered. */
export interface DecisionOption {
  label: string;
  description: string | null;
  picked: boolean;
}

/** What Nest settled for the user during a run; `session.autopilot_decision` carries one. */
export interface AutopilotDecision {
  kind: "question" | "plan" | "allowed" | "denied";
  title: string;
  answer: string;
  at: string;
  options: DecisionOption[];
  reason: string | null;
  // A plan's text.
  detail: string | null;
}

/** A run in progress (B120). */
export interface AutopilotRun {
  started_at: string;
  // When the time budget runs out, counted from `started_at`; null without one.
  until: string | null;
  weekly_cap: WeeklyCap | null;
  // The permission mode the chat goes back to.
  mode: PermissionMode;
  follows_claude_code_mode: boolean;
  turns: number;
  idle_turns: number;
  nudges: number;
  nudged_since: string | null;
  errors: number;
  retry_at: string | null;
  summary: string | null;
  decisions: AutopilotDecision[];
}

export type AutopilotEnd = "done" | "time" | "weekly_cap" | "stuck" | "errors" | "stopped" | "off";

/** What a finished run did; `session.autopilot_report` carries it into the chat (B120). */
export interface AutopilotReport {
  started_at: string;
  ended_at: string;
  ended: AutopilotEnd;
  summary: string | null;
  turns: number;
  decisions: AutopilotDecision[];
}

/** A worktree a chat worked in before it moved (B119). */
export interface EarlierWorktree {
  path: string;
  branch: string | null;
  base_ref: string | null;
  started_at: string;
  ended_at: string;
  state: "kept" | "deleted";
}

export interface Session {
  id: string;
  repo: string;
  title: string;
  /** The name is still on its way: `title` is the quick one, which only Needs you shows. */
  title_pending?: boolean;
  prompt: string;
  mode: SessionMode;
  cwd: string | null;
  model: string | null;
  effort: Effort | null;
  // Where the engine compacts the chat by itself; null: the engine's own (B146).
  compact_at: number | null;
  // Its commands run in the engine's own sandbox (B177.2).
  sandbox?: boolean;
  permission_mode: PermissionMode;
  provider: string;
  base_ref: string | null;
  state: SessionState;
  worktree_path: string | null;
  branch: string | null;
  provider_session_id: string | null;
  created_at: string;
  updated_at: string;
  last_error: string | null;
  commit_sha: string | null;
  pr_url: string | null;
  allowed_tools: string[];
  pinned: boolean;
  archived_at: string | null;
  // Null until a turn reported it.
  context: ContextUsage | null;
  // Null until the daemon first read the pull request from GitHub.
  pr: PrStatus | null;
  // Up to three lines about the pull request Nest opened.
  pr_summary: string | null;
  // Set while the chat looks stuck.
  stuck: StuckFlag | null;
  // Set for a pixie's chat (D072).
  pixie_id: string | null;
  // The pixie that started this chat, if one did (B41).
  started_by_pixie: string | null;
  // The chat that started this chat with its start_chat tool (B177.8.1).
  started_by_session: string | null;
  // Set for a habit run's chat (B42): it has the pixie's pixie_id but is not its chat.
  habit_run_id: string | null;
  // Set while the chat waits for a usage limit to reset (B78); the chat is idle meanwhile.
  limit_pause: LimitPause | null;
  // Set while the chat runs on Autopilot (B120); it stays in Bypass meanwhile.
  autopilot: AutopilotRun | null;
  // The GitHub issue the chat was started from (B101).
  issue: IssueRef | null;
  // The project's GitHub trigger that started the chat (B148); missing on older daemons.
  started_by_trigger?: TriggerRef | null;
  // The pull request's review comments and which went to the agent (B101); null until read.
  review: PrReview | null;
  // Whether the chat can change worktree (B119). The next three are missing on daemons
  // before it.
  movable?: boolean;
  // Oldest first, never the current one.
  earlier_worktrees?: EarlierWorktree[];
  moved_at?: string | null;
  // Computer use (B150): the targets the user let the chat use.
  computer_targets: string[];
  // The next three are missing on daemons before B149.
  merge_when_ready?: MergeWhenReady | null;
  stack?: ChatStack | null;
  pr_guide?: PrGuide | null;
}

/** A Claude Code or Codex chat of a registered repo that Nest does not own (D028, B113). */
export interface ClaudeChat {
  id: string;
  // Missing means "claude" (daemons before B113).
  engine?: "claude" | "codex";
  repo: string;
  title: string;
  cwd: string;
  // The Claude Code worktree (<repo>/.claude/worktrees/<name>) it ran in, if any.
  worktree: string | null;
  created_at: string;
  last_activity_at: string;
  message_count: number;
  open_in_claude_code: boolean;
  // What started it, as Claude Code recorded it: "cli", "claude-desktop", "sdk-py"...
  entrypoint: string | null;
  // Started by a program through an Agent SDK; listed only on request.
  automated: boolean;
  // Archived in Nest only (D040); listed with the archived chats.
  archived: boolean;
}

export interface TrackedTask {
  id: string;
  subject: string;
  description: string | null;
  active_form: string | null;
  status: "pending" | "in_progress" | "completed" | "deleted";
}

/** A chat of a project that is working or has a task list showing, with that list (D092). */
export interface Goal {
  session_id: string;
  tasks: TrackedTask[];
}

export interface AgentStep {
  id: string;
  tool: string;
  arg: string;
  result: string | null;
}

export interface TrackedAgent {
  id: string;
  name: string;
  description: string | null;
  // The Agent call of the subagent that started it; null when the main agent did (B46).
  // Daemons before B46 send none.
  parent?: string | null;
  status: "running" | "done" | "failed";
  activity: string | null;
  started_at: string | null;
  finished_at: string | null;
  steps: AgentStep[];
}

/** A subagent or a background command, for the "N running · M completed" bar. */
export interface BackgroundItem {
  // The Agent or Bash tool use id.
  id: string;
  kind: "agent" | "bash";
  // The subagent's type, or the command.
  name: string;
  description: string | null;
  status: TrackedAgent["status"];
  started_at: string | null;
  finished_at: string | null;
}

export interface BackgroundSummary {
  running: number;
  // Finished, whether done or failed.
  completed: number;
  items: BackgroundItem[];
}

export interface QueuedAttachment {
  id: string;
  filename: string;
  media_type: string;
  size: number;
}

/**
 * A message sent while a turn runs that Claude has not read yet (B59): `sent` when it went
 * into the running turn, which reads it at its next step; otherwise it waits for the turn
 * to end (or, after a Stop, for the next message or Send now).
 */
export interface QueuedMessage {
  id: string;
  text: string;
  attachments: QueuedAttachment[];
  created_at: string;
  sent: boolean;
}

export interface SessionDetail extends Session {
  tasks: TrackedTask[];
  agents: TrackedAgent[];
  background: BackgroundSummary;
  // Oldest first.
  queued: QueuedMessage[];
  // The engine's suggested next message, until a turn starts (B179); daemons before send none.
  suggestion?: string | null;
}

/** What sending a message returns: the session, and the queued message when a turn runs. */
export interface SendResponse extends Session {
  queued_message: QueuedMessage | null;
}

/** A slash command or skill; the name has no leading slash. */
export interface SlashCommand {
  name: string;
  description: string | null;
  argument_hint: string | null;
}

export interface CommandAgent {
  name: string;
  description: string | null;
}

export interface CommandList {
  // Where the list came from: this session's agent, the repo's last known list, or nowhere.
  source: "session" | "repo" | "none";
  // Sorted by name.
  commands: SlashCommand[];
  agents: CommandAgent[];
  updated_at: string | null;
}

export type ApprovalKind =
  | "permission"
  | "question"
  | "review"
  | "plan"
  | "merge"
  // Pull request review comments waiting to go to the agent (B101).
  | "review_comments"
  // A stacked chat's branch has to move onto where the branch under it went (B149).
  | "restack";
export type ApprovalStatus = "pending" | "resolved" | "expired" | "superseded";

export interface Approval {
  id: string;
  session_id: string;
  repo: string;
  title: string;
  kind: ApprovalKind;
  status: ApprovalStatus;
  payload: JsonObject;
  resolution: JsonObject | null;
  created_at: string;
  resolved_at: string | null;
}

export interface WorktreeConfig {
  // Null follows the agent default ("New chats work in"); true or false overrides it.
  default: boolean | null;
  link: string[];
  setup: string[];
  setup_timeout_seconds: number;
  // This project's own choices (B141); null follows the worktree settings. The folder
  // holds this project's worktrees directly.
  folder: string | null;
  branch_prefix: string | null;
  clean_merged: boolean | null;
  submodules: boolean | null;
}

export interface SelectedPlace {
  branch: string;
  // Set when a worktree was selected; a selected worktree that changes branch is followed.
  worktree_path: string | null;
}

export interface RepoConfig {
  name: string;
  path: string;
  // False for a plain folder outside git (D041): its chats work in place, nothing to review.
  git: boolean;
  // Null for a plain folder.
  default_branch: string | null;
  // The branch checked out in the folder when the repo was read; null when HEAD is
  // detached, the branch has no commits yet, or the folder is not git (B55).
  current_branch: string | null;
  // Where new chats of the project start (B131); never where an open chat works.
  selected_place: SelectedPlace | null;
  // The name of a selected place that went: shown once, then cleared with an empty selection.
  selected_place_gone: string | null;
  // The only address Nest pushes origin to (D050); null when none is recorded.
  remote_url: string | null;
  // A pixie sprite as the project's icon; null shows its initials (B36).
  icon: Mascot | null;
  // Null is the default colour.
  icon_color: string | null;
  worktree: WorktreeConfig;
  // GitHub events that start a chat in the project (B148); missing on older daemons.
  triggers?: ChatTrigger[];
}

export interface DiffLine {
  kind: "context" | "add" | "delete";
  text: string;
  old_line: number | null;
  new_line: number | null;
}

export interface Hunk {
  old_start: number;
  old_lines: number;
  new_start: number;
  new_lines: number;
  header: string;
  lines: DiffLine[];
}

/**
 * Who else edited a file (B177.3): another open chat, the user (seen while no chat worked
 * there) or someone Nest cannot place (B177.3.1).
 */
export interface SharedFilePeer {
  kind: "chat" | "you" | "unknown";
  session_id: string | null;
  title: string;
}

/** Shared-file state on an in-place review file (B177.3). */
export interface SharedFileInfo {
  others: SharedFilePeer[];
  taken_by: string | null;
  taken_by_title: string | null;
  held_back: boolean;
  content_oid: string;
}

export interface FileDiff {
  path: string;
  old_path: string | null;
  status: "added" | "modified" | "deleted" | "renamed";
  additions: number;
  deletions: number;
  binary: boolean;
  truncated: boolean;
  // A nested git repository inside the work: shown, but never committed (approval is refused).
  nested_repository: boolean;
  hunks: Hunk[];
  // Present when another in-place chat or the user also edited this file before commit (B177.3).
  shared?: SharedFileInfo | null;
}

/** Body of `POST /api/sessions/{id}/shared-files` (B177.3). */
export interface ClaimSharedFileBody {
  path: string;
  owner_session_id: string | null;
  expected_oid?: string | null;
}

export interface DiffStats {
  files: number;
  additions: number;
  deletions: number;
}

// The commit and branch a publish would use. The commit is null when HEAD is detached or
// unborn (no commits yet); the branch is null only when HEAD is detached.
export interface ReviewHead {
  commit: string | null;
  branch: string | null;
}

export interface SessionDiff {
  base: string | null;
  head: ReviewHead;
  files: FileDiff[];
  stats: DiffStats;
  // A hash of everything shown; approving sends it back as `expected_fingerprint`.
  fingerprint: string;
}

export interface TokenTotals {
  input_tokens: number;
  output_tokens: number;
  cache_creation_input_tokens: number;
  cache_read_input_tokens: number;
  total: number;
}

// A calendar period of counted usage, by the Mac's local calendar; weeks start on Monday.
export type PeriodUnit = "day" | "week" | "month" | "year";

export interface UsageBar {
  // The bar's local start with its UTC offset: an hour, a day or a month.
  start: string;
  tokens: number;
  sessions: number;
  // Each model's part, in the order of the period's engines and their models; a local
  // model's engine is "local". Older daemons send none.
  parts?: UsagePart[];
}

/** One model's part of a bar (B177.8.9). */
export interface UsagePart {
  provider: string;
  // Null for tokens from before Nest kept the model.
  model: string | null;
  tokens: number;
}

export interface ProjectUsage {
  name: string;
  tokens: number;
  // Every pixie chat counted as one "Pixies" entry.
  pixies: boolean;
  // Its tokens by engine, in the order of the period's engines. Older daemons send none.
  engines?: EngineShare[];
}

export interface EngineShare {
  provider: string;
  tokens: number;
}

/** One pixie's own chats; the deleted ones are one entry without an id. */
export interface PixieUsage {
  id: string | null;
  name: string;
  tokens: number;
}

export interface UsagePeriod {
  unit: PeriodUnit;
  start: string;
  end: string;
  // The period holds today.
  current: boolean;
  sessions: number;
  // Everything: the chats and their subagents.
  tokens: TokenTotals;
  // The subagents' part of `tokens`.
  subagents: TokenTotals;
  // The user's own chats, without their subagents and without pixies' chats. Older daemons
  // send none.
  chats?: number;
  bars: UsageBar[];
  projects: ProjectUsage[];
  // The Mac's own usage checks, not counted in `tokens`.
  probes: { count: number; tokens: number };
  // By engine, Claude first, then by name; none without tokens (B91). Older daemons send none.
  engines?: EngineUsage[];
  // By pixie, most tokens first; together they are the "Pixies" project. Older daemons
  // send none.
  pixies?: PixieUsage[];
  // By engine and account, local models left out. Older daemons send none.
  accounts?: AccountUsage[];
}

/** One account's part of a period's tokens (B177.8.9). */
export interface AccountUsage {
  provider: string;
  // Null for an engine's tokens whose account is not known.
  id: string | null;
  tokens: number;
}

/** One engine's part of a period's tokens (B91); "local" for every local model. */
export interface EngineUsage {
  provider: string;
  tokens: number;
  sessions: number;
  // Most tokens first, those of an unknown model last. Older daemons send none.
  models?: ModelUsage[];
}

/** One model's part of an engine's tokens (B177.8.9). */
export interface ModelUsage {
  // Both null for tokens from before Nest kept the model.
  model: string | null;
  label: string | null;
  tokens: number;
}

export interface LimitWindow {
  // A fraction: 0.3 is 30%.
  utilization: number;
  resets_at: string | null;
  updated_at: string;
}

export interface UsageLimits {
  five_hour: LimitWindow | null;
  seven_day: LimitWindow | null;
}

/** One of another engine's windows, by its length (B91: Codex). */
export interface EngineLimitWindow extends LimitWindow {
  // Null when the engine left the length out.
  minutes: number | null;
  // What clients call it: "5 hour", "Weekly", "30 day", or "Usage" without a length.
  label: string;
}

/** Another engine's windows, whichever its plan has, shortest first (B91). */
export interface EngineLimits {
  windows: EngineLimitWindow[];
}

export interface Connector {
  name: string;
  display_name: string;
  group: "claude.ai" | "plugin" | "local";
  status: string;
  error: string | null;
  manage_hint: "claude.ai" | "claude_code";
  source: string;
  last_seen_at: string;
}

export interface Device {
  id: string;
  name: string;
  is_local: boolean;
  created_at: string;
  last_seen_at: string | null;
  revoked_at: string | null;
}

/** A device in `GET /api/devices`, which marks the device asking (B81). */
export interface ListedDevice extends Device {
  this_device: boolean;
}

export interface RedeemResponse {
  device: Device;
  token: string;
}

export interface Attachment {
  id: string;
  filename: string;
  media_type: string;
  size: number;
  created_at: string;
}

export interface NestEvent {
  // Null for ephemeral events (text deltas), which are never stored or replayed.
  id: number | null;
  type: string;
  ts: string;
  session_id: string | null;
  payload: JsonObject;
}

export interface CreateSessionBody {
  repo: string;
  // May be "" with `issue`: the issue is then the first message (B101).
  prompt: string;
  // The number of an open GitHub issue of the repo that the chat starts from (B101).
  issue?: number;
  // The engine (B91); left out, the agent defaults' engine.
  provider?: string;
  model?: string;
  effort?: Effort;
  permission_mode?: PermissionMode;
  attachment_ids?: string[];
  mode?: SessionMode;
  // Worktree chats only (B55): the local branch to start from, and the new branch's name.
  base?: string;
  branch?: string;
  // An existing linked worktree to work in, or an existing branch to work on itself (B96).
  worktree_path?: string;
  on_branch?: string;
  // Starts the chat on Autopilot, in a worktree unless `mode` says otherwise (B120).
  autopilot?: SetAutopilot;
  // In the engine's sandbox; left out, as the agent defaults say (B177.2).
  sandbox?: boolean;
}

/** A git project's branch map (B96): each branch under the branch it comes from. */
export interface BranchMap {
  default_branch: string | null;
  // Null when the project folder is on a detached HEAD or a branch with no commits.
  current_branch: string | null;
  // The project folder is on a detached HEAD, as git says.
  detached: boolean;
  // Depth first from the top row, which has no parent.
  branches: BranchMapBranch[];
  // Branches only a remote has: origin's first, then the other remotes' by name.
  remote_branches: RemoteBranch[];
}

export interface RemoteBranch {
  remote: string;
  name: string;
}

export interface BranchMapBranch {
  name: string;
  // Null for the top row only.
  parent: string | null;
  worktree: { path: string; owner: "nest" | "claude" | "other" } | null;
  // The branch the project folder is on.
  here: boolean;
  // Commits on its remote the last fetch saw and this branch does not have.
  behind: number;
  // Set only on a top row that exists on this remote alone.
  remote: string | null;
}

// Empty clears it.
export type SelectPlaceBody =
  { branch: string } | { worktree_path: string } | Record<string, never>;

export interface RemotesRefresh {
  // `error` is null for a remote that fetched.
  remotes: { name: string; error: string | null }[];
}

export interface UpdateSessionBody {
  model?: string;
  // Applies when the agent next opens: from the next message of an idle chat.
  effort?: Effort;
  compact_at?: CompactAtChoice;
  // Applies when the agent next opens, as the effort does (B177.2).
  sandbox?: boolean;
  permission_mode?: PermissionMode;
  title?: string;
  pinned?: boolean;
  archived?: boolean;
}

export interface ResolveBody {
  // Merge approvals only: put the card away without merging.
  dismiss?: boolean;
  behavior?: "allow" | "deny";
  always?: boolean;
  answers?: Record<string, string | string[]>;
  // Plans only; a note to Claude goes with "keep_planning".
  decision?: "approve" | "keep_planning";
  message?: string | null;
  // Plans only, with "approve": the permission mode Claude continues in.
  mode?: PlanMode;
}

export interface ApproveBody {
  commit_message: string;
  files?: string[];
  open_pr?: boolean;
  // False commits without pushing, as for in-place chats (B56); the daemon pushes by default.
  push?: boolean;
  // With open_pr: the pull request's title and description; the daemon has defaults.
  pr_title?: string;
  pr_body?: string;
  // The HEAD the user reviewed; the daemon refuses with `head_changed` if it moved.
  expected_head?: string;
  // The reviewed diff's fingerprint; the daemon refuses with `review_changed` if it differs.
  expected_fingerprint: string;
  // The push address the user confirmed after a `remote_not_confirmed` or `remote_changed`.
  confirm_remote_url?: string;
}

/** What a rewind restores (B59): the files, the conversation, or both. */
export type Restore = "code" | "conversation" | "both";

/** A file whose rewind would undo someone else's later edit (B177.3). */
export interface SharedRewindFile {
  path: string;
  others: SharedFilePeer[];
}

/** What rewinding to before a message would do (`GET .../rewind?message=&restore=`). */
export interface RewindPreview {
  can_rewind: boolean;
  // The paths, or only how many (the SDK reports paths; a count is accepted too).
  files_changed: string[] | number;
  insertions: number;
  deletions: number;
  // Why it cannot be done, when it cannot.
  error: string | null;
  // Files where restoring would undo someone else's later edit (B177.3).
  shared_files?: SharedRewindFile[];
}

/** What a rewind did; `text` and `attachments` are the rewound message, for the composer. */
export interface RewindReply extends RewindPreview {
  restore: Restore;
  text: string | null;
  attachments: QueuedAttachment[];
}

/** A `!` command run in the chat's folder (B59); `context` goes before the next message. */
export interface ShellResult {
  command: string;
  // Null when it timed out.
  exit_code: number | null;
  output: string;
  truncated: boolean;
  timed_out: boolean;
  context: string;
}

/** A dev server's state (B108): `exited` ended on its own, with its exit code. */
export type RunState = "stopped" | "starting" | "running" | "exited";

/**
 * The repo's run command in a chat's folder (B108). Chats that share a folder share its
 * run and its port block; events name the folder.
 */
export interface RunStatus {
  // The repo has a run command and the chat a folder; else `command` is null.
  available: boolean;
  command: string | null;
  folder: string | null;
  // The folder's ports; null when none could be given.
  block: { start: number; end: number } | null;
  state: RunState;
  // Listening ports, ascending; may include ports outside the block.
  listening: number[];
  exit_code: number | null;
  started_at: string | null;
}

/** The run's latest output, raw, ANSI escapes included. */
export interface RunOutput {
  folder: string;
  text: string;
}

export type RunVerb = "start" | "stop" | "restart";

/** Where a `#` memory goes (B59): the project's CLAUDE.md, or the user's. */
export type MemoryScope = "project" | "user";

export interface MemoryReply {
  // The file written.
  path: string;
  // `pixie`: the pixie's own memory, in a pixie's chat whatever was asked (B112).
  scope: MemoryScope | "pixie";
  line: string;
}

/** A chat forked from a message (B59), with that message for its composer. */
export interface ForkReply {
  session: Session;
  text: string;
  attachments: QueuedAttachment[];
}

/** Project settings to change (`PATCH /api/repos/{name}`); only the keys sent change. */
export interface RepoPatch {
  default?: boolean | null;
  link?: string[];
  setup?: string[];
  icon?: Mascot | null;
  icon_color?: string | null;
  // Git repositories only (D104): an existing local branch, and the push address.
  default_branch?: string;
  remote_url?: string | null;
  setup_timeout_seconds?: number;
  // Null goes back to the worktree settings.
  folder?: string | null;
  branch_prefix?: string | null;
  clean_merged?: boolean | null;
  submodules?: boolean | null;
}

export type NotifyKind =
  | "needs_approval"
  | "question"
  | "review_ready"
  | "failed"
  | "finished"
  | "ci_failed"
  | "ready_to_merge"
  | "stuck"
  | "pixie_report"
  | "pixie_waiting"
  | "usage_limit";

export type SearchHitKind =
  "title" | "user" | "assistant" | "tool" | "tool_result" | "claude_chat" | "codex_chat";

/** A chat title or message matching a search (D035). */
export interface SearchHit {
  // A Nest session, or an outside chat's id for kind "claude_chat" or "codex_chat".
  session_id: string;
  repo: string;
  title: string;
  // The event to scroll to; null for title matches.
  event_id: number | null;
  ts: string;
  kind: SearchHitKind;
  // Matched words are wrapped in [[ and ]].
  snippet: string;
}

export interface SearchResults {
  // Best match first.
  hits: SearchHit[];
  // True while the Mac still indexes older history.
  indexing: boolean;
}

export interface MergeBody {
  method?: MergeMethod;
  delete_branch?: boolean;
}

/** A merge the user clicked: only at `head`, the commit its card showed. */
export interface MergeCallBody extends MergeBody {
  head?: string;
}

export interface AutoMergeBody extends MergeBody {
  enabled: boolean;
}

export interface QuietHours {
  // "HH:MM" in the Mac's local time.
  start: string;
  end: string;
}

/** The [notifications] section of the daemon's settings.toml; PUT sends it back whole. */
export interface NotificationSettings {
  kinds: Record<NotifyKind, boolean>;
  // The least severe pixie report pushed to the phone, for every pixie (B85).
  pixie_report_level: ReportSeverity;
  quiet_hours: QuietHours | null;
  ntfy: {
    enabled: boolean;
    server: string;
    topic: string | null;
    click_base_url: string | null;
  };
  vapid_subject: string;
}

/** What PushSubscription.toJSON() gives. */
export interface PushSubscriptionBody {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export interface PushReport {
  sent: number;
  failed: number;
  removed: number;
}

/** A model Claude Code offers, in its own order (`GET /api/models`). */
export interface ModelOption {
  // What a chat's `model` is set to: "default", "opus", "claude-opus-4-8"...
  value: string;
  display_name: string;
  description: string;
  // Empty when the model takes no thinking level (Haiku).
  effort_levels: string[];
  supports_effort: boolean;
  // Whether the model takes the "auto" permission mode.
  supports_auto_mode: boolean;
  // The model id the engine resolves `value` to, such as "claude-sonnet-5-5".
  resolved_model?: string | null;
  // The thinking level Claude Code's own settings give it, when they set one.
  claude_code_effort: string | null;
  // Runs on the user's own server, though its engine lists it with its hosted models.
  local?: boolean;
}

export interface ModelList {
  // Real models only: the engine's "default" entry is never offered (B94).
  models: ModelOption[];
  // Null while the Mac has only Claude Code's aliases to offer.
  updated_at: string | null;
  // The model the engine runs when none is named, as a value of `models`; null while the
  // engine has not said (B94). A chat without a model reads as this one.
  default_model: string | null;
}

/** A size to compact at in tokens (100k to 1M), or the engine's own (B146). */
export type CompactAtChoice = number | "auto";

/** What an engine's chats cannot do (B91); clients hide it, the daemon refuses it. */
export type ProviderFeature =
  | "rewind"
  | "fork"
  | "slash_commands"
  | "stop_task"
  | "withdraw"
  | "plan_review"
  | "questions"
  | "subagents"
  | "nest_tools"
  | "task_list"
  | "pixies"
  | "memory"
  | "pixie_skills"
  | "compact_window"
  | "review_guide"
  | "side_chat"
  | "sandbox";

/** Whether an engine can run chats on this Mac (B107); only "ready" can. */
export type EngineState = "ready" | "not_installed" | "installing" | "install_failed";

/**
 * How the user signs in to an engine (B107): in the browser (Claude, Codex), with an API
 * key kept in the Mac's Keychain, with the engine's own command in Terminal, or not at all.
 */
export type EngineSignIn = "browser" | "api_key" | "terminal";

/** An engine a new chat can run on (`GET /api/providers`, B91), the default one first. */
export interface ProviderInfo {
  // What a chat's `provider` is set to, such as "claude", "codex" or "opencode".
  name: string;
  display_name: string;
  // Null when Nest does not check (Claude) or the engine could not be asked; an engine
  // that said false is not offered for new chats.
  signed_in: boolean | null;
  // What to tell the user when `signed_in` is false.
  sign_in_hint: string | null;
  account: AccountInfo | null;
  unsupported: ProviderFeature[];
  // The project file the engine reads its instructions from, where a `#` memory goes.
  memory_file: string;
  // The installed engine's version, such as "1.19.4"; null when unknown.
  version: string | null;
  // False when Nest cannot block the engine's git commands (B107).
  git_guard: boolean;
  state: EngineState;
  // Why it is not installed, or why installing failed, in plain words.
  state_detail: string | null;
  sign_in: EngineSignIn;
  // The command the user runs on the Mac to sign in, such as "agent login", for a
  // "terminal" sign-in.
  login_command: string | null;
  // Nest can fetch it itself; false for an engine the user installs (Cursor).
  installable: boolean;
}

export interface ProviderList {
  providers: ProviderInfo[];
}

/** Who Claude Code is signed in as; every field may be unknown. */
export interface AccountInfo {
  display_name: string | null;
  email: string | null;
  plan: string | null;
  organization: string | null;
}

/**
 * What new chats use unless the composer chooses otherwise. Served concrete (B94): a null
 * model only while no engine reported its list, a null effort only for a model without
 * thinking levels. Nulls sent are what Nest picks: the first engine signed in, its default
 * model, Medium (or the closest level), Ask.
 */
export interface AgentDefaults {
  // The engine, such as "claude" or "codex"; daemons before B94 send none.
  provider?: string | null;
  model: string | null;
  effort: Effort | null;
  permission_mode: PermissionMode | null;
  mode: SessionMode;
  // Null: each engine's own (B146).
  compact_at?: number | null;
  // Which new chats run in their engine's sandbox; daemons before B177.2 send none.
  sandbox?: SandboxDefault;
  // Suggested replies in the empty message box (B179); daemons before send none.
  suggest_replies?: boolean;
}

/** Which new chats run in their engine's own sandbox (B177.2). */
export type SandboxDefault = "alone" | "every" | "off";

/** Codex's own login on the Mac (`GET /api/accounts/codex`, B94); never a token. */
export interface CodexAccount {
  // Null when Codex could not be asked; `error` then says why, in a word.
  signed_in: boolean | null;
  email: string | null;
  // Such as "ChatGPT Plus".
  plan: string | null;
  checked_at: string;
  // On an `account.codex` event: why signing in failed, else null.
  error?: string | null;
}

export type Mascot =
  | "bluebell"
  | "dragonfly"
  | "moth"
  | "firefly"
  | "rose"
  | "frost"
  | "sprig"
  | "nightshade"
  | "brook"
  | "star";
export type Autonomy = "observe" | "message" | "start" | "answer";
export type ProjectAccess = "edit" | "read" | "none";

/** Everything the user sets on a pixie (D072). */
export interface PixieSettings {
  name: string;
  mascot: Mascot;
  color: string;
  // The engine it runs on (B91): "claude" or "codex". Changing it starts the pixie's next
  // chat afresh, and its model and effort go back to that engine's defaults unless sent.
  provider: string;
  // Null: the engine's default model (on Claude, the agent defaults' model).
  model: string | null;
  effort: Effort | null;
  // Null: the engine's own (B146).
  compact_at: number | null;
  // Null: as the agent defaults say for chats working alone (B177.2).
  sandbox?: boolean | null;
  permission_mode: PermissionMode;
  autonomy: Autonomy;
  project_access: ProjectAccess;
  skills: string[];
  can_call: string[];
  hidden: boolean;
  // Chats it started that may run or wait at once (1 to 20), and start per local day (1 to 100).
  max_running: number;
  max_per_day: number;
}

export interface Pixie extends PixieSettings {
  id: string;
  slug: string;
  position: number;
  chat_session_id: string | null;
  // The team it belongs to, if any; one team per pixie (B40).
  team_id: string | null;
  // Its reports of severity "action" not read yet (B42).
  unread_action_reports: number;
  created_at: string;
  updated_at: string;
}

export type CallState = "running" | "done" | "failed" | "interrupted";

/** A call to a pixie in a chat (B46): its Agent call, or a SendMessage that continued it. */
export interface CallEntry {
  id: string;
  pixie_id: string;
  tool_use_id: string;
  agent_id: string | null;
  state: CallState;
  // It continued an earlier call's agent with its context.
  continued: boolean;
  started_at: string;
  finished_at: string | null;
}

export interface TeamMember {
  pixie_id: string;
  leader: boolean;
  // Its latest call's state with the team; null when it was not called yet.
  state: CallState | null;
}

/**
 * A solo pixie or a team a chat called and did not send away (B46), in the order first
 * called; `state` is its latest call's, and its calls are newest first.
 */
export interface GroupEntry {
  kind: "pixie" | "team";
  pixie_id: string | null;
  team_id: string | null;
  state: CallState;
  members: TeamMember[];
  calls: CallEntry[];
}

/** A subagent's own message, as stored in its chat. */
export interface AgentMessage {
  event_id: number;
  ts: string;
  blocks: JsonValue[];
}

/** A call with what it was asked, the agent's own messages and its report (B46). */
export interface CallWork extends CallEntry {
  prompt: string | null;
  messages: AgentMessage[];
  report: string | null;
}

/** A subagent's transcript so far, by its Agent call (B46). */
export interface AgentWork {
  tool_use_id: string;
  prompt: string | null;
  messages: AgentMessage[];
  report: string | null;
}

export type SendAwayBody = { pixie_id: string } | { team_id: string };

/** A team of pixies, called with `@handle`. Its members are the pixies naming it. */
export interface PixieTeam {
  id: string;
  name: string;
  // Shares the slug rules and namespace with pixie slugs.
  handle: string;
  // Always a member while the team has any; null when it has none.
  leader_id: string | null;
  position: number;
  created_at: string;
  updated_at: string;
}

export interface CreateTeamBody {
  name: string;
  handle?: string;
}

// `leader_id` must name a member (409 `leader_not_member` otherwise).
export interface UpdateTeamBody {
  name?: string;
  handle?: string;
  leader_id?: string;
}

export type CreatePixieBody = Partial<PixieSettings> & {
  name: string;
  slug?: string;
  soul?: string;
};
// Fields left out are unchanged; `team_id: null` leaves its team.
export type UpdatePixieBody = Partial<Omit<PixieSettings, "compact_at" | "sandbox">> & {
  compact_at?: CompactAtChoice;
  // "default" follows the agent defaults again (B177.2).
  sandbox?: boolean | "default";
  slug?: string;
  team_id?: string | null;
};

/** A pixie the apps add in one click (B171), as docs/recommended-pixies.md has it. */
export interface RecommendedPixie {
  name: string;
  slug: string;
  mascot: Mascot;
  color: string;
  // Its one job, in a line.
  job: string;
  project_access: ProjectAccess;
  effort: Effort;
  soul: string;
}

/** A pixie written from the user's description, to change before creating it (B171). */
export interface PixieDraft {
  name: string;
  slug: string;
  mascot: Mascot;
  soul: string;
  project_access: ProjectAccess;
  effort: Effort;
}

/** A pixie file's text and the hash a later write must name. */
export interface PixieFile {
  text: string;
  hash: string;
}

/** A line of a pixie's memory that matched a search. */
export interface PixieSearchHit {
  file: string;
  line: string;
}

/** A changing call a pixie made in a chat (B41). */
export interface PixieActivity {
  id: number;
  ts: string;
  // The Nest tool, such as "send_message" or "start_session".
  tool: string;
  session_id: string | null;
  summary: string;
}

export type ReportSeverity = "info" | "warn" | "action";

/** What a pixie reported, from its chat or a habit run (B42). */
export interface PixieReport {
  id: string;
  pixie_id: string;
  severity: ReportSeverity;
  title: string;
  body: string;
  link: string | null;
  habit_id: string | null;
  run_id: string | null;
  created_at: string;
  read_at: string | null;
}

/** When a habit runs, in the Mac's local time; weekday 0 is Monday. */
export type HabitSchedule =
  | { kind: "hourly"; minute: number }
  | { kind: "daily"; time: string }
  | { kind: "weekdays"; time: string }
  | { kind: "weekly"; weekday: number; time: string };

export type HabitTrigger = "stuck" | "failed" | "review_ready" | "ci_failed";

// Events on GitHub that start habits and chats (B148).
export type GitHubEventKind =
  "issue_opened" | "pr_opened" | "comment" | "review" | "ci_failed" | "ci_passed";
// Whose events count: people with write access to the repository (the default), anyone
// but bots, or every one.
export type TriggerAuthors = "members" | "humans" | "everyone";

/** Labels apply to issues and pull requests, branches to CI runs and pull requests. */
// A type, not an interface, so a project with its triggers stays a JSON value in events.
// eslint-disable-next-line @typescript-eslint/consistent-type-definitions
export type EventFilter = {
  events: GitHubEventKind[];
  labels: string[];
  branches: string[];
  authors: TriggerAuthors;
};

/** A habit's GitHub trigger; no projects is every project on GitHub. */
export type GitHubWatch = EventFilter & {
  projects: string[];
};

// The modes a trigger's chats may start in; Auto is left out, as only some models take it.
export type TriggerMode = "default" | "acceptEdits" | "plan" | "bypassPermissions";

/** A project's trigger: each matching event starts a chat in its own worktree. */
export type ChatTrigger = EventFilter & {
  id: string;
  name: string;
  prompt: string;
  enabled: boolean;
  // Ask until the user picks another; missing on daemons before it.
  permission_mode?: TriggerMode;
};

export type ChatTriggerBody = Omit<ChatTrigger, "id">;

/** What a project's trigger did last. */
export interface TriggerActivity {
  trigger_id: string;
  outcome: "started" | "queued" | "skipped" | "failed";
  reason: string | null;
  at: string;
  title: string;
  url: string;
  session_id: string | null;
}

export interface TriggerRef {
  id: string;
  name: string;
  event_title: string;
  event_url: string;
}

export type HabitOutcome =
  "queued" | "running" | "reported" | "quiet" | "failed" | "stalled" | "timed_out" | "skipped";

export interface HabitRun {
  id: string;
  habit_id: string;
  pixie_id: string;
  // The run's own chat, read only.
  session_id: string | null;
  due_at: string | null;
  started_at: string | null;
  ended_at: string | null;
  outcome: HabitOutcome;
  // Such as "usage" or "late" for a skipped run.
  reason: string | null;
  report_title: string | null;
}

/** A recurring or triggered task a pixie runs in a fresh background chat (B42). */
export interface Habit {
  id: string;
  pixie_id: string;
  name: string;
  prompt: string;
  schedule: HabitSchedule | null;
  triggers: HabitTrigger[];
  // Missing on daemons before B148.
  github?: GitHubWatch[];
  max_minutes: number;
  enabled: boolean;
  // Its runs go on Autopilot (B120).
  autopilot: boolean;
  created_at: string;
  updated_at: string;
  next_due_at: string | null;
  last_run: HabitRun | null;
}

// A habit needs a schedule or at least one trigger (422 otherwise).
export interface HabitBody {
  name: string;
  prompt: string;
  schedule?: HabitSchedule | null;
  triggers?: HabitTrigger[];
  github?: GitHubWatch[];
  max_minutes?: number;
  enabled?: boolean;
  autopilot?: boolean;
}

export type UpdateHabitBody = Partial<HabitBody>;

/** The daemon's answer to /api/health. */
export interface Health {
  status: "ok";
  version: string;
  // The daemon machine's name for people (B105); absent from older daemons.
  machine?: string;
}

/** What the Mac's data folder holds (`GET /api/storage`, D104). */
export interface StorageUsage {
  total_bytes: number;
  chats_bytes: number;
  attachments_bytes: number;
  artifacts_bytes: number;
  engines_bytes: number;
  backups_bytes: number;
  logs_bytes: number;
  // A released install's own daemon, its Python and its service launcher (B173).
  app_bytes: number;
  other_bytes: number;
}

/** The [storage] section; null never archives (D104). */
export interface StorageSettings {
  archive_after_days: number | null;
}

// The code editors a project opens in (daemon/src/nestd/local_apps/editors.py), B152.
export type EditorId =
  | "vscode"
  | "cursor"
  | "zed"
  | "xcode"
  | "idea"
  | "pycharm"
  | "webstorm"
  | "goland"
  | "rustrover"
  | "clion"
  | "phpstorm"
  | "rubymine"
  | "rider"
  | "android-studio";

/** The editors installed on the daemon's computer, in Open in's order (`GET /api/editors`). */
export interface Editors {
  installed: { id: EditorId; name: string }[];
  // What Open in's shortcut opens: the one chosen in Settings while installed, else the first.
  default: EditorId | null;
}

/** A stored attachment, largest first (`GET /api/storage/attachments`). */
export interface StoredAttachment {
  id: string;
  name: string;
  bytes: number;
  media_type: string;
  session_id: string | null;
  session_title: string | null;
  created_at: string;
}

/** How a metric is measured (B115); the daemon formats every value as text too. */
export type PerfUnit = "tokens" | "ms" | "bytes" | "percent" | "count";

/** Whether a change is good news: better, worse, or neither. */
export type PerfTone = "better" | "worse" | "same";

/** A metric's change against the previous run, as the daemon writes it ("▼ 25%"). */
export interface PerfChange {
  text: string;
  direction: string;
  tone: PerfTone;
}

export interface PerfPart {
  label: string;
  value: number;
  text: string;
}

/** One measured number of a Performance section, with the previous run's beside it. */
export interface PerfMetric {
  id: string;
  label: string;
  sub: string | null;
  value: number | null;
  unit: PerfUnit;
  text: string;
  previous: number | null;
  previous_text: string | null;
  change: PerfChange | null;
  parts: PerfPart[] | null;
}

export interface PerfSeries {
  label: string;
  points: { day: string; value: number }[];
}

/** A section of Settings > Performance; `runner` "mac" is measured by the Mac app only. */
export interface PerfSection {
  id: string;
  title: string;
  advanced: boolean;
  runner: "daemon" | "mac";
  // A run spends usage.
  live: boolean;
  ran_at: string | null;
  error: string | null;
  note: string | null;
  metrics: PerfMetric[];
  series: PerfSeries | null;
}

/** Settings > Performance (`GET /api/perf`, B115). */
export interface PerfView {
  running: { id: string; sections: string[]; started_at: string } | null;
  last_run: { finished_at: string; duration_ms: number } | null;
  cards: PerfMetric[];
  sections: PerfSection[];
  changes: { text: string; tone: PerfTone }[];
  runs: number;
}

/** The [usage] section; PUT sends it back whole. */
export interface UsageSettings {
  // 0 turns the refresh off.
  refresh_minutes: number;
  // 50 to 99; null turns the warning off (D104).
  warn_percent: number | null;
  warn_notify: boolean;
}

/** The [stuck] thresholds (D036); 0 turns a check off. */
export interface StuckSettings {
  waiting_minutes: number;
  silent_minutes: number;
  repeated_calls: number;
}

/** What Nest lets agents do on their own (`/api/limits/settings`, D160). */
export interface LimitSettings {
  can_push: boolean;
  // How many chats one chat may have working at once; 0: chats cannot start chats.
  max_spawned_chats: number;
  // Whether the computer stays awake while any chat works; a closed laptop still sleeps.
  keep_awake: boolean;
}

/** Whether chats may see and use apps (`/api/computer/settings`, B150). */
export interface ComputerUseSettings {
  enabled: boolean;
  // Whether pixie chats, habit runs and chats pixies start may use it.
  pixies: boolean;
}

/** The Whisper models voice input offers (B154), English only. */
export type VoiceModelId = "tiny.en" | "base.en" | "small.en" | "medium.en";

/** `GET /api/voice` (B154): speech to text on the daemon's computer. */
export interface VoiceStatus {
  state: "not_installed" | "installing" | "ready" | "install_failed";
  // The settings' choice, or the computer's default.
  model: VoiceModelId;
  default_model: VoiceModelId;
  models: { id: VoiceModelId; label: string; size_mb: number }[];
  // What installing would fetch now, about, in MB.
  download_mb: number;
  step: "packages" | "model" | null;
  // Why the last install failed.
  detail: string | null;
}

/** What artifact pages may ask Claude (B88): whether, on which model, and how much. */
export interface ArtifactSettings {
  ask: boolean;
  ask_model: string;
  ask_daily_limit: number;
  ask_max_output_tokens: number;
}

export type ComputerKind = "mac" | "ios" | "android" | "browser";

/** Whether a kind of target can be used on this computer, and if not, how to get it. */
export interface ComputerAvailability {
  kind: ComputerKind;
  ready: boolean;
  reason: string | null;
  link: string | null;
}

/** `GET /api/computer/status` (B150); the permissions are null off a Mac or when unknown. */
export interface ComputerStatus {
  enabled: boolean;
  kinds: ComputerAvailability[];
  accessibility: boolean | null;
  screen_recording: boolean | null;
}

export type ComputerPermission = "accessibility" | "screen_recording";

/** An app or command outside Nest that may work with its chats (B151). */
export type OutsideClientKind = "claude_code" | "codex" | "other" | "shell";

/** Each level includes the ones before it. */
export type OutsideAccess = "read" | "message" | "full";

/** `GET /api/outside-clients` (B151): one client as Settings > Terminal agents shows it. */
export interface OutsideClient {
  kind: OutsideClientKind;
  label: string;
  on: boolean;
  access: OutsideAccess | null;
  turned_on_at: string | null;
  last_seen_at: string | null;
  // What an app runs to reach Nest, or the `nest` command itself; null when not installed.
  command: string[] | null;
}

/** How Nest makes and tidies worktrees, for every project (`/api/worktrees/settings`, B141). */
export interface WorktreeSettings {
  // Null keeps them inside each project, at .claude/worktrees; else <folder>/<project>/.
  folder: string | null;
  branch_prefix: string;
  clean_merged: boolean;
  submodules: boolean;
}

/** What new pixies start with, and the habit switches (`/api/pixie-settings`, D104). */
export interface PixieDefaults {
  model: string | null;
  autonomy: Autonomy;
  project_access: ProjectAccess;
  max_running: number;
  max_per_day: number;
  habits_paused: boolean;
  // Habit runs are skipped above this share of the 5 hour limit (50 to 100).
  habit_usage_percent: number;
}

export type GithubState = "signed_in" | "signed_out" | "unavailable";

/** The user's `gh` login as the Mac sees it; never a token. */
export interface GithubAccount {
  state: GithubState;
  login: string | null;
  checked_at: string;
}

/** Claude Code's own login on the Mac (`claude auth status`); never a token. */
export interface ClaudeAccount {
  signed_in: boolean;
  email: string | null;
  organization: string | null;
  plan: string | null;
  method: string | null;
  checked_at: string;
  // On an `account.claude` event: why the sign-in failed, else null.
  error?: string | null;
}

export interface PairingCode {
  code: string;
  expires_at: string;
}

/** A usage window that reached the warning level (`usage.warning`, D104). */
export interface UsageWarning {
  window: "five_hour" | "seven_day";
  utilization: number;
  resets_at: string | null;
}

export type ArtifactKind = "markdown" | "html" | "slides" | "document" | "design" | "design_system";

// Who saved a version: the agent, or the user editing a document in place (B88).
export type ArtifactAuthor = "agent" | "user";

/** A document a chat's agent saved (B79); every update adds a version. */
export interface Artifact {
  id: string;
  title: string;
  kind: ArtifactKind;
  // The saving chat's project, or "pixie:<id>" for a pixie's chat or habit run.
  repo: string;
  session_id: string | null;
  // The chat's current title, or its last one once deleted.
  chat_title: string | null;
  chat_deleted: boolean;
  pixie_id: string | null;
  pixie_name: string | null;
  created_at: string;
  // When the latest version was saved; lists are newest first by it.
  updated_at: string;
  latest_version: number;
  version_count: number;
  // The user opened the latest version.
  seen: boolean;
}

/** An installed Claude Code plugin (`GET /api/extensions/plugins`, D104). */
export interface InstalledPlugin {
  // "name@marketplace".
  id: string;
  name: string;
  marketplace: string;
  version: string | null;
  enabled: boolean;
  scope: "user" | "project" | "local";
  description: string | null;
}

/**
 * A skill a pixie may be given (B85): standalone and plugin skills, sorted by name. `name`
 * is what goes into the pixie's `skills`; a plugin's skill is "plugin:skill".
 */
export interface PixieSkill {
  name: string;
  description: string | null;
  plugin: string | null;
}

export interface Marketplace {
  name: string;
  // The CLI's source kind: "github", "git", "url", "directory"...
  kind: string;
  source: string | null;
}

/** A plugin a configured marketplace offers. */
export interface AvailablePlugin {
  id: string;
  name: string;
  marketplace: string;
  description: string | null;
  version: string | null;
  source: string;
  install_count: number | null;
  installed: boolean;
}

export interface PluginComponent {
  count: number;
  names: string[];
}

/** What a plugin brings; `components` is null when its files are not on the Mac yet. */
export interface PluginDetails {
  id: string;
  name: string;
  marketplace: string;
  description: string | null;
  source: string;
  installed: boolean;
  components: {
    skills: PluginComponent;
    agents: PluginComponent;
    hooks: PluginComponent;
    mcp_servers: PluginComponent;
    lsp_servers: PluginComponent;
  } | null;
}

export interface ArtifactVersion {
  version: number;
  title: string;
  size: number;
  created_at: string;
  author: ArtifactAuthor;
}

export interface ArtifactDetail extends Artifact {
  // Oldest first.
  versions: ArtifactVersion[];
}

export interface ArtifactContent {
  artifact_id: string;
  version: number;
  kind: ArtifactKind;
  title: string;
  content: string;
  // The whole document the sandboxed frame shows: the page itself for HTML, and for the
  // other kinds a page that renders the content.
  page: string;
  size: number;
  created_at: string;
  author: ArtifactAuthor;
  // An html page's other files (B88), built into `page`; none for the other kinds.
  files: ArtifactFile[];
}

export interface ArtifactFile {
  path: string;
  size: number;
  mime: string;
}

/** What an artifact's pages stored (B88), shared by all its versions. */
export interface ArtifactStorage {
  items: Record<string, string>;
  size: number;
}

/** Keys to set and to remove, applied together. */
export interface ArtifactStorageWrite {
  set: Record<string, string>;
  remove: string[];
}

/** A change to an artifact's stored data (`artifact.storage`); a clear comes first. */
export interface ArtifactStorageChange extends ArtifactStorageWrite {
  artifact_id: string;
  clear: boolean;
}

/** Claude's answer to a page's question (B88), and the asks left today. */
export interface ArtifactAnswer {
  text: string;
  remaining: number;
  // The daily limit, when the Mac says it.
  limit?: number;
}

/** Today's asks of an artifact's pages (B88), by the Mac's local day. */
export interface AskStatus {
  used: number;
  limit: number;
  remaining: number;
  resets_at: string | null;
  // Asking is on in the Mac's settings.
  enabled: boolean;
}

/** Usage as a page reads it (B88): the Usage page's numbers, nothing else. */
export interface PageUsage {
  limits: {
    five_hour: { utilization: number; resets_at: string | null } | null;
    seven_day: { utilization: number; resets_at: string | null } | null;
  };
  today: { tokens: number; sessions: number };
  week: { tokens: number; sessions: number };
}

/** Artifacts whose latest version is not opened yet, in all and by project (B160). */
export interface UnseenArtifacts {
  unseen: number;
  unseen_by_repo: Record<string, number>;
}

/** Which artifacts a list shows; the filters combine, none means every project. */
export interface ArtifactFilter {
  repo?: string;
  session_id?: string;
  pixie_id?: string;
}

// Settings > Configuration (B97): what the engines share and each engine's own setup.

export type EngineId = "claude" | "codex";
export type SharedItem = "instructions" | "skills" | "mcp_servers";
export type SkillSource = "yours" | "synced" | "plugin" | "engine_only" | "project";
export type ConfigItemKind =
  | "plugins"
  | "connectors"
  | "hooks"
  | "subagents"
  | "commands"
  | "permissions"
  | "settings"
  | "rules";
export type McpTransport = "stdio" | "http" | "sse";

export interface InstructionsFile {
  path: string;
  exists: boolean;
  version: string | null;
  // Older daemons send neither.
  lines?: number;
  characters?: number;
}

export interface SkillItem {
  name: string;
  description: string | null;
  // Its SKILL.md.
  path: string;
  source: SkillSource;
  plugin: string | null;
  // The engine an `engine_only` skill is in.
  engine: EngineId | null;
  read_only: boolean;
  // Whether Codex loads it; null when Codex is not shown or cannot see it at all.
  codex_enabled: boolean | null;
  // Why Codex cannot load it.
  codex_error: string | null;
}

export interface SharedServer {
  name: string;
  summary: string;
  transport: McpTransport;
  engines: EngineId[];
  convertible: boolean;
  reason: string | null;
}

export interface ConfigSwitch {
  on: boolean;
  fixed: boolean;
}

export interface EngineItem {
  kind: ConfigItemKind;
  count: number | null;
  detail: string | null;
  path: string | null;
  folder: boolean;
}

export interface EngineSection {
  id: EngineId;
  name: string;
  // Such as "me@example.com · Claude Max"; null when unknown.
  account: string | null;
  bundled_version: string | null;
  standalone: { path: string; version: string | null } | null;
  config_folder: string;
  uses_shared: Record<SharedItem, ConfigSwitch>;
  missing_from_shared: { instructions: boolean; skills: string[]; mcp_servers: string[] };
  items: EngineItem[];
}

/** `GET /api/configuration`; the writes answer with it too. */
export interface ConfigurationPage {
  shared: {
    instructions: InstructionsFile;
    skills: { folder: string; items: SkillItem[] };
    mcp_servers: SharedServer[];
  };
  engines: EngineSection[];
}

/** A setup file's text; `version` (its hash) is null when there is no file yet. */
export interface FileText {
  path: string;
  text: string;
  version: string | null;
}

/** A server as Claude keeps it: the edit form and `PUT .../mcp-servers/{name}`. */
export interface McpServer {
  transport: McpTransport;
  command?: string | null;
  args?: string[];
  env?: Record<string, string>;
  url?: string | null;
  headers?: Record<string, string>;
}

export interface McpServerSummary {
  name: string;
  summary: string;
  transport: McpTransport;
}

/** What "Copy <engine>'s setup to Shared" would do, for its popup. */
export interface CopyPreview {
  // Null when the shared instructions stay as they are.
  instructions: { replace: boolean; engine_path: string; shared_path: string } | null;
  skills: { add: string[]; already: string[]; same_name: { name: string; reason: string }[] };
  mcp_servers: {
    add: string[];
    already: string[];
    not_convertible: { name: string; reason: string }[];
  };
  // What stays with the engine, as lines.
  stays: string[];
}

export interface CopyResult {
  // The done line.
  summary: string;
  undo_id: string;
  page: ConfigurationPage;
}

/** A project's own instructions, skills and MCP servers (Settings > Project). */
export interface ProjectConfiguration {
  instructions: { path: string; exists: boolean }[];
  skills: SkillItem[];
  mcp_servers: McpServerSummary[];
}

export interface CodexPlugin {
  id: string;
  name: string;
  marketplace: string;
  description: string | null;
  version: string | null;
  installed: boolean;
  enabled: boolean;
}

export interface CodexMarketplace {
  name: string;
  path: string | null;
}

/** Every plugin of Codex's marketplaces, installed first. */
export interface CodexPlugins {
  plugins: CodexPlugin[];
  marketplaces: CodexMarketplace[];
}

/** One version's release notes (B175). */
export interface Release {
  version: string;
  // YYYY-MM-DD.
  date: string;
  changes: string[];
  // The version this device was updated to, until Settings has listed its notes.
  new: boolean;
}

/** Where a device saw the notes: the note shown once after an update, or Settings' list. */
export type ReleaseNotesPlace = "note" | "list";

/** GET /api/release-notes, and what POST /api/release-notes/seen answers. */
export interface ReleaseNotes {
  // Newest first.
  releases: Release[];
  // The version whose notes this device shows once now, if any.
  after_update: string | null;
}

// GitHub issues and pull request review comments (B101, D127).

/** Which issues a project lists: all open ones, or those assigned to the user. */
export type IssueShow = "all" | "mine";

/** The issue a chat was started from. */
export interface IssueRef {
  number: number;
  title: string;
  url: string;
}

export interface LinkedPr {
  number: number;
  url: string;
}

/** An open issue as `GET /api/repos/{name}/issues` lists it. */
export interface IssueSummary extends IssueRef {
  labels: string[];
  // Comments by people; bots' are not counted.
  comments: number;
  updated_at: string;
  // Pull requests of the same repository that close the issue, in GitHub's order.
  prs: LinkedPr[];
  // The newest open chat of the project started from the issue.
  chat: string | null;
}

export interface IssueList {
  // False when the project has no GitHub remote.
  available: boolean;
  show: IssueShow;
  // Newest updated first.
  issues: IssueSummary[];
}

export type ReviewCommentKind = "thread" | "review";

/** Feedback a reviewer left on the pull request, as untrusted text from GitHub. */
export interface ReviewComment {
  // A thread's id with its last comment's, so a new reply makes it new again.
  id: string;
  kind: ReviewCommentKind;
  path: string | null;
  // The line now, or for an outdated thread the line it was on.
  line: number | null;
  outdated: boolean;
  author: string;
  // A thread's comments by people, in order, each as `author: text`.
  body: string;
  url: string;
  created_at: string | null;
}

/** The review comments on a pull request Nest opened; resolved threads are gone. */
export interface PrReview {
  items: ReviewComment[];
  // Ids of the items that went to the agent.
  sent: string[];
  changes_requested: boolean;
  // New comments go to the agent as they arrive, instead of waiting in Needs you.
  auto_send: boolean;
  // Thread items Nest replied on after pushing the agent's work for them.
  replied: string[];
}

// Engine accounts (B98, D124): several per engine, one active.

/** The engines an account can be added for. */
export type AccountProvider = "claude" | "codex" | "antigravity" | "opencode" | "gemini";

/** One of an account's usage windows. */
export interface AccountWindow {
  // "5 hour", "Weekly", or a per-model one's "Fable weekly" (B161).
  label: string;
  // The model a per-model window is for, such as "Fable"; null for the account's own
  // windows. The usage chip leaves these out.
  scope: string | null;
  // Claude's five-hour window is 300, its weekly one 10080; null when not known.
  minutes: number | null;
  // A fraction: 0.3 is 30%.
  utilization: number;
  resets_at: string | null;
  updated_at: string;
  // Its reset time passed since the last report: it reads as 0 until the next one.
  reset: boolean;
}

/** One of Codex's banked resets: using it resets the account's limits. */
export interface BankedCredit {
  id: string;
  title: string | null;
  description: string | null;
  // Null when it does not expire.
  expires_at: string | null;
}

/** The resets a Codex account has banked. */
export interface BankedResets {
  available: number;
  // Null until the details were read; only the ones still available.
  credits: BankedCredit[] | null;
}

/** An engine account as Settings > Accounts lists it; never a token. */
export interface EngineAccount {
  id: string;
  // The engine, such as "claude" or "codex".
  provider: string;
  // The user's own name for it.
  name: string | null;
  // The name, else the email, else the engine's name.
  title: string;
  email: string | null;
  // As the engine names the plan, such as "Claude Max" or "ChatGPT Plus".
  plan: string | null;
  // Null when the engine could not be asked.
  signed_in: boolean | null;
  // The account the engine's turns run on; exactly one per engine.
  active: boolean;
  // The user's own login, never removable.
  first: boolean;
  signing_in: boolean;
  // Why the last sign in failed, or why the engine could not be asked.
  error: string | null;
  limits: AccountWindow[];
  checked_at: string | null;
  // Codex only; null before Codex said.
  banked_resets: BankedResets | null;
  // A signed-in Claude account, which can open Claude Code's limit reset (B161); only
  // Claude Code in the terminal knows whether the account holds one.
  limit_reset: boolean;
}

/** `GET /api/accounts` and the `accounts.changed` event: Claude's, then Codex's, and so on. */
export interface AccountList {
  accounts: EngineAccount[];
}

/** What a relaunch changes for one engine. */
export interface EngineUpdate {
  id: string;
  name: string;
  current: string;
  new: string;
}

export interface AppUpdate {
  version: string;
  notes: string;
}

export interface AppFile {
  version: string;
  path: string;
}

/** `GET /api/updates` and the `updates.changed` event. */
export interface EngineUpdates {
  state: "none" | "checking" | "preparing" | "ready";
  // Only filled while `state` is ready.
  engines: EngineUpdate[];
  // A new Nest, ready to relaunch into; only the Mac and Linux apps offer it (B130).
  app: AppUpdate | null;
  // The app of the daemon now running: an app of another version swaps to it.
  app_file: AppFile | null;
  // Chats a relaunch would interrupt, pixie and habit runs included.
  busy_chats: number;
  can_undo: boolean;
  // The Nest version Undo goes back to; null when it goes back to the engines from before.
  undo_version: string | null;
  notice: string | null;
}

/** An account being signed in to. */
export interface AccountSignIn {
  account: EngineAccount;
  // Codex's sign-in page, which the client opens; null for Claude, which opens it on the Mac.
  auth_url: string | null;
  // For an engine signed in in Terminal (B107): the command the user runs there.
  login_command: string | null;
}

export type ResetOutcome = "reset" | "nothing_to_reset" | "no_credit" | "already_redeemed";

/** What using a banked reset did, and the accounts after. */
export interface BankedResetUsed {
  outcome: ResetOutcome;
  accounts: EngineAccount[];
}

// Local models (B106, D129). A chat names one as `local:<id>`.

export type ToolsRating = "good" | "weak" | "none" | "unknown";
/** What a served model is for; only a chat model can run a chat. */
export type ModelKind = "chat" | "embedding" | "audio" | "speech" | "image" | "reranker";
/** The apps Nest can start: LM Studio's server and Ollama. */
export type LocalApp = "lmstudio" | "ollama";
/** The engine local chats run on. */
export type LocalEngine = "claude" | "codex";

export interface LocalModel {
  id: string;
  server_id: string;
  // The server's own id for it.
  model: string;
  name: string;
  address: string;
  // The serving app's label, such as "LM Studio"; null when not known.
  app: string | null;
  context: number | null;
  tools: ToolsRating;
  // Why it is weak at tools, and how to fix it.
  weak_reason: string | null;
  vision: boolean;
  thinking: boolean;
  // Whether its server answers now.
  running: boolean;
  has_key: boolean;
  // When it takes much of this Mac's memory, one sentence saying so.
  memory_warning: string | null;
  // Whether its server has it loaded now; null when the server does not say.
  loaded: boolean | null;
  // Its size on disk in bytes; older daemons send none.
  size?: number | null;
}

/** A saved server (B174); it stays until removed, also with none of its models added. */
export interface LocalServer {
  id: string;
  address: string;
  app: string | null;
  // Whether it answers now.
  running: boolean;
  has_key: boolean;
  // How many of its models Nest has.
  added: number;
  // How many models it listed when last read; null for one saved before this was kept.
  served: number | null;
}

export interface LocalModelList {
  models: LocalModel[];
  servers: LocalServer[];
  engine: LocalEngine;
  local_only: boolean;
}

/** A model a server serves, as found or checked; `added` when Nest has it already. */
export interface FoundModel {
  address: string;
  app: string | null;
  model: string;
  name: string;
  context: number | null;
  tools: ToolsRating;
  weak_reason: string | null;
  vision: boolean;
  thinking: boolean;
  added: boolean;
  memory_warning: string | null;
  // Whether its server has it loaded now; null when the server does not say.
  loaded: boolean | null;
}

/** A model a server serves that cannot run a chat: shown with its kind, never added. */
export interface OtherModel {
  address: string;
  model: string;
  name: string;
  kind: ModelKind;
}

/** A model on disk that no running server serves. */
export interface DownloadedModel {
  name: string;
  // Where it was found, such as "LM Studio" or "Hugging Face".
  source: string;
  path: string;
  // What to do to use it, in one sentence.
  hint: string;
  // The app Nest can start to serve it.
  start: LocalApp | null;
}

/** `GET /api/local/find`: servers on this Mac's usual ports and the models on its disk. */
export interface FoundModels {
  running: FoundModel[];
  downloaded: DownloadedModel[];
  // The running servers' models that cannot chat.
  others: OtherModel[];
  // The saved servers that are not among the running ones, asked again now.
  saved: LocalServer[];
  // The ports that were tried.
  ports: number[];
}

export interface LocalServerInfo {
  address: string;
  app: string | null;
  // Which APIs it answers: Anthropic Messages, OpenAI Responses, Chat Completions.
  messages: boolean;
  responses: boolean;
  chat: boolean;
}

// `no_api`: it lists models but answers none of the three chat APIs.
export type CheckError = "unreachable" | "no_tools" | "no_models" | "no_api";

/** `POST /api/local/check`: what the server at an address is and serves. */
export interface CheckResult {
  ok: boolean;
  error: CheckError | null;
  server: LocalServerInfo | null;
  models: FoundModel[];
  others: OtherModel[];
}

export interface AddedLocalModels {
  models: LocalModel[];
}

export interface LocalModelUsage {
  id: string;
  input_tokens: number;
  output_tokens: number;
}

/** Today's tokens on local models, by the Mac's local day; never a cost. */
export interface LocalUsage {
  today_tokens: number;
  models: LocalModelUsage[];
}

/**
 * A local chat's server does not answer: a 409 `local_server_down` on create or send (the
 * message is not taken), or a failed turn's `session.state` payload.
 */
export interface LocalServerDown {
  code: "local_server_down";
  // The serving app's label, such as "LM Studio".
  app: string | null;
  address: string | null;
  // The app Nest can start (`POST /api/local/start`), else null.
  start: LocalApp | null;
}

/** LM Studio could not load the model with enough context; the turn failed. */
export interface LocalModelNotLoaded {
  code: "local_model_not_loaded";
  // The sentence to show.
  detail: string;
  app: string | null;
  address: string | null;
  // The model's name.
  model: string | null;
}

/** What engines note in a transcript besides messages (`session.notice` `kind`). */
export type NoticeKind =
  | "compacted"
  | "cleared"
  | "model_fallback"
  | "api_retry"
  | "command_output"
  | "files_restored"
  // Nest has LM Studio load the local model with enough context (B106); `text` says so.
  | "loading_model"
  // A chat's worktree change, done or refused, at the end of its turn (B119).
  | "worktree_changed"
  | "worktree_failed"
  // A pixie a chat called shows a short line, or that it waits for the user (B133).
  | "pixie_update"
  | "pixie_waiting"
  // A chat cut off by a restart waits for the user; `text` says why (B177.1).
  | "carry_on";

/** `GET /api/setup`: whether the guide shows (B130). */
export interface SetupState {
  first_run: boolean;
  local_only: boolean;
}

export type SetupCheckState = "ok" | "missing" | "warning" | "not_applicable";

/** What sorts a check out: a command to paste, or a page to open. */
export interface CheckFix {
  kind: "command" | "link";
  value: string;
}

/** One check's answer, from `GET /api/setup/checks`. */
export interface SetupCheck {
  id: string;
  title: string;
  state: SetupCheckState;
  // What is wrong and what to do; empty when there is nothing to say.
  message: string;
  // The short answer beside a title, such as a version or "Starts by itself at login".
  detail: string | null;
  fix: CheckFix | null;
  importance: "required" | "recommended" | "optional";
  // How far a check with several steps has got, such as Tailscale's "install", "connect",
  // "share", "pair" and "done"; null for the others.
  stage: string | null;
  // Where it goes in Check Nest, lowest first: what is missing and matters most on top.
  rank: number;
}

/** `POST /api/setup/report`: the file written and its text. Nothing is sent anywhere. */
export interface SetupReport {
  path: string;
  text: string;
  // A new GitHub issue that asks for the report, never with it in the address.
  issue_url: string;
  // The issue asks for the file, so the apps show it (always true now).
  attach_file: boolean;
}

/** One turn in an ephemeral side chat attached to a chat (B177.8). */
export type SideChatState = "idle" | "running" | "error";
export type SideChatRole = "user" | "assistant";

export interface SideChatMessage {
  id: string;
  role: SideChatRole;
  text: string;
  created_at: string;
  brought_back: boolean;
}

/** `GET /api/sessions/{id}/side-chat` and `side_chat.updated` payload (B177.8). */
export interface SideChatView {
  session_id: string;
  state: SideChatState;
  messages: SideChatMessage[];
  streaming_text: string;
  error: string | null;
  // An answer finished that nobody has opened the side chat to see (B177.8.5).
  unread: boolean;
}

/** `POST /api/sessions/{id}/side-chat/bring-back` request body (B177.8). */
export interface SideChatBringBackBody {
  message_id?: string | null;
  note?: string | null;
  close?: boolean;
}

/** The chat whose text names paths: Nest's, or one only Claude Code or Codex knows. */
export type PlacesOf = { session: string } | { claude: string };

/** Something a chat's text names that is there (B177.8.11). */
export interface Place {
  // The full path, for Copy path and the file manager.
  path: string;
  // What a click does: Nest's viewer, the file manager on the folder, the file manager on the
  // folder that holds it, or, outside the home folder, nothing but copy its path.
  opens: "viewer" | "folder" | "reveal" | "copy";
  folder: boolean;
  // In the home folder, so the file manager may show it.
  reveal: boolean;
}
