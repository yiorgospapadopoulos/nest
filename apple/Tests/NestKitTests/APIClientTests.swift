import Foundation
import Testing

@testable import NestKit

/// One API method: what it sends and a response it can read.
struct RouteCase: Sendable, CustomTestStringConvertible {
    let method: String
    let target: String
    let body: String?
    let response: String
    let call: @Sendable (APIClient) async throws -> Void

    var testDescription: String { "\(method) \(target)" }

    init(
        _ method: String, _ target: String, body: String? = nil, response: String = "{}",
        _ call: @escaping @Sendable (APIClient) async throws -> Void
    ) {
        self.method = method
        self.target = target
        self.body = body
        self.response = response
        self.call = call
    }

    static let sessionJSON = Fixture.text("session_detail")
    static let approvalJSON = Fixture.json(Fixture.approval("ap-perm"))
    static let repoJSON = Fixture.json(Fixture.repos[0])
    static let updatesJSON = Fixture.json(EngineUpdates())
    static let stuckJSON = """
        {"waiting_minutes": 15, "silent_minutes": 0, "repeated_calls": 4}
        """
    static let runStatusJSON = """
        {"available": true, "command": "npm run dev", "folder": "/repo", "block": null,
         "state": "stopped", "listening": [], "exit_code": null, "started_at": null}
        """
    static let defaultsJSON = """
        {"model": "opus", "effort": "high", "permission_mode": "default", "mode": "in_place"}
        """
    static let storageJSON = """
        {"total_bytes": 10, "chats_bytes": 4, "attachments_bytes": 3, "artifacts_bytes": 0,
         "engines_bytes": 1, "backups_bytes": 1, "logs_bytes": 0, "app_bytes": 0,
         "other_bytes": 1}
        """
    static let artifactSettingsJSON =
        #"{"ask":true,"ask_daily_limit":50,"ask_max_output_tokens":1000,"ask_model":"haiku"}"#
    static let githubJSON = """
        {"state": "signed_in", "login": "octo", "checked_at": "2026-10-17T09:00:00Z"}
        """
    static let accountJSON = Fixture.json(Fixture.accounts[0])
    static let accountsJSON = Fixture.json(AccountList(accounts: Fixture.accounts))
    static let signInJSON = Fixture.json(
        AccountSignIn(
            account: Fixture.account("codex-main", "codex", title: "Codex", signingIn: true),
            authURL: URL(string: "https://auth.openai.com/oauth/authorize?state=x")))
    static let pluginsJSON = """
        [{"id": "pdf@official", "name": "pdf", "marketplace": "official", "version": null,
          "enabled": true, "scope": "user", "description": "PDFs"}]
        """
    static let availableJSON = """
        [{"id": "pdf@official", "name": "pdf", "marketplace": "official", "description": null,
          "version": "1.0", "source": "official", "install_count": 12, "installed": true}]
        """
    static let detailsJSON = """
        {"id": "pdf@official", "name": "pdf", "marketplace": "official", "description": null,
         "source": "./pdf", "installed": false, "components": {
           "skills": {"count": 2, "names": ["a", "b"]}, "agents": {"count": 1, "names": ["c"]},
           "hooks": {"count": 0, "names": []}, "mcp_servers": {"count": 1, "names": ["d"]},
           "lsp_servers": {"count": 0, "names": []}}}
        """
    static let pixieJSON = Fixture.text("pixie")
    static let teamJSON = Fixture.text("pixie_team")
    static let habitJSON = PixieHabitsTests.habitJSON()
    static let runJSON = PixieHabitsTests.runJSON()
    static let reportJSON = PixieReportsTests.reportJSON()
    static let claudeChatJSON = """
        {"id": "c1", "repo": "todo-ui", "title": "T", "cwd": "/r", "worktree": null,
         "created_at": "2026-10-06T09:00:00Z", "last_activity_at": "2026-10-06T09:00:00Z",
         "message_count": 1, "open_in_claude_code": false}
        """

    static let all: [RouteCase] = [
        RouteCase("GET", "/api/repos", response: Fixture.text("repos")) {
            _ = try await $0.repos()
        },
        RouteCase(
            "POST", "/api/repos", body: #"{"name":"cv","path":"/tmp/cv"}"#, response: repoJSON
        ) { _ = try await $0.registerRepo(path: "/tmp/cv", name: "cv") },
        RouteCase("POST", "/api/repos/todo-ui/open", body: #"{"app":"zed"}"#, response: "") {
            try await $0.openRepo("todo-ui", in: .editor("zed"))
        },
        RouteCase("POST", "/api/repos/todo-ui/open", body: #"{"app":"editor"}"#, response: "") {
            try await $0.openRepo("todo-ui", in: .defaultEditor)
        },
        RouteCase(
            "GET", "/api/editors",
            response: #"{"installed":[{"id":"zed","name":"Zed"}],"default":"zed"}"#
        ) {
            let editors = try await $0.editors()
            #expect(editors.defaultEditor == Editor(id: "zed", name: "Zed"))
        },
        RouteCase(
            "PUT", "/api/editors/default", body: #"{"default":"zed"}"#,
            response: #"{"installed":[],"default":null}"#
        ) { _ = try await $0.setDefaultEditor("zed") },
        RouteCase("GET", "/api/sessions?archived=false", response: Fixture.text("sessions")) {
            _ = try await $0.sessions(repo: nil, archived: false)
        },
        RouteCase("GET", "/api/sessions?repo=todo-ui&archived=true", response: "[]") {
            _ = try await $0.sessions(repo: "todo-ui", archived: true)
        },
        RouteCase("GET", "/api/sessions/s1", response: sessionJSON) {
            _ = try await $0.session("s1")
        },
        RouteCase(
            "POST", "/api/sessions/s1/places", body: #"{"paths":["~/notes"]}"#,
            response:
                #"{"places":{"~/notes":{"path":"/Users/sam/notes","opens":"folder","folder":true,"reveal":true}}}"#
        ) {
            let found = try await $0.places("s1", paths: ["~/notes"])
            #expect(
                found == [
                    "~/notes": Place(
                        path: "/Users/sam/notes", opens: .folder, folder: true, reveal: true)
                ])
        },
        RouteCase(
            "GET", "/api/goals?repo=todo-ui",
            response:
                #"[{"session_id": "s1", "tasks": [{"id": "1", "subject": "A", "description": null, "active_form": null, "status": "pending"}]}]"#
        ) { _ = try await $0.goals(repo: "todo-ui") },
        RouteCase(
            "POST", "/api/sessions",
            body:
                #"{"attachment_ids":["a1"],"effort":"high","mode":"in_place","model":"opus","permission_mode":"plan","prompt":"Fix it","repo":"todo-ui","title":"Fix"}"#,
            response: sessionJSON
        ) {
            _ = try await $0.createSession(
                CreateSessionRequest(
                    repo: "todo-ui", prompt: "Fix it", title: "Fix", mode: .inPlace, model: "opus",
                    effort: .high, permissionMode: .plan, attachmentIDs: ["a1"]))
        },
        RouteCase(
            "POST", "/api/sessions",
            body:
                #"{"attachment_ids":[],"base":"dev","branch":"fix/login","mode":"worktree","prompt":"Go","repo":"todo-ui"}"#,
            response: sessionJSON
        ) {
            _ = try await $0.createSession(
                CreateSessionRequest(
                    repo: "todo-ui", prompt: "Go", mode: .worktree, base: "dev",
                    branch: "fix/login"))
        },
        RouteCase(
            "POST", "/api/sessions",
            body:
                #"{"attachment_ids":[],"mode":"worktree","prompt":"Go","repo":"todo-ui","worktree_path":"/r/wt/a"}"#,
            response: sessionJSON
        ) {
            _ = try await $0.createSession(
                CreateSessionRequest(
                    repo: "todo-ui", prompt: "Go", mode: .worktree, worktreePath: "/r/wt/a"))
        },
        RouteCase(
            "POST", "/api/sessions",
            body: #"{"attachment_ids":[],"on_branch":"main","prompt":"Go","repo":"todo-ui"}"#,
            response: sessionJSON
        ) {
            _ = try await $0.createSession(
                CreateSessionRequest(repo: "todo-ui", prompt: "Go", onBranch: "main"))
        },
        RouteCase(
            "POST", "/api/sessions",
            body: #"{"attachment_ids":[],"prompt":"Go","repo":"todo-ui"}"#,
            response: sessionJSON
        ) {
            _ = try await $0.createSession(CreateSessionRequest(repo: "todo-ui", prompt: "Go"))
        },
        RouteCase(
            "POST", "/api/sessions",
            body: #"{"attachment_ids":[],"prompt":"Go","provider":"codex","repo":"todo-ui"}"#,
            response: sessionJSON
        ) {
            _ = try await $0.createSession(
                CreateSessionRequest(repo: "todo-ui", prompt: "Go", provider: "codex"))
        },
        RouteCase(
            "PATCH", "/api/sessions/s1",
            body:
                #"{"archived":true,"model":"haiku","permission_mode":"default","pinned":true,"title":"New"}"#,
            response: sessionJSON
        ) {
            _ = try await $0.updateSession(
                "s1",
                UpdateSessionRequest(
                    model: "haiku", permissionMode: .default, title: "New", pinned: true,
                    archived: true))
        },
        RouteCase("PATCH", "/api/sessions/s1", body: #"{"effort":"xhigh"}"#, response: sessionJSON)
        { _ = try await $0.updateSession("s1", UpdateSessionRequest(effort: .xhigh)) },
        RouteCase("DELETE", "/api/sessions/s1?purge=true", response: "") {
            try await $0.deleteSession("s1")
        },
        RouteCase(
            "GET", "/api/sessions/s1/events?after=12", response: Fixture.text("session_events")
        ) {
            _ = try await $0.sessionEvents("s1", after: 12)
        },
        RouteCase(
            "POST", "/api/sessions/s1/messages", body: #"{"attachment_ids":["a1"],"text":"More"}"#,
            response: sessionJSON
        ) { _ = try await $0.sendMessage("s1", text: "More", attachmentIDs: ["a1"]) },
        RouteCase(
            "GET", "/api/sessions/s1/events?after=0&before=40&limit=100",
            response: Fixture.text("session_events")
        ) { _ = try await $0.sessionEvents("s1", after: 0, before: 40, limit: 100) },
        RouteCase(
            "POST", "/api/sessions/s1/messages",
            body: #"{"attachment_ids":[],"interrupt":true,"text":"Try again"}"#,
            response: sessionJSON
        ) {
            _ = try await $0.sendMessage(
                "s1", text: "Try again", attachmentIDs: [], interrupt: true)
        },
        RouteCase(
            "GET", "/api/search?q=zod%20form&limit=20",
            response: #"{"hits": [], "indexing": true}"#
        ) { _ = try await $0.search(query: "zod form", repo: nil, limit: 20) },
        RouteCase(
            "GET", "/api/search?q=zod&repo=todo-ui&limit=5",
            response: #"{"hits": [], "indexing": false}"#
        ) { _ = try await $0.search(query: "zod", repo: "todo-ui", limit: 5) },
        RouteCase("GET", "/api/models", response: Fixture.text("models")) {
            _ = try await $0.models()
        },
        RouteCase("GET", "/api/models?provider=codex", response: Fixture.text("models")) {
            _ = try await $0.models(provider: "codex")
        },
        RouteCase("GET", "/api/providers", response: #"{"providers": []}"#) {
            _ = try await $0.providers(refresh: false)
        },
        RouteCase("GET", "/api/providers?refresh=true", response: #"{"providers": []}"#) {
            _ = try await $0.providers(refresh: true)
        },
        RouteCase(
            "GET", "/api/account",
            response:
                #"{"display_name": "G", "email": null, "plan": "Claude Max", "organization": null}"#
        ) { _ = try await $0.account() },
        RouteCase("GET", "/api/agents/defaults", response: defaultsJSON) {
            _ = try await $0.agentDefaults()
        },
        RouteCase(
            "PUT", "/api/agents/defaults",
            body:
                #"{"compact_at":1000000,"effort":null,"mode":"worktree","model":"gpt-5.5","permission_mode":"plan","provider":"codex","sandbox":"alone","suggest_replies":true}"#,
            response: defaultsJSON
        ) {
            _ = try await $0.updateAgentDefaults(
                AgentDefaults(
                    provider: "codex", model: "gpt-5.5", effort: nil, permissionMode: .plan,
                    mode: .worktree, compactAt: 1_000_000))
        },
        RouteCase("GET", "/api/stuck/settings", response: stuckJSON) {
            _ = try await $0.stuckSettings()
        },
        RouteCase(
            "PUT", "/api/stuck/settings",
            body: #"{"repeated_calls":4,"silent_minutes":0,"waiting_minutes":15}"#,
            response: stuckJSON
        ) {
            _ = try await $0.updateStuckSettings(
                StuckSettings(waitingMinutes: 15, silentMinutes: 0, repeatedCalls: 4))
        },
        RouteCase("POST", "/api/sessions/s1/interrupt", response: "") {
            try await $0.interrupt("s1")
        },
        RouteCase("POST", "/api/sessions/s1/limit/resume", response: sessionJSON) {
            _ = try await $0.resumeLimit("s1")
        },
        RouteCase(
            "PUT", "/api/sessions/s1/autopilot",
            body: #"{"on":true,"stop_after_minutes":120,"weekly_cap":null}"#,
            response: sessionJSON
        ) {
            _ = try await $0.setAutopilot(
                "s1",
                SetAutopilotRequest(on: true, budget: AutopilotBudget(stopAfterMinutes: 120)))
        },
        RouteCase(
            "PUT", "/api/sessions/s1/autopilot",
            body: #"{"on":false,"stop_after_minutes":null,"weekly_cap":null}"#,
            response: sessionJSON
        ) { _ = try await $0.setAutopilot("s1", SetAutopilotRequest(on: false)) },
        RouteCase(
            "POST", "/api/sessions",
            body:
                #"{"attachment_ids":[],"autopilot":{"on":true,"stop_after_minutes":null,"weekly_cap":70},"prompt":"Go","repo":"todo-ui"}"#,
            response: sessionJSON
        ) {
            _ = try await $0.createSession(
                CreateSessionRequest(
                    repo: "todo-ui", prompt: "Go",
                    autopilot: SetAutopilotRequest(
                        on: true, budget: AutopilotBudget(weeklyCap: 70))))
        },
        RouteCase("POST", "/api/sessions/s1/tasks/toolu_01/stop", response: "") {
            try await $0.stopTask("s1", task: "toolu_01")
        },
        RouteCase(
            "POST", "/api/sessions/s1/open-in-claude-code",
            response: #"{"launcher": "/tmp/x.command", "warning": null}"#
        ) { _ = try await $0.openInClaudeCode("s1") },
        RouteCase("GET", "/api/pixies", response: "[" + pixieJSON + "]") {
            _ = try await $0.pixies()
        },
        RouteCase(
            "GET", "/api/pixies/skills",
            response: #"[{"name": "pdf:fill", "description": "Fills forms", "plugin": "pdf"}]"#
        ) { _ = try await $0.pixieSkills() },
        RouteCase(
            "POST", "/api/pixies", body: #"{"mascot":"moth","name":"Reviewer"}"#,
            response: pixieJSON
        ) { _ = try await $0.createPixie(CreatePixieRequest(name: "Reviewer", mascot: .moth)) },
        RouteCase(
            "PATCH", "/api/pixies/p1", body: #"{"hidden":true,"skills":["review"]}"#,
            response: pixieJSON
        ) {
            _ = try await $0.updatePixie(
                "p1", UpdatePixieRequest(skills: ["review"], hidden: true))
        },
        RouteCase(
            "PATCH", "/api/pixies/p1", body: #"{"effort":"low","model":"opus"}"#,
            response: pixieJSON
        ) {
            _ = try await $0.updatePixie("p1", UpdatePixieRequest(model: "opus", effort: .low))
        },
        RouteCase(
            "PUT", "/api/pixies/order", body: #"{"ids":["p2","p1"]}"#,
            response: "[" + pixieJSON + "]"
        ) { _ = try await $0.reorderPixies(["p2", "p1"]) },
        RouteCase("DELETE", "/api/pixies/p1", response: "") { try await $0.deletePixie("p1") },
        RouteCase(
            "POST", "/api/pixies/p1/messages", body: #"{"text":"hi"}"#, response: sessionJSON
        ) { _ = try await $0.sendToPixie("p1", text: "hi") },
        RouteCase("POST", "/api/pixies/p1/reset", response: pixieJSON) {
            _ = try await $0.resetPixie("p1")
        },
        RouteCase(
            "GET", "/api/pixies/p1/files/soul", response: #"{"text": "I am", "hash": "h"}"#
        ) { _ = try await $0.pixieFile("p1", name: "soul") },
        RouteCase(
            "PUT", "/api/pixies/p1/files/notes/a", body: #"{"hash":null,"text":"x"}"#,
            response: #"{"text": "x", "hash": "h2"}"#
        ) { _ = try await $0.savePixieFile("p1", name: "notes/a", text: "x", hash: nil) },
        RouteCase("GET", "/api/pixies/p1/notes", response: #"["a", "b"]"#) {
            _ = try await $0.pixieNotes("p1")
        },
        RouteCase(
            "GET", "/api/pixies/p1/search?q=a%20b",
            response: #"[{"file": "MEMORY.md", "line": "- x"}]"#
        ) { _ = try await $0.searchPixie("p1", query: "a b") },
        RouteCase(
            "PATCH", "/api/pixies/p1", body: #"{"team_id":"t1"}"#, response: pixieJSON
        ) { _ = try await $0.updatePixie("p1", UpdatePixieRequest(teamID: "t1")) },
        RouteCase(
            "PATCH", "/api/pixies/p1", body: #"{"team_id":null}"#, response: pixieJSON
        ) { _ = try await $0.updatePixie("p1", UpdatePixieRequest(leavesTeam: true)) },
        RouteCase(
            "GET", "/api/pixies/p1/activity",
            response:
                #"[{"id": 1, "ts": "2026-10-14T21:00:00Z", "tool": "nudge", "session_id": "s1", "summary": "Stuck"}]"#
        ) { _ = try await $0.pixieActivity("p1") },
        RouteCase(
            "PATCH", "/api/pixies/p1", body: #"{"max_per_day":10,"max_running":3}"#,
            response: pixieJSON
        ) { _ = try await $0.updatePixie("p1", UpdatePixieRequest(maxRunning: 3, maxPerDay: 10)) },
        RouteCase("GET", "/api/pixies/p1/habits", response: "[\(habitJSON)]") {
            _ = try await $0.pixieHabits("p1")
        },
        RouteCase(
            "POST", "/api/pixies/p1/habits",
            body:
                #"{"enabled":true,"max_minutes":20,"name":"Check","prompt":"Look","schedule":null,"triggers":["failed"]}"#,
            response: habitJSON
        ) {
            _ = try await $0.createHabit(
                "p1",
                CreateHabitRequest(
                    name: "Check", prompt: "Look", schedule: nil, triggers: [.failed],
                    maxMinutes: 20))
        },
        RouteCase(
            "PATCH", "/api/pixies/p1/habits/h1", body: #"{"enabled":false}"#, response: habitJSON
        ) { _ = try await $0.updateHabit("p1", "h1", UpdateHabitRequest(enabled: false)) },
        RouteCase("DELETE", "/api/pixies/p1/habits/h1", response: "") {
            try await $0.deleteHabit("p1", "h1")
        },
        RouteCase("POST", "/api/pixies/p1/habits/h1/run", response: runJSON) {
            _ = try await $0.runHabit("p1", "h1")
        },
        RouteCase("GET", "/api/pixies/p1/habits/h1/runs", response: "[\(runJSON)]") {
            _ = try await $0.habitRuns("p1", "h1")
        },
        RouteCase("GET", "/api/pixie-reports?unread=true", response: "[\(reportJSON)]") {
            _ = try await $0.pixieReports(unread: true)
        },
        RouteCase("GET", "/api/pixie-reports?unread=false", response: "[]") {
            _ = try await $0.pixieReports(unread: false)
        },
        RouteCase("POST", "/api/pixie-reports/rep1/read", response: "") {
            try await $0.markReportRead("rep1")
        },
        RouteCase("POST", "/api/pixies/p1/reports/read", response: "") {
            try await $0.markPixieReportsRead("p1")
        },
        RouteCase("POST", "/api/pixies/p1/duplicate", response: pixieJSON) {
            _ = try await $0.duplicatePixie("p1")
        },
        RouteCase("GET", "/api/pixies/recommended", response: "[]") {
            _ = try await $0.recommendedPixies()
        },
        RouteCase("POST", "/api/pixies/recommended/reviewer", response: pixieJSON) {
            _ = try await $0.addRecommendedPixie("reviewer")
        },
        RouteCase(
            "POST", "/api/pixies/draft", body: #"{"description":"Keeps the docs"}"#,
            response:
                #"{"name": "D", "slug": "d", "mascot": "moth", "soul": "", "project_access": "read", "effort": "low"}"#
        ) { _ = try await $0.draftPixie(description: "Keeps the docs") },
        RouteCase("GET", "/api/pixie-teams", response: "[" + teamJSON + "]") {
            _ = try await $0.pixieTeams()
        },
        RouteCase(
            "POST", "/api/pixie-teams", body: #"{"handle":"qa","name":"QA"}"#, response: teamJSON
        ) { _ = try await $0.createPixieTeam(CreatePixieTeamRequest(name: "QA", handle: "qa")) },
        RouteCase("POST", "/api/pixie-teams", body: #"{"name":"QA"}"#, response: teamJSON) {
            _ = try await $0.createPixieTeam(CreatePixieTeamRequest(name: "QA"))
        },
        RouteCase(
            "PATCH", "/api/pixie-teams/t1", body: #"{"handle":"qa-2","leader_id":"p2","name":"Q"}"#,
            response: teamJSON
        ) {
            _ = try await $0.updatePixieTeam(
                "t1", UpdatePixieTeamRequest(name: "Q", handle: "qa-2", leaderID: "p2"))
        },
        RouteCase("DELETE", "/api/pixie-teams/t1", response: "") {
            try await $0.deletePixieTeam("t1")
        },
        RouteCase(
            "GET", "/api/pixie-groups",
            response: "{\"s1\": [\(ChatPixieJSON.pixie("p1"))]}"
        ) { _ = try await $0.pixieGroups() },
        RouteCase("GET", "/api/sessions/s1/pixies", response: "[]") {
            _ = try await $0.chatPixies("s1")
        },
        RouteCase(
            "POST", "/api/sessions/s1/pixies/send-away", body: #"{"pixie_id":"p1"}"#,
            response: "[]"
        ) { _ = try await $0.sendAway("s1", SendAwayRequest(pixieID: "p1")) },
        RouteCase(
            "POST", "/api/sessions/s1/pixies/send-away", body: #"{"team_id":"t1"}"#,
            response: "[]"
        ) { _ = try await $0.sendAway("s1", SendAwayRequest(teamID: "t1")) },
        RouteCase("GET", "/api/sessions/s1/diff", response: Fixture.text("diff")) {
            _ = try await $0.diff("s1")
        },
        RouteCase(
            "POST", "/api/sessions/s1/approve",
            body:
                #"{"commit_message":"Add zod","open_pr":true,"push":true}"#,
            response: sessionJSON
        ) { _ = try await $0.approve("s1", ApproveRequest(commitMessage: "Add zod")) },
        RouteCase(
            "POST", "/api/sessions/s1/approve",
            body:
                #"{"commit_message":"M","files":["a.txt"],"open_pr":false,"pr_body":"B","pr_title":"T","push":false}"#,
            response: sessionJSON
        ) {
            _ = try await $0.approve(
                "s1",
                ApproveRequest(
                    commitMessage: "M", files: ["a.txt"], push: false, openPR: false, prTitle: "T",
                    prBody: "B"))
        },
        RouteCase(
            "POST", "/api/sessions/s1/approve",
            body:
                #"{"commit_message":"M","expected_fingerprint":"f","expected_head":"c","open_pr":true,"push":true}"#,
            response: sessionJSON
        ) {
            _ = try await $0.approve(
                "s1",
                ApproveRequest(commitMessage: "M", expectedHead: "c", expectedFingerprint: "f"))
        },
        RouteCase(
            "POST", "/api/sessions/s1/feedback", body: #"{"text":"Use a DAG"}"#,
            response: sessionJSON
        ) { _ = try await $0.feedback("s1", text: "Use a DAG") },
        RouteCase(
            "POST", "/api/sessions/s1/merge", body: #"{"delete_branch":false,"method":"rebase"}"#,
            response: sessionJSON
        ) { _ = try await $0.merge("s1", MergeRequest(method: .rebase)) },
        RouteCase("POST", "/api/sessions/s1/pr/refresh", response: sessionJSON) {
            _ = try await $0.refreshPR("s1")
        },
        RouteCase("GET", "/api/approvals", response: Fixture.text("approvals")) {
            _ = try await $0.approvals(status: nil, project: nil)
        },
        RouteCase("GET", "/api/approvals?status=pending&project=todo-ui", response: "[]") {
            _ = try await $0.approvals(status: .pending, project: "todo-ui")
        },
        RouteCase(
            "POST", "/api/approvals/ap1/resolve",
            body: #"{"always":true,"behavior":"allow","dismiss":false}"#, response: approvalJSON
        ) { _ = try await $0.resolveApproval("ap1", .allow(always: true)) },
        RouteCase(
            "POST", "/api/approvals/ap1/resolve",
            body: #"{"always":false,"behavior":"deny","dismiss":false,"message":"No"}"#,
            response: approvalJSON
        ) { _ = try await $0.resolveApproval("ap1", .deny(message: "No")) },
        RouteCase(
            "POST", "/api/approvals/ap1/resolve",
            body: #"{"always":false,"answers":{"Q?":["A","B"]},"dismiss":false}"#,
            response: approvalJSON
        ) { _ = try await $0.resolveApproval("ap1", .answer(["Q?": ["A", "B"]])) },
        RouteCase(
            "POST", "/api/approvals/ap1/resolve", body: #"{"always":false,"dismiss":true}"#,
            response: approvalJSON
        ) { _ = try await $0.resolveApproval("ap1", .dismiss()) },
        RouteCase("GET", "/api/claude-chats", response: Fixture.text("claude_chats")) {
            _ = try await $0.claudeChats(repo: nil, includeAutomated: false)
        },
        RouteCase("GET", "/api/claude-chats?repo=todo-ui&include_automated=true", response: "[]") {
            _ = try await $0.claudeChats(repo: "todo-ui", includeAutomated: true)
        },
        RouteCase("GET", "/api/claude-chats/c1", response: claudeChatJSON) {
            _ = try await $0.claudeChat("c1")
        },
        RouteCase(
            "GET", "/api/claude-chats/c1/events", response: Fixture.text("claude_chat_events")
        ) { _ = try await $0.claudeChatEvents("c1") },
        RouteCase(
            "PUT", "/api/claude-chats/c1/archived", body: #"{"archived":true}"#,
            response: Fixture.text("claude_chat_archived")
        ) { _ = try await $0.setClaudeChatArchived("c1", archived: true) },
        RouteCase(
            "PUT", "/api/claude-chats/c1/archived", body: #"{"archived":false}"#,
            response: claudeChatJSON
        ) { _ = try await $0.setClaudeChatArchived("c1", archived: false) },
        RouteCase("POST", "/api/claude-chats/c1/adopt", response: sessionJSON) {
            _ = try await $0.adoptClaudeChat("c1")
        },
        RouteCase("GET", "/api/connectors", response: Fixture.text("connectors")) {
            _ = try await $0.connectors()
        },
        RouteCase(
            "GET", "/api/usage/period?unit=week&date=2026-10-05",
            response: Fixture.text("usage_period")
        ) {
            _ = try await $0.usagePeriod(
                unit: .week, date: CalendarDay(year: 2026, month: 10, day: 5))
        },
        RouteCase("GET", "/api/usage/limits", response: Fixture.text("usage_limits")) {
            _ = try await $0.usageLimits()
        },
        RouteCase("GET", "/api/usage/settings", response: #"{"refresh_minutes": 3}"#) {
            _ = try await $0.usageSettings()
        },
        RouteCase(
            "PUT", "/api/usage/settings",
            body: #"{"refresh_minutes":0,"warn_notify":true,"warn_percent":80}"#,
            response: #"{"refresh_minutes": 0}"#
        ) { _ = try await $0.updateUsageSettings(UsageSettings(refreshMinutes: 0)) },
        RouteCase("GET", "/api/push/status", response: #"{"devices": 2}"#) {
            _ = try await $0.pushStatus()
        },
        RouteCase("GET", "/api/repos/todo-ui/branches", response: #"{"branches": ["main"]}"#) {
            _ = try await $0.repoBranches("todo-ui")
        },
        RouteCase("GET", "/api/repos/todo-ui/branch-map", response: BranchMapFixture.json) {
            _ = try await $0.repoBranchMap("todo-ui")
        },
        RouteCase(
            "PUT", "/api/repos/todo-ui/selected-place", body: #"{"branch":"feat/x"}"#,
            response: Self.repoJSON
        ) { _ = try await $0.selectPlace("todo-ui", SelectPlaceRequest(branch: "feat/x")) },
        RouteCase(
            "PUT", "/api/repos/todo-ui/selected-place", body: #"{"worktree_path":"/r/w"}"#,
            response: Self.repoJSON
        ) { _ = try await $0.selectPlace("todo-ui", SelectPlaceRequest(worktreePath: "/r/w")) },
        RouteCase(
            "PUT", "/api/repos/todo-ui/selected-place", body: "{}", response: Self.repoJSON
        ) { _ = try await $0.selectPlace("todo-ui", SelectPlaceRequest()) },
        RouteCase("DELETE", "/api/repos/todo-ui/selected-place/gone", response: Self.repoJSON) {
            _ = try await $0.clearGonePlace("todo-ui")
        },
        RouteCase(
            "POST", "/api/repos/todo-ui/refresh",
            response: #"{"remotes": [{"name": "origin", "error": null}]}"#
        ) { _ = try await $0.refreshRemotes("todo-ui") },
        RouteCase(
            "POST", "/api/repos/todo-ui/remote-branches",
            body: #"{"name":"feat/x","remote":"origin"}"#, response: #"{"branch": "feat/x"}"#
        ) { _ = try await $0.trackRemoteBranch("todo-ui", remote: "origin", branch: "feat/x") },
        RouteCase("GET", "/api/storage", response: storageJSON) { _ = try await $0.storage() },
        RouteCase("GET", "/api/storage/settings", response: #"{"archive_after_days": null}"#) {
            _ = try await $0.storageSettings()
        },
        RouteCase(
            "PUT", "/api/storage/settings", body: #"{"archive_after_days":30}"#,
            response: #"{"archive_after_days": 30}"#
        ) { _ = try await $0.updateStorageSettings(StorageSettings(archiveAfterDays: 30)) },
        RouteCase(
            "GET", "/api/storage/attachments?limit=20",
            response:
                #"[{"id": "a1", "name": "big.png", "bytes": 9, "media_type": "image/png", "session_id": null, "session_title": null, "created_at": "2026-10-17T09:00:00Z"}]"#
        ) { _ = try await $0.largeAttachments(limit: 20) },
        RouteCase("DELETE", "/api/attachments/a1", response: "") {
            try await $0.deleteAttachment("a1")
        },
        RouteCase("POST", "/api/search/rebuild", response: "") { try await $0.rebuildSearch() },
        RouteCase("GET", "/api/pixie-settings", response: Fixture.json(PixieSettings())) {
            _ = try await $0.pixieSettings()
        },
        RouteCase(
            "PUT", "/api/pixie-settings", body: Fixture.json(PixieSettings()),
            response: Fixture.json(PixieSettings())
        ) { _ = try await $0.updatePixieSettings(PixieSettings()) },
        RouteCase("GET", "/api/artifacts/settings", response: artifactSettingsJSON) {
            let settings = try await $0.artifactSettings()
            #expect(settings.askModel == "haiku")
        },
        // Every field goes back, also those the app does not show.
        RouteCase(
            "PUT", "/api/artifacts/settings", body: artifactSettingsJSON,
            response: artifactSettingsJSON
        ) {
            _ = try await $0.updateArtifactSettings(
                ArtifactSettings(
                    ask: true, askModel: "haiku", askDailyLimit: 50, askMaxOutputTokens: 1_000))
        },
        RouteCase("GET", "/api/limits/settings", response: #"{"can_push": true}"#) {
            let settings = try await $0.limitSettings()
            #expect(settings.canPush)
        },
        RouteCase(
            "PUT", "/api/limits/settings",
            body: #"{"can_push":true,"keep_awake":true,"max_spawned_chats":7}"#,
            response: #"{"can_push": true}"#
        ) { _ = try await $0.updateLimitSettings(LimitSettings(canPush: true)) },
        RouteCase(
            "GET", "/api/worktrees/settings",
            response:
                #"{"folder": "~/wt", "branch_prefix": "gp-", "clean_merged": true, "submodules": false}"#
        ) {
            let settings = try await $0.worktreeSettings()
            #expect(
                settings
                    == WorktreeSettings(folder: "~/wt", branchPrefix: "gp-", cleanMerged: true))
        },
        RouteCase(
            "PUT", "/api/worktrees/settings",
            body: #"{"branch_prefix":"agent/","clean_merged":false,"#
                + #""folder":null,"submodules":true}"#,
            response: Fixture.json(WorktreeSettings())
        ) { _ = try await $0.updateWorktreeSettings(WorktreeSettings(submodules: true)) },
        RouteCase(
            "GET", "/api/notifications/settings", response: #"{"pixie_report_level": "info"}"#
        ) { _ = try await $0.notificationRules() },
        RouteCase(
            "PUT", "/api/notifications/settings", body: #"{"pixie_report_level":"warn"}"#,
            response: #"{"pixie_report_level": "warn"}"#
        ) {
            var rules = NotificationRules()
            rules.pixieReportLevel = .warn
            _ = try await $0.updateNotificationRules(rules)
        },
        RouteCase("GET", "/api/accounts/github", response: githubJSON) {
            _ = try await $0.githubAccount()
        },
        RouteCase("POST", "/api/accounts/github/check", response: githubJSON) {
            _ = try await $0.checkGitHubAccount()
        },
        RouteCase("GET", "/api/accounts", response: accountsJSON) {
            let accounts = try await $0.engineAccounts()
            #expect(accounts.count == 3)
        },
        RouteCase("POST", "/api/accounts/codex", response: signInJSON) {
            let started = try await $0.addAccount(provider: "codex")
            #expect(started.authURL?.host() == "auth.openai.com")
            #expect(started.account?.signingIn == true)
        },
        RouteCase(
            "POST", "/api/accounts/claude",
            response: #"{"account": \#(accountJSON), "auth_url": null}"#
        ) {
            let started = try await $0.addAccount(provider: "claude")
            #expect(started.authURL == nil)
        },
        RouteCase("POST", "/api/accounts/codex-main/login", response: signInJSON) {
            _ = try await $0.signInAccount("codex-main")
        },
        RouteCase("POST", "/api/accounts/codex-main/login/cancel", response: "") {
            try await $0.cancelAccountSignIn("codex-main")
        },
        // B107: a terminal engine's login answers only its command.
        RouteCase(
            "POST", "/api/accounts/cursor-main/login",
            response: #"{"auth_url": null, "login_command": "agent login"}"#
        ) {
            let started = try await $0.signInAccount("cursor-main")
            #expect(started.account == nil)
            #expect(started.loginCommand == "agent login")
        },
        RouteCase(
            "PUT", "/api/accounts/gemini-main/key", body: #"{"key":"k-123"}"#, response: ""
        ) {
            try await $0.saveEngineKey("gemini-main", key: "k-123")
        },
        RouteCase("DELETE", "/api/accounts/gemini-main/key", response: "") {
            try await $0.removeEngineKey("gemini-main")
        },
        RouteCase("POST", "/api/engines/opencode/install", response: "") {
            try await $0.installEngine("opencode")
        },
        RouteCase("POST", "/api/accounts/claude-main/logout", response: accountJSON) {
            _ = try await $0.signOutAccount("claude-main")
        },
        RouteCase(
            "PUT", "/api/accounts/claude-main/name", body: #"{"name":"Work"}"#,
            response: accountJSON
        ) { _ = try await $0.renameAccount("claude-main", name: "Work") },
        RouteCase(
            "PUT", "/api/accounts/claude-main/name", body: #"{"name":null}"#,
            response: accountJSON
        ) { _ = try await $0.renameAccount("claude-main", name: nil) },
        RouteCase("PUT", "/api/accounts/a1b2c3d4e5f6/active", response: accountsJSON) {
            _ = try await $0.activateAccount("a1b2c3d4e5f6")
        },
        RouteCase("DELETE", "/api/accounts/a1b2c3d4e5f6", response: accountsJSON) {
            _ = try await $0.removeAccount("a1b2c3d4e5f6")
        },
        RouteCase(
            "GET", "/api/accounts/codex-main/banked-resets",
            response:
                #"{"available": 1, "credits": [{"id": "r1", "title": null, "description": null, "expires_at": null}]}"#
        ) {
            let banked = try await $0.bankedResets("codex-main")
            #expect(banked.credits?.map(\.id) == ["r1"])
        },
        RouteCase(
            "POST", "/api/accounts/codex-main/banked-resets/use", body: #"{"credit_id":"r1"}"#,
            response: #"{"outcome": "reset", "accounts": []}"#
        ) {
            let used = try await $0.useBankedReset("codex-main", creditID: "r1")
            #expect(used.outcome == .reset)
        },
        RouteCase("POST", "/api/accounts/refresh", response: accountsJSON) {
            _ = try await $0.refreshAccounts()
        },
        RouteCase(
            "GET", "/api/claude-code",
            response:
                #"{"installed": false, "path": null, "version": null, "bundled_version": "2.1.0"}"#
        ) { _ = try await $0.claudeCode() },
        RouteCase("POST", "/api/claude-code/install", response: "") {
            try await $0.installClaudeCode()
        },
        RouteCase("GET", "/api/extensions/plugins", response: pluginsJSON) {
            _ = try await $0.plugins()
        },
        RouteCase(
            "GET", "/api/extensions/skills",
            response: #"[{"name": "notes", "description": null, "path": "/s/notes"}]"#
        ) { _ = try await $0.standaloneSkills() },
        RouteCase(
            "GET", "/api/extensions/marketplaces",
            response: #"[{"name": "official", "kind": "github", "source": "a/b"}]"#
        ) { _ = try await $0.marketplaces() },
        RouteCase(
            "POST", "/api/extensions/marketplaces", body: #"{"source":"a/b"}"#, response: ""
        ) { try await $0.addMarketplace(source: "a/b") },
        RouteCase("DELETE", "/api/extensions/marketplaces/official", response: "") {
            try await $0.removeMarketplace("official")
        },
        RouteCase("GET", "/api/extensions/available", response: availableJSON) {
            _ = try await $0.availablePlugins()
        },
        RouteCase("GET", "/api/extensions/plugins/pdf@official/details", response: detailsJSON) {
            _ = try await $0.pluginDetails("pdf@official")
        },
        RouteCase("POST", "/api/extensions/plugins/pdf@official/install", response: "") {
            try await $0.installPlugin("pdf@official")
        },
        RouteCase("POST", "/api/extensions/plugins/pdf@official/uninstall", response: "") {
            try await $0.uninstallPlugin("pdf@official")
        },
        RouteCase(
            "PUT", "/api/extensions/plugins/pdf@official/enabled", body: #"{"enabled":false}"#,
            response: ""
        ) { try await $0.setPluginEnabled("pdf@official", enabled: false) },
        RouteCase("GET", "/api/configuration", response: Fixture.configurationJSON) {
            _ = try await $0.configuration()
        },
        RouteCase(
            "GET", "/api/configuration/file?path=/Users/x/AGENTS.md",
            response: #"{"path": "/Users/x/AGENTS.md", "text": "", "version": null}"#
        ) { _ = try await $0.configurationFile(path: "/Users/x/AGENTS.md") },
        RouteCase(
            "PUT", "/api/configuration/file",
            body: #"{"expected_version":"v1","path":"/a","text":"x"}"#,
            response: #"{"version": "v2"}"#
        ) {
            let version = try await $0.saveConfigurationFile(
                path: "/a", text: "x", expectedVersion: "v1")
            #expect(version == "v2")
        },
        RouteCase(
            "PUT", "/api/configuration/uses-shared",
            body: #"{"engine":"codex","item":"mcp_servers","on":false}"#,
            response: Fixture.configurationJSON
        ) { _ = try await $0.setUsesShared(engine: "codex", item: .mcpServers, on: false) },
        RouteCase(
            "POST", "/api/configuration/skills", body: #"{"description":"d","name":"deploy"}"#,
            response: Fixture.configurationJSON
        ) { _ = try await $0.createSkill(name: "deploy", description: "d") },
        RouteCase(
            "DELETE", "/api/configuration/skills/deploy", response: Fixture.configurationJSON
        ) { _ = try await $0.deleteSkill("deploy") },
        RouteCase(
            "POST", "/api/configuration/skills/hatch-pet/make-shared",
            body: #"{"engine":"codex"}"#, response: Fixture.configurationJSON
        ) { _ = try await $0.makeSkillShared("hatch-pet", engine: "codex") },
        RouteCase(
            "PUT", "/api/configuration/skills/chrome-browser/engines/codex",
            body: #"{"enabled":true}"#, response: Fixture.configurationJSON
        ) { _ = try await $0.setSkillEnabled("chrome-browser", codex: true) },
        RouteCase(
            "PUT", "/api/configuration/mcp-servers/serena",
            body:
                #"{"args":["serena"],"command":"uvx","env":{},"headers":{},"transport":"stdio","url":null}"#,
            response: Fixture.configurationJSON
        ) {
            _ = try await $0.saveMCPServer(
                "serena", MCPServerSpec(transport: .stdio, command: "uvx", args: ["serena"]))
        },
        RouteCase(
            "DELETE", "/api/configuration/mcp-servers/serena", response: Fixture.configurationJSON
        ) { _ = try await $0.deleteMCPServer("serena") },
        RouteCase(
            "GET", "/api/configuration/mcp-servers/serena", response: #"{"command": "uvx"}"#
        ) { _ = try await $0.mcpServer("serena") },
        RouteCase("GET", "/api/configuration/copy/claude", response: Fixture.copyPreviewJSON) {
            _ = try await $0.copyPreview(engine: "claude")
        },
        RouteCase(
            "POST", "/api/configuration/copy/claude", body: #"{"instructions":true}"#,
            response: #"{"summary": "s", "undo_id": "u", "page": \#(Fixture.configurationJSON)}"#
        ) { _ = try await $0.copyToShared(engine: "claude", instructions: true) },
        RouteCase(
            "POST", "/api/configuration/copy/undo/20261020-copy",
            response: Fixture.configurationJSON
        ) { _ = try await $0.undoCopy("20261020-copy") },
        RouteCase(
            "GET", "/api/repos/nest/configuration",
            response: #"{"instructions": [], "skills": [], "mcp_servers": []}"#
        ) { _ = try await $0.repoConfiguration("nest") },
        RouteCase(
            "PUT", "/api/repos/nest/configuration/mcp-servers/db",
            body:
                #"{"args":[],"command":"npx","env":{},"headers":{},"transport":"stdio","url":null}"#,
            response: ""
        ) {
            try await $0.saveRepoMCPServer(
                "nest", "db", MCPServerSpec(transport: .stdio, command: "npx"))
        },
        RouteCase("DELETE", "/api/repos/nest/configuration/mcp-servers/db", response: "") {
            try await $0.deleteRepoMCPServer("nest", "db")
        },
        RouteCase(
            "POST", "/api/repos/nest/configuration/skills",
            body: #"{"description":"","name":"deploy"}"#, response: ""
        ) { try await $0.createRepoSkill("nest", name: "deploy", description: "") },
        RouteCase(
            "GET", "/api/configuration/codex/plugins",
            response: #"{"plugins": [], "marketplaces": []}"#
        ) { _ = try await $0.codexPlugins(query: " ") },
        RouteCase(
            "GET", "/api/configuration/codex/plugins?query=fig",
            response: """
                {"plugins": [{"id": "figma@openai", "name": "figma", "marketplace": "openai",
                  "description": null, "version": "1.0", "installed": false, "enabled": false}],
                 "marketplaces": [{"name": "openai", "path": "/p"}]}
                """
        ) {
            let plugins = try await $0.codexPlugins(query: "fig ")
            #expect(plugins.map(\.id) == ["figma@openai"])
        },
        RouteCase("POST", "/api/configuration/codex/plugins/figma@openai/install", response: "") {
            try await $0.installCodexPlugin("figma@openai")
        },
        RouteCase(
            "POST", "/api/configuration/codex/plugins/figma@openai/uninstall", response: ""
        ) { try await $0.uninstallCodexPlugin("figma@openai") },
        RouteCase("GET", "/api/configuration/codex/marketplaces", response: "[]") {
            _ = try await $0.codexMarketplaces()
        },
        RouteCase(
            "POST", "/api/configuration/codex/marketplaces", body: #"{"source":"a/b"}"#,
            response: ""
        ) { try await $0.addCodexMarketplace(source: "a/b") },
        RouteCase("DELETE", "/api/configuration/codex/marketplaces/openai", response: "") {
            try await $0.removeCodexMarketplace("openai")
        },
        RouteCase(
            "POST", "/api/clients/visibility", body: #"{"client":"mac","visible":true}"#,
            response: ""
        ) { try await $0.reportVisibility(true, client: "mac") },
        RouteCase(
            "POST", "/api/pairing/codes",
            response: #"{"code": "4F7K-9QX2", "expires_at": "2026-10-06T09:05:00Z"}"#
        ) { _ = try await $0.createPairingCode() },
        RouteCase("GET", "/api/devices", response: Fixture.text("devices")) {
            _ = try await $0.devices()
        },
        RouteCase("DELETE", "/api/devices/dev-phone", response: "") {
            try await $0.revokeDevice("dev-phone")
        },
        RouteCase("GET", "/api/health", response: #"{"status": "ok", "version": "1"}"#) {
            _ = try await $0.health()
        },
        RouteCase("POST", "/api/service/restart", response: #"{"restarting": true}"#) {
            try await $0.restartService()
        },
        RouteCase("GET", "/api/updates", response: updatesJSON) {
            _ = try await $0.updates()
        },
        RouteCase("POST", "/api/updates/check", response: updatesJSON) {
            _ = try await $0.checkUpdates()
        },
        RouteCase("POST", "/api/updates/relaunch", response: #"{"restarting": true}"#) {
            try await $0.relaunchUpdate()
        },
        RouteCase("POST", "/api/updates/undo", response: #"{"restarting": true}"#) {
            try await $0.undoUpdate()
        },
        RouteCase("POST", "/api/updates/dismiss", response: updatesJSON) {
            _ = try await $0.dismissUpdateNotice()
        },
        RouteCase(
            "POST", "/api/pairing/redeem", body: #"{"code":"K7QMR4XP","device_name":"Air"}"#,
            response: """
                {"device": {"id": "d", "name": "Air", "is_local": false,
                  "created_at": "2026-10-21T18:00:00Z"}, "token": "t"}
                """
        ) { _ = try await $0.redeemPairing(code: "K7QMR4XP", deviceName: "Air") },
        // B175: release notes.
        RouteCase(
            "GET", "/api/release-notes", response: #"{"releases": [], "after_update": null}"#
        ) { _ = try await $0.releaseNotes() },
        RouteCase(
            "POST", "/api/release-notes/seen", body: #"{"place":"note","version":"0.3.0"}"#,
            response: #"{"releases": [], "after_update": null}"#
        ) { _ = try await $0.markReleaseNotesSeen("0.3.0", place: .note) },
        // B115: Settings > Performance.
        RouteCase("GET", "/api/perf", response: Fixture.text("perf")) { _ = try await $0.perf() },
        RouteCase(
            "POST", "/api/perf/runs", body: #"{"sections":["load"]}"#,
            response: Fixture.text("perf")
        ) { _ = try await $0.runPerf(sections: ["load"]) },
        RouteCase(
            "POST", "/api/perf/client", body: #"{"metrics":{"layout_ms":812},"section":"mac"}"#,
            response: Fixture.text("perf")
        ) { _ = try await $0.recordPerf(section: "mac", metrics: ["layout_ms": 812]) },
        RouteCase("POST", "/api/perf/clear", response: Fixture.text("perf")) {
            _ = try await $0.clearPerf()
        },
        RouteCase("GET", "/api/repos/todo-ui/commands", response: commandsJSON) {
            _ = try await $0.repoCommands("todo-ui")
        },
        RouteCase("GET", "/api/sessions/s1/commands", response: commandsJSON) {
            _ = try await $0.sessionCommands("s1")
        },
        RouteCase("GET", "/api/sessions/s1/files?q=src/a%20b", response: #"{"files": []}"#) {
            _ = try await $0.sessionFiles("s1", query: "src/a b")
        },
        RouteCase("DELETE", "/api/sessions/s1/queue/q9", response: "") {
            try await $0.cancelQueued("s1", queuedID: "q9")
        },
        RouteCase(
            "POST", "/api/approvals/ap1/resolve",
            body: #"{"always":false,"decision":"approve","dismiss":false,"mode":"acceptEdits"}"#,
            response: approvalJSON
        ) { _ = try await $0.resolveApproval("ap1", .approvePlan()) },
        RouteCase(
            "POST", "/api/approvals/ap1/resolve",
            body: #"{"always":false,"decision":"approve","dismiss":false,"mode":"auto"}"#,
            response: approvalJSON
        ) { _ = try await $0.resolveApproval("ap1", .approvePlan(mode: .auto)) },
        RouteCase("DELETE", "/api/repos/todo-ui", response: "") {
            try await $0.removeRepo("todo-ui", purgeSessions: false)
        },
        RouteCase("DELETE", "/api/repos/todo-ui?purge_sessions=true", response: "") {
            try await $0.removeRepo("todo-ui", purgeSessions: true)
        },
        RouteCase("PATCH", "/api/repos/todo-ui", body: #"{"default":null}"#, response: repoJSON) {
            _ = try await $0.updateRepo(
                "todo-ui",
                RepoPatch(from: WorktreeConfig(isDefault: true), to: WorktreeConfig()))
        },
        RouteCase(
            "PATCH", "/api/repos/todo-ui", body: #"{"default":false,"link":[".env"]}"#,
            response: repoJSON
        ) {
            _ = try await $0.updateRepo(
                "todo-ui",
                RepoPatch(
                    from: WorktreeConfig(setup: ["npm ci"]),
                    to: WorktreeConfig(isDefault: false, link: [".env"], setup: ["npm ci"])))
        },
        RouteCase("PATCH", "/api/repos/todo-ui", body: #"{"setup":[]}"#, response: repoJSON) {
            _ = try await $0.updateRepo(
                "todo-ui",
                RepoPatch(from: WorktreeConfig(setup: ["npm ci"]), to: WorktreeConfig()))
        },
        RouteCase(
            "PATCH", "/api/repos/todo-ui", body: ##"{"icon":"dragonfly","icon_color":"#3DDC84"}"##,
            response: repoJSON
        ) {
            _ = try await $0.updateRepo(
                "todo-ui",
                RepoPatch(
                    from: ProjectIcon(), to: ProjectIcon(mascot: .dragonfly, color: "#3DDC84")))
        },
        RouteCase("PATCH", "/api/repos/todo-ui", body: #"{"icon":null}"#, response: repoJSON) {
            _ = try await $0.updateRepo(
                "todo-ui",
                RepoPatch(
                    from: ProjectIcon(mascot: .moth, color: "#3DDC84"),
                    to: ProjectIcon(color: "#3DDC84")))
        },
        RouteCase("PATCH", "/api/repos/todo-ui", body: #"{"icon_color":null}"#, response: repoJSON)
        {
            _ = try await $0.updateRepo(
                "todo-ui",
                RepoPatch(from: ProjectIcon(color: "#3DDC84"), to: ProjectIcon()))
        },
        // B141: only the choices that changed; null follows the default again.
        RouteCase(
            "PATCH", "/api/repos/todo-ui", body: #"{"folder":null,"submodules":false}"#,
            response: repoJSON
        ) {
            _ = try await $0.updateRepo(
                "todo-ui",
                RepoPatch(
                    from: WorktreeConfig(folder: "~/wt", branchPrefix: "gp-"),
                    to: WorktreeConfig(branchPrefix: "gp-", submodules: false)))
        },
        RouteCase(
            "PATCH", "/api/repos/todo-ui", body: #"{"branch_prefix":null,"clean_merged":null}"#,
            response: repoJSON
        ) {
            _ = try await $0.updateRepo(
                "todo-ui",
                RepoPatch(
                    from: WorktreeConfig(branchPrefix: "gp-", cleanMerged: true),
                    to: WorktreeConfig()))
        },
        RouteCase("GET", "/api/repos/todo-ui/link-suggestions", response: #"[".env"]"#) {
            _ = try await $0.linkSuggestions("todo-ui")
        },
        RouteCase(
            "PUT", "/api/repos/order", body: #"{"order":["map-viewer","todo-ui"]}"#,
            response: Fixture.text("repos")
        ) { _ = try await $0.reorderRepos(["map-viewer", "todo-ui"]) },
        RouteCase(
            "GET", "/api/sessions/s1/rewind?message=42&restore=code",
            response:
                #"{"can_rewind": true, "files_changed": ["a"], "insertions": 1, "deletions": 0}"#
        ) { _ = try await $0.rewindPreview("s1", message: 42, restore: .code) },
        RouteCase(
            "POST", "/api/sessions/s1/rewind", body: #"{"message":42,"restore":"both"}"#,
            response: #"{"can_rewind": true, "restore": "both", "text": "t", "attachments": []}"#
        ) { _ = try await $0.rewind("s1", message: 42, restore: .both) },
        RouteCase(
            "POST", "/api/sessions/s1/shell", body: #"{"command":"ls"}"#,
            response:
                #"{"command": "ls", "exit_code": 0, "output": "a", "truncated": false, "timed_out": false, "context": "c"}"#
        ) { _ = try await $0.runShell("s1", command: "ls") },
        RouteCase(
            "POST", "/api/sessions/s1/memory", body: #"{"scope":"user","text":"x"}"#,
            response: #"{"path": "/h/CLAUDE.md", "scope": "user", "line": "- x"}"#
        ) { _ = try await $0.saveMemory("s1", text: "x", scope: .user) },
        RouteCase("GET", "/api/attachments/img1", response: "png") {
            let data = try await $0.attachmentData("img1")
            #expect(data == Data("png".utf8))
        },
        RouteCase("POST", "/api/sessions/s1/queue/q9/send-now", response: "") {
            try await $0.sendQueuedNow("s1", queuedID: "q9")
        },
        RouteCase(
            "POST", "/api/sessions/s1/fork", body: #"{"message":42}"#,
            response: #"{"session": \#(sessionJSON), "text": "t", "attachments": []}"#
        ) { _ = try await $0.fork("s1", message: 42) },
        RouteCase("POST", "/api/sessions/s1/ci-feedback", response: "") {
            try await $0.ciFeedback("s1")
        },
        RouteCase("GET", "/api/repos/nest/issues", response: Fixture.text("issues")) {
            _ = try await $0.issues(repo: "nest", refresh: false, show: nil)
        },
        RouteCase("GET", "/api/repos/nest/issues?refresh=true", response: Fixture.text("issues")) {
            _ = try await $0.issues(repo: "nest", refresh: true, show: nil)
        },
        RouteCase(
            "GET", "/api/repos/nest/issues?refresh=true&show=mine",
            response: Fixture.text("issues")
        ) { _ = try await $0.issues(repo: "nest", refresh: true, show: .mine) },
        RouteCase("GET", "/api/repos/nest/issues?show=all", response: Fixture.text("issues")) {
            _ = try await $0.issues(repo: "nest", refresh: false, show: .all)
        },
        RouteCase(
            "POST", "/api/sessions",
            body: #"{"attachment_ids":[],"issue":118,"prompt":"","repo":"nest"}"#,
            response: sessionJSON
        ) {
            _ = try await $0.createSession(
                CreateSessionRequest(repo: "nest", prompt: "", issue: 118))
        },
        RouteCase("POST", "/api/sessions/s1/pr/review-feedback", response: "") {
            try await $0.reviewFeedback("s1", ids: nil)
        },
        RouteCase(
            "POST", "/api/sessions/s1/pr/review-feedback", body: #"{"ids":["t1:c2"]}"#,
            response: ""
        ) { try await $0.reviewFeedback("s1", ids: ["t1:c2"]) },
        RouteCase(
            "PATCH", "/api/sessions/s1/pr/review", body: #"{"auto_send":true}"#,
            response: sessionJSON
        ) { _ = try await $0.setReviewAutoSend("s1", true) },
        RouteCase(
            "PATCH", "/api/sessions/s1/pr/auto-merge", body: #"{"enabled":false}"#,
            response: sessionJSON
        ) { _ = try await $0.setAutoMerge("s1", enabled: false) },
        RouteCase("POST", "/api/sessions/s1/restack", response: sessionJSON) {
            _ = try await $0.restack("s1")
        },
        RouteCase("POST", "/api/sessions/s1/pr/guide", response: sessionJSON) {
            _ = try await $0.writeReviewGuide("s1")
        },
        RouteCase("POST", "/api/sessions/s1/pr/guide/post", response: sessionJSON) {
            _ = try await $0.postReviewGuide("s1")
        },
        RouteCase("GET", "/api/sessions/s1/run", response: runStatusJSON) {
            _ = try await $0.runStatus("s1")
        },
        RouteCase("POST", "/api/sessions/s1/run/start", response: runStatusJSON) {
            _ = try await $0.startRun("s1")
        },
        RouteCase("POST", "/api/sessions/s1/run/stop", response: runStatusJSON) {
            _ = try await $0.stopRun("s1")
        },
        RouteCase("POST", "/api/sessions/s1/run/restart", response: runStatusJSON) {
            _ = try await $0.restartRun("s1")
        },
        RouteCase(
            "GET", "/api/sessions/s1/run/output", response: #"{"folder": "/repo", "text": "ok\n"}"#
        ) { _ = try await $0.runOutput("s1") },
        RouteCase(
            "POST", "/api/sessions/s1/approve",
            body:
                #"{"commit_message":"M","confirm_remote_url":"git@x:me/r.git","open_pr":true,"push":true}"#,
            response: sessionJSON
        ) {
            _ = try await $0.approve(
                "s1", ApproveRequest(commitMessage: "M", confirmRemoteURL: "git@x:me/r.git"))
        },
        RouteCase(
            "POST", "/api/approvals/ap1/resolve",
            body:
                #"{"always":false,"decision":"keep_planning","dismiss":false,"message":"Smaller"}"#,
            response: approvalJSON
        ) { _ = try await $0.resolveApproval("ap1", .keepPlanning(note: "  Smaller\n")) },
        RouteCase(
            "POST", "/api/approvals/ap1/resolve",
            body: #"{"always":false,"decision":"keep_planning","dismiss":false}"#,
            response: approvalJSON
        ) { _ = try await $0.resolveApproval("ap1", .keepPlanning(note: "  ")) },
        RouteCase("GET", "/api/artifacts", response: "[\(artifactJSON)]") {
            _ = try await $0.artifacts(repo: nil, sessionID: nil, pixieID: nil)
        },
        RouteCase("GET", "/api/artifacts?repo=todo-ui&session_id=s1&pixie_id=p1", response: "[]") {
            _ = try await $0.artifacts(repo: "todo-ui", sessionID: "s1", pixieID: "p1")
        },
        RouteCase(
            "GET", "/api/artifacts/unseen",
            response: #"{"unseen": 3, "unseen_by_repo": {"todo-ui": 2, "web": 1}}"#
        ) {
            let unseen = try await $0.unseenArtifacts()
            #expect(unseen == ["todo-ui": 2, "web": 1])
        },
        RouteCase("GET", "/api/artifacts/a1", response: detailJSON) {
            let detail = try await $0.artifact("a1")
            #expect(detail.versions.map(\.version) == [1, 2])
        },
        RouteCase("GET", "/api/artifacts/a1/versions/2", response: contentJSON) {
            let content = try await $0.artifactContent("a1", version: 2)
            #expect(content.content == "<p>Hi</p>")
        },
        RouteCase("POST", "/api/artifacts/a1/seen", response: artifactJSON) {
            let seen = try await $0.markArtifactSeen("a1")
            #expect(seen.id == "a1")
        },
        RouteCase("DELETE", "/api/artifacts/a1", response: "") {
            try await $0.deleteArtifact("a1")
        },
        RouteCase(
            "GET", "/api/artifacts/a1/storage", response: #"{"items": {"a": "1"}, "size": 2}"#
        ) {
            let storage = try await $0.artifactStorage("a1")
            #expect(storage == ArtifactStorage(items: ["a": "1"], size: 2))
        },
        RouteCase(
            "POST", "/api/artifacts/a1/storage", body: #"{"remove":["b"],"set":{"a":"1"}}"#,
            response: #"{"size": 2}"#
        ) {
            let size = try await $0.writeArtifactStorage("a1", set: ["a": "1"], remove: ["b"])
            #expect(size == 2)
        },
        RouteCase(
            "POST", "/api/artifacts/a1/ask", body: #"{"prompt":"Hi","system":"Brief"}"#,
            response: #"{"text": "Hello", "remaining": 4}"#
        ) {
            let answer = try await $0.askArtifact("a1", prompt: "Hi", system: "Brief")
            #expect(answer == ArtifactAnswer(text: "Hello", remaining: 4, limit: 20))
        },
        RouteCase(
            "POST", "/api/artifacts/a1/ask", body: #"{"prompt":"Hi"}"#,
            response: #"{"text": "", "remaining": 0}"#
        ) {
            _ = try await $0.askArtifact("a1", prompt: "Hi", system: nil)
        },
        RouteCase(
            "GET", "/api/artifacts/a1/ask",
            response:
                #"{"used": 1, "limit": 20, "remaining": 19, "resets_at": null, "enabled": false}"#
        ) {
            let status = try await $0.askStatus("a1")
            #expect(!status.enabled)
            #expect(status.used == 1)
        },
        RouteCase("DELETE", "/api/artifacts/a1/storage", response: "") {
            try await $0.clearArtifactStorage("a1")
        },
        RouteCase(
            "POST", "/api/artifacts/a1/versions", body: ##"{"base_version":2,"content":"# Plan"}"##,
            response: """
                {"version": 3, "title": "Plan", "size": 6, "author": "user",
                 "created_at": "2026-10-17T09:50:00+00:00"}
                """
        ) {
            let saved = try await $0.saveArtifactVersion("a1", content: "# Plan", baseVersion: 2)
            #expect(saved.version == 3)
            #expect(saved.author == .user)
        },
    ]

    static let artifactJSON = Fixture.artifactJSON()
    static let detailJSON =
        String(artifactJSON.dropLast())
            + """
            , "versions": [
              {"version": 1, "title": "Options", "size": 1834, "created_at": "2026-10-17T09:30:00+00:00"},
              {"version": 2, "title": "Options compared", "size": 2210, "created_at": "2026-10-17T09:41:00+00:00"}]}
            """
    static let contentJSON = """
        {"artifact_id": "a1", "version": 2, "kind": "html", "title": "Options compared",
         "content": "<p>Hi</p>", "page": "<!doctype html><p>Hi</p>", "size": 9,
         "created_at": "2026-10-17T09:41:00+00:00"}
        """

    static let commandsJSON = """
        {"source": "session", "commands": [{"name": "compact", "description": "Compact",
         "argument_hint": "<instructions>"}], "agents": [{"name": "Explore", "description": null}],
         "updated_at": "2026-10-07T01:00:00Z"}
        """
}

@Suite struct APIClientTests {
    let transport = FakeTransport()
    var client: APIClient { APIClient(token: "tok-123", transport: transport) }

    @Test func aLongPlansPathsAreAllAskedFor() async throws {
        transport.reply(200, #"{"places":{}}"#)
        transport.reply(
            200,
            #"{"places":{"p500":{"path":"/w/p500","opens":"viewer","folder":false,"reveal":true}}}"#
        )

        let found = try await client.places("s1", paths: (0...500).map { "p\($0)" })

        #expect(transport.requests.count == 2)
        #expect(transport.last.bodyText == #"{"paths":["p500"]}"#)
        #expect(found.keys.sorted() == ["p500"])
    }

    @Test(arguments: RouteCase.all)
    func sendsTheRouteAndReadsItsResponse(route: RouteCase) async throws {
        transport.reply(200, route.response)

        try await route.call(client)

        let request = transport.last
        #expect(request.httpMethod == route.method)
        #expect(request.url?.host() == "127.0.0.1")
        #expect(request.url?.port == 8765)
        #expect(request.target == route.target)
        #expect(request.bodyText == route.body)
        #expect(request.value(forHTTPHeaderField: "Authorization") == "Bearer tok-123")
        #expect(request.value(forHTTPHeaderField: "Accept") == "application/json")
        let contentType = request.value(forHTTPHeaderField: "Content-Type")
        #expect(contentType == (route.body == nil ? nil : "application/json"))
    }

    /// B131: a dead remote holds the fetch for two minutes, past URLSession's 60 seconds.
    @Test func aReloadOutlastsTheDaemonsFetchLimit() async throws {
        transport.reply(200, #"{"remotes": []}"#)
        _ = try await client.refreshRemotes("todo-ui")
        #expect(transport.last.timeoutInterval == 150)
    }

    @Test func readsResponseValues() async throws {
        transport.reply(fixture: "sessions")
        let sessions = try await client.sessions(repo: nil, archived: false)
        #expect(sessions.map(\.title) == ["Validate contact form with zod", "Dark mode contrast"])

        transport.reply(200, #"{"launcher": "/tmp/x.command", "warning": "still running"}"#)
        #expect(try await client.openInClaudeCode("s1").warning == "still running")
    }

    /// Pairing and the health check have no token yet, so none is sent.
    @Test func withoutATokenNoAuthorizationIsSent() async throws {
        let client = APIClient(token: "", transport: transport)
        transport.reply(200, #"{"status": "ok", "version": "1"}"#)
        _ = try await client.health()
        #expect(transport.last.value(forHTTPHeaderField: "Authorization") == nil)
    }

    @Test func pathComponentsAreEscaped() async throws {
        transport.reply(200, RouteCase.sessionJSON)
        _ = try await client.session("a b/c")
        #expect(transport.last.target == "/api/sessions/a%20b%2Fc")
    }

    @Test func usesTheGivenBaseURL() async throws {
        let remote = APIClient(
            token: "t", baseURL: URL(string: "https://mac.tailnet.ts.net")!, transport: transport)
        transport.reply(200, "[]")
        _ = try await remote.repos()
        #expect(transport.last.url?.absoluteString == "https://mac.tailnet.ts.net/api/repos")
        #expect(remote.baseURL.host() == "mac.tailnet.ts.net")
    }

    @Test func uploadsAttachmentsAsMultipart() async throws {
        transport.reply(
            201,
            #"{"id": "att1", "filename": "shot.png", "media_type": "image/png", "size": 3, "created_at": "2026-10-06T09:00:00Z"}"#
        )

        let attachment = try await client.uploadAttachment(
            filename: "shot.png", mediaType: "image/png", data: Data([1, 2, 3]))

        #expect(attachment.id == "att1")
        #expect(attachment.createdAt != nil)
        let request = transport.last
        #expect(request.target == "/api/attachments")
        #expect(request.httpMethod == "POST")
        let contentType = try #require(request.value(forHTTPHeaderField: "Content-Type"))
        #expect(contentType.hasPrefix("multipart/form-data; boundary=nest-"))
        let boundary = String(contentType.split(separator: "=").last!)
        let expected =
            Data(
                ("--\(boundary)\r\nContent-Disposition: form-data; name=\"file\"; filename=\"shot.png\"\r\n"
                    + "Content-Type: image/png\r\n\r\n").utf8) + Data([1, 2, 3])
            + Data("\r\n--\(boundary)--\r\n".utf8)
        #expect(request.httpBody == expected)
    }

    @Test func multipartFilenamesCannotBreakTheHeader() {
        let form = MultipartForm(
            fieldName: "file", filename: "a\"b\r\nc.txt", mediaType: "text/plain", data: Data(),
            boundary: "B")
        let text = String(decoding: form.body, as: UTF8.self)
        #expect(text.contains("filename=\"abc.txt\""))
        #expect(form.contentType == "multipart/form-data; boundary=B")
    }
}

@Suite struct AttachmentFileTests {
    func file(size: Int, named name: String = UUID().uuidString) throws -> URL {
        let url = FileManager.default.temporaryDirectory.appending(path: name)
        FileManager.default.createFile(atPath: url.path, contents: nil)
        let handle = try FileHandle(forWritingTo: url)
        try handle.truncate(atOffset: UInt64(size))
        try handle.close()
        return url
    }

    @Test func readsAFileUpToTheDaemonsLimit() async throws {
        let small = try file(size: 3)
        defer { try? FileManager.default.removeItem(at: small) }
        #expect(try await AttachmentFile.read(small) == Data([0, 0, 0]))

        let largest = try file(size: 8)
        defer { try? FileManager.default.removeItem(at: largest) }
        #expect(try await AttachmentFile.read(largest, limit: 8).count == 8)
    }

    @Test func refusesALargerFileBeforeReadingIt() async throws {
        let large = try file(size: 9)
        defer { try? FileManager.default.removeItem(at: large) }
        await #expect(throws: AttachmentFileError.tooLarge) {
            _ = try await AttachmentFile.read(large, limit: 8)
        }
        #expect(
            AttachmentFileError.tooLarge.localizedDescription
                == "attachments larger than 500 MB are not accepted")
    }

    /// A file that grows after its size was checked is still cut off at the limit: the
    /// read itself stops one byte past it and refuses (audit M-8).
    @Test func aFileThatGrewAfterTheCheckIsRefusedAfterReading() throws {
        let large = try file(size: 9)
        defer { try? FileManager.default.removeItem(at: large) }
        #expect(throws: AttachmentFileError.tooLarge) {
            _ = try AttachmentFile.readCapped(large, limit: 8)
        }
        let largest = try file(size: 8)
        defer { try? FileManager.default.removeItem(at: largest) }
        #expect(try AttachmentFile.readCapped(largest, limit: 8).count == 8)
    }

    @Test func anEmptyFileReadsEmpty() async throws {
        let empty = try file(size: 0)
        defer { try? FileManager.default.removeItem(at: empty) }
        #expect(try await AttachmentFile.read(empty).isEmpty)
    }

    @Test func aMissingFileFails() async {
        await #expect(throws: (any Error).self) {
            _ = try await AttachmentFile.read(URL(fileURLWithPath: "/no/such/file"))
        }
    }

    /// Folders and packages (an `.rtfd`, an app) are not files to attach; they say so
    /// rather than failing with a generic error (audit BUG-78).
    @Test func foldersAndPackagesAreRefusedClearly() async throws {
        let package = FileManager.default.temporaryDirectory.appending(path: "\(UUID()).rtfd")
        try FileManager.default.createDirectory(at: package, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: package) }
        for folder in [package, FileManager.default.temporaryDirectory] {
            await #expect(throws: AttachmentFileError.notAFile) {
                _ = try await AttachmentFile.read(folder)
            }
        }
        #expect(
            AttachmentFileError.notAFile.localizedDescription
                == "only files can be attached, not folders or packages")
    }

    /// A link is read as the file it points to, size check included (audit BUG-78).
    @Test func aLinkIsCheckedAsItsTarget() async throws {
        let large = try file(size: 9)
        let small = try file(size: 2)
        let links = [large, small].map { _ in
            FileManager.default.temporaryDirectory.appending(path: "\(UUID()).link")
        }
        try FileManager.default.createSymbolicLink(at: links[0], withDestinationURL: large)
        try FileManager.default.createSymbolicLink(at: links[1], withDestinationURL: small)
        defer {
            for url in [large, small] + links { try? FileManager.default.removeItem(at: url) }
        }
        await #expect(throws: AttachmentFileError.tooLarge) {
            _ = try await AttachmentFile.read(links[0], limit: 8)
        }
        #expect(try await AttachmentFile.read(links[1], limit: 8) == Data([0, 0]))
    }

    @Test func uploadsWithTheFilesNameAndType() async throws {
        let api = FakeAPI()
        let text = try file(size: 3, named: "\(UUID()).txt")
        let other = try file(size: 1, named: "\(UUID()).zzunknown")
        defer {
            try? FileManager.default.removeItem(at: text)
            try? FileManager.default.removeItem(at: other)
        }
        let uploaded = try await AttachmentFile.upload(text, with: api)
        #expect(uploaded.filename == text.lastPathComponent)
        #expect(uploaded.mediaType == "text/plain")
        #expect(uploaded.size == 3)
        let unknown = try await AttachmentFile.upload(other, with: api)
        #expect(unknown.mediaType == "application/octet-stream")
    }
}

@Suite struct APIErrorTests {
    let transport = FakeTransport()
    var client: APIClient { APIClient(token: "t", transport: transport) }

    func failure(_ status: Int, _ body: String, headers: [String: String] = [:]) async -> APIError?
    {
        transport.reply(status, body, headers: headers)
        do {
            _ = try await client.repos()
            return nil
        } catch {
            return error as? APIError
        }
    }

    @Test func mapsStatusCodesWithTheDaemonsDetail() async {
        #expect(
            await failure(401, #"{"detail": "not authenticated"}"#)
                == .unauthorized("not authenticated"))
        #expect(
            await failure(404, #"{"detail": "unknown session"}"#) == .notFound("unknown session"))
        #expect(await failure(409, #"{"detail": "busy"}"#) == .conflict("busy"))
        #expect(
            await failure(
                409, #"{"detail": "changed", "code": "stale_file", "text": "t", "hash": "h"}"#)
                == .staleFile(text: "t", hash: "h"))
        #expect(
            await failure(409, #"{"detail": "changed", "code": "stale_file"}"#)
                == .conflict("changed"))
        #expect(
            await failure(
                409, #"{"detail": "Close it there first.", "code": "open_in_claude_code"}"#)
                == .openInClaudeCode("Close it there first."))
        #expect(
            await failure(409, #"{"detail": "Too late", "code": "message_taken"}"#)
                == .messageTaken("Too late"))
        #expect(
            await failure(409, #"{"detail": "Run codex login.", "code": "codex_not_signed_in"}"#)
                == .notSignedIn("Run codex login."))
        #expect(
            await failure(
                409,
                #"{"detail": "A Codex chat cannot be forked.", "code": "unsupported_feature", "provider": "codex", "feature": "fork"}"#
            ) == .unsupportedFeature("A Codex chat cannot be forked.", feature: .fork))
        // Without the daemon's words, the feature says it; an unknown one reads as unknown.
        #expect(
            await failure(
                409,
                #"{"code": "unsupported_feature", "provider": "codex", "feature": "stop_task"}"#)
                == .unsupportedFeature(
                    "A Codex chat cannot stop a single task.", feature: .stopTask))
        #expect(
            await failure(409, #"{"code": "unsupported_feature", "feature": "teleport"}"#)
                == .unsupportedFeature("This chat cannot do that.", feature: .unknown))
        #expect(APIError.messageTaken("Too late").isConflict)
        #expect(APIError.messageTaken("Too late").message == "Too late")
        #expect(
            await failure(409, #"{"detail": "other", "code": "something_else"}"#)
                == .conflict("other"))
        #expect(
            await failure(409, #"{"detail": "The branch moved.", "code": "head_changed"}"#)
                == .approveRefused("The branch moved.", reason: .headChanged))
        #expect(
            await failure(409, #"{"detail": "Wait for it.", "code": "background_running"}"#)
                == .approveRefused("Wait for it.", reason: .backgroundRunning))
        for code in [
            "nested_repository", "unsafe_branch", "unsafe_repo_config", "index_flags",
            "lfs_unsupported", "review_changed",
        ] {
            let error = await failure(409, #"{"detail": "No.", "code": "\#(code)"}"#)
            #expect(error == .approveRefused("No.", reason: ApproveRefusal(rawValue: code)!))
            #expect(error?.pushRemote == nil)
        }
        // A push address to confirm comes with where origin pushes now (I-008).
        let changed = await failure(
            409,
            #"{"detail": "Moved.", "code": "remote_changed", "remote_urls": ["git@new:r.git"], "confirmed_url": "git@old:r.git"}"#
        )
        let moved = PushRemote(urls: ["git@new:r.git"], confirmedURL: "git@old:r.git")
        #expect(changed == .approveRefused("Moved.", reason: .remoteChanged, remote: moved))
        #expect(changed?.pushRemote?.target == "git@new:r.git")
        let unconfirmed = await failure(
            409,
            #"{"detail": "Confirm.", "code": "remote_not_confirmed", "remote_urls": ["a", "b"], "confirmed_url": null}"#
        )
        #expect(unconfirmed?.pushRemote == PushRemote(urls: ["a", "b"]))
        #expect(unconfirmed?.pushRemote?.target == nil)
        let bare = await failure(409, #"{"detail": "None.", "code": "remote_not_confirmed"}"#)
        #expect(bare?.pushRemote == PushRemote(urls: []))
        #expect(APIError.notFound("x").pushRemote == nil)
        #expect(
            await failure(400, #"{"detail": "invalid or expired pairing code"}"#)
                == .invalidInput("invalid or expired pairing code"))
        #expect(await failure(413, #"{"detail": "too large"}"#) == .payloadTooLarge("too large"))
        #expect(
            await failure(424, #"{"detail": "VS Code is not installed"}"#)
                == .appNotInstalled("VS Code is not installed"))
        #expect(await failure(502, #"{"detail": "open failed"}"#) == .badGateway("open failed"))
        #expect(await failure(500, #"{"detail": "boom"}"#) == .server(status: 500, detail: "boom"))
    }

    @Test func gitFailuresCarryStepAndStderr() async {
        let error = await failure(
            502, #"{"detail": "git push failed: denied", "step": "push", "stderr": "denied\n"}"#)
        #expect(error == .gitFailed("git push failed: denied", step: "push", stderr: "denied\n"))
        let bare = await failure(502, #"{"detail": "git commit failed", "step": "commit"}"#)
        #expect(bare == .gitFailed("git commit failed", step: "commit", stderr: ""))
    }

    @Test func validationErrorsJoinTheirMessages() async {
        let error = await failure(
            422,
            #"{"detail": [{"loc": ["body", "prompt"], "msg": "Field required"}, {"loc": ["body"], "msg": "Extra inputs are not permitted"}]}"#
        )
        #expect(error == .invalidInput("Field required; Extra inputs are not permitted"))
    }

    @Test func rateLimitsReadRetryAfter() async {
        let error = await failure(
            429, #"{"detail": "too many failed pairing attempts"}"#, headers: ["retry-after": "60"])
        #expect(error == .rateLimited("too many failed pairing attempts", retryAfter: 60))
        #expect(await failure(429, "{}") == .rateLimited("client error", retryAfter: nil))
        // Without the header, the body's retry_after (the usage refresh sends both).
        #expect(
            await failure(429, #"{"detail": "too soon", "retry_after": 12}"#)
                == .rateLimited("too soon", retryAfter: 12))
    }

    @Test func bodiesWithoutDetailFallBackToTheStatusText() async {
        #expect(
            await failure(503, "<html>down</html>")
                == .server(status: 503, detail: "service unavailable"))
        #expect(await failure(404, #"{"detail": []}"#) == .notFound("not found"))
    }

    @Test func unreachableDaemonIsATransportError() async {
        transport.fail(.cannotConnectToHost)
        await #expect(throws: APIError.self) { _ = try await client.repos() }
    }

    @Test func unreadableResponsesAreDecodingErrors() async {
        transport.reply(200, #"{"status": 1}"#)
        do {
            _ = try await client.repos()
            Issue.record("expected a decoding error")
        } catch let error as APIError {
            guard case .decoding = error else {
                Issue.record("got \(error)")
                return
            }
        } catch {
            Issue.record("got \(error)")
        }
    }

    @Test func everyErrorHasAMessage() {
        let errors: [APIError] = [
            .unauthorized("a"), .notFound("a"), .conflict("a"),
            .openInClaudeCode("a"), .invalidInput("a"),
            .payloadTooLarge("a"), .rateLimited("a", retryAfter: nil), .appNotInstalled("a"),
            .gitFailed("a", step: "s", stderr: ""), .badGateway("a"),
            .server(status: 500, detail: "a"),
            .transport("a"), .decoding("a"), .approveRefused("a", reason: .headChanged),
            .notSignedIn("a"), .unsupportedFeature("a", feature: .rewind),
        ]
        #expect(errors.map(\.message) == Array(repeating: "a", count: errors.count))
        #expect(
            APIError.staleFile(text: "t", hash: "h").message
                == "The file changed since you opened it.")
    }

    /// Every 409 means the chat changed since the app last read it.
    @Test func conflictsAreTold() {
        let conflicts: [APIError] = [
            .conflict("a"), .openInClaudeCode("a"),
            .approveRefused("a", reason: .headChanged),
        ]
        #expect(conflicts.allSatisfy { $0.isConflict })
        #expect(!APIError.server(status: 500, detail: "a").isConflict)
        #expect(!APIError.gitFailed("a", step: "push", stderr: "").isConflict)
    }

    @Test func aMovedBranchSaysWhatToDo() {
        #expect(
            ApproveRefusal.headChanged.hint
                == "The branch moved since you looked. Check the changes again."
        )
        #expect(
            ApproveRefusal.reviewChanged.hint
                == "The changes were read again. Check them before approving.")
        #expect(ApproveRefusal.backgroundRunning.hint == nil)
        #expect(ApproveRefusal.indexFlags.hint == nil)
        #expect(ApproveRefusal.lfsUnsupported.hint == nil)
    }
}
