import Foundation
import Testing

@testable import NestKit

@Suite struct EventDecodingTests {
    /// B96: a project's branches or worktrees changed; its name comes along.
    @Test func decodesBranchesChanged() {
        let event = Fixture.event(
            EventType.repoBranchesChanged, #"{"name": "todo-ui"}"#, id: nil, session: nil)
        #expect(event.body == .branchesChanged(repo: "todo-ui"))
        #expect(Fixture.event(EventType.repoBranchesChanged, #"{"name": 3}"#).body == .other)
    }

    /// B177.8.4: the payload is read once, straight from the event's JSON. Going through
    /// `JSONValue` made every number a Double, which cannot hold this one.
    @Test func payloadsAreReadWithoutAnotherRoundTrip() {
        let event = Fixture.event(
            EventType.sessionResult,
            #"{"subtype": "success", "is_error": false, "duration_ms": 9007199254740993, "num_turns": 1, "errors": []}"#
        )
        guard case .result(let turn) = event.body else {
            Issue.record("read as \(event.body)")
            return
        }
        #expect(turn.durationMS == 9_007_199_254_740_993)
    }

    @Test func onlyAnEventWithoutAPayloadIsNoEvent() {
        let head = #"{"id": 1, "type": "session.state", "ts": "2026-10-06T09:00:00Z""#
        #expect(throws: DecodingError.self) {
            try NestJSON.decoder.decode(Event.self, from: Data("\(head)}".utf8))
        }
        #expect(Fixture.event(EventType.sessionState, "null").body == .other)
        #expect(Fixture.event(EventType.sessionState, "[1]").body == .other)
        #expect(Fixture.event("later.kind", "null").body == .other)
        // Fields left out read as null, and a wrong flag as off.
        #expect(
            Fixture.event(EventType.sessionState, #"{"state": "idle"}"#).body
                == .sessionState(.idle, error: nil))
        #expect(
            Fixture.event(EventType.sessionThinking, #"{"active": "yes"}"#).body
                == .thinking(active: false))
    }

    @Test func decodesAPersistedSessionHistory() {
        let events = Fixture.events
        #expect(events.map(\.id) == Array(10...21))
        #expect(events.allSatisfy { $0.sessionID == "5b8f3c2a9d1e4f60a7b8c9d0e1f2a3b4" })
        #expect(events[0].ts == Date(timeIntervalSince1970: 1_791_277_950.5))
    }

    @Test func typedBodiesOfTheHistory() throws {
        let bodies = Fixture.events.map(\.body)

        guard case .sessionCreated(let session) = bodies[0] else { throw Unexpected(bodies[0]) }
        #expect(session.title == "Validate contact form with zod")
        #expect(bodies[1] == .sessionState(.starting, error: nil))
        guard case .userMessage(let message) = bodies[2] else { throw Unexpected(bodies[2]) }
        #expect(message.attachments.map(\.mediaType) == ["image/png"])
        #expect(message.attachments[0].createdAt == nil)
        guard case .message(let agentMessage) = bodies[4] else { throw Unexpected(bodies[4]) }
        #expect(
            agentMessage.blocks == [
                .thinking("The route posts JSON.", durationMS: nil),
                .text("I'll read the route first."),
                .toolUse(
                    id: "toolu_01", name: "Read",
                    input: .object(["file_path": .string("app/api/contact/route.ts")])),
            ])
        #expect(agentMessage.parentToolUseID == nil)
        guard case .message(let result) = bodies[5] else { throw Unexpected(bodies[5]) }
        #expect(
            result.blocks == [
                .toolResult(
                    toolUseID: "toolu_01", content: "export async function POST() {}",
                    isError: false)
            ])
        guard case .approvalCreated(let created) = bodies[7] else { throw Unexpected(bodies[7]) }
        #expect(created.kind == .permission)
        guard case .approvalResolved(let resolved) = bodies[8] else { throw Unexpected(bodies[8]) }
        #expect(resolved.status == .resolved)
        guard case .result(let turn) = bodies[10] else { throw Unexpected(bodies[10]) }
        #expect(turn.durationMS == 41_250)
        #expect(turn.numTurns == 6)
        #expect(!turn.isError)
        #expect(turn.subtype == "success")
        #expect(turn.errors.isEmpty)
    }

    /// B59: thinking and subagent text stream, hooks are stored, and results carry no
    /// cost any more (stored ones still have it, and it is ignored).
    @Test func typedBodiesOfTheStreams() throws {
        #expect(
            Fixture.event(
                EventType.sessionThinkingDelta,
                #"{"text": "Let me check", "parent_tool_use_id": null}"#, id: nil
            ).body == .thinkingDelta("Let me check", parent: nil))
        #expect(
            Fixture.event(
                EventType.sessionThinkingDelta, #"{"text": "Hm", "parent_tool_use_id": "t1"}"#,
                id: nil
            ).body == .thinkingDelta("Hm", parent: "t1"))
        #expect(
            Fixture.event(
                EventType.sessionSubagentDelta,
                #"{"text": "Found 3", "parent_tool_use_id": "toolu_01ABC"}"#, id: nil
            ).body == .subagentDelta("Found 3", parent: "toolu_01ABC"))
        let hook = Fixture.event(
            EventType.sessionHook,
            #"{"hook_id": "a1b2", "hook_name": "PostToolUse:Edit", "hook_event": "PostToolUse", "outcome": "success", "exit_code": 0, "system_message": "Formatted 2 files", "output": null}"#,
            id: 820
        ).body
        #expect(
            hook
                == .hook(
                    HookRun(
                        name: "PostToolUse:Edit", event: "PostToolUse", outcome: .success,
                        exitCode: 0, systemMessage: "Formatted 2 files", output: nil)))
        let failed = Fixture.event(
            EventType.sessionHook,
            #"{"hook_id": null, "hook_name": "PreToolUse:Bash", "hook_event": "PreToolUse", "outcome": "error", "exit_code": null, "system_message": null, "output": "Blocked"}"#
        ).body
        #expect(
            failed
                == .hook(
                    HookRun(
                        name: "PreToolUse:Bash", event: "PreToolUse", outcome: .error,
                        exitCode: nil, systemMessage: nil, output: "Blocked")))
        let result = Fixture.event(
            EventType.sessionResult,
            #"{"is_error": false, "subtype": "success", "duration_ms": 41200, "num_turns": 3, "errors": [], "tokens": {"input_tokens": 12}}"#
        ).body
        guard case .result(let turn) = result else { throw Unexpected(result) }
        #expect(turn.durationMS == 41_200)
        #expect(!turn.isError)
    }

    @Test func typedBodiesOfLiveEvents() throws {
        #expect(
            Fixture.event(EventType.sessionDelta, #"{"text": "Hel"}"#, id: nil).body
                == .delta("Hel"))
        #expect(
            Fixture.event(EventType.sessionThinking, #"{"active": true}"#, id: nil).body
                == .thinking(active: true))
        #expect(
            Fixture.event(EventType.sessionThinking, #"{"active": false}"#, id: nil).body
                == .thinking(active: false))
        // Anything but true ends it, as in the PWA.
        #expect(
            Fixture.event(EventType.sessionThinking, #"{}"#, id: nil).body
                == .thinking(active: false))
        #expect(
            Fixture.event(EventType.sessionState, #"{"state": "failed", "error": "boom"}"#).body
                == .sessionState(.failed, error: "boom"))
        #expect(
            Fixture.event(EventType.sessionDeleted, #"{"session_id": "s9"}"#, session: nil).body
                == .sessionDeleted(sessionID: "s9"))
        #expect(
            Fixture.event(EventType.gitFailed, #"{"step": "push", "stderr": "denied"}"#).body
                == .gitFailed(step: "push", stderr: "denied"))
        #expect(
            Fixture.event(EventType.gitCommitted, #"{"sha": "abc"}"#).body
                == .gitCommitted(sha: "abc"))
        #expect(
            Fixture.event(EventType.gitPushed, #"{"remote": "origin", "branch": "b"}"#).body
                == .gitPushed(branch: "b"))
        #expect(
            Fixture.event(EventType.prOpened, #"{"url": "https://example.com/pr/1"}"#).body
                == .prOpened(url: "https://example.com/pr/1"))
        let tasks = Fixture.event(
            EventType.sessionTasks,
            #"{"tasks": [{"id": "1", "subject": "S", "description": null, "active_form": null, "status": "pending"}]}"#
        )
        guard case .tasks(let list) = tasks.body else { throw Unexpected(tasks.body) }
        #expect(list.map(\.subject) == ["S"])
        let agents = Fixture.event(EventType.sessionAgents, #"{"agents": []}"#, id: nil)
        #expect(agents.body == .agents([], background: nil))
        let notice = Fixture.event(
            EventType.notify,
            #"{"kind": "review_ready", "session_id": "s1", "repo": "todo-ui", "title": "T", "text": "3 files changed"}"#
        )
        #expect(
            notice.body
                == .notify(
                    Notice(
                        kind: .reviewReady, sessionID: "s1", repo: "todo-ui", title: "T",
                        text: "3 files changed")))
        let usage = Fixture.event(
            EventType.usageUpdated,
            #"{"five_hour": {"utilization": 0.5, "resets_at": null}, "seven_day": null}"#,
            session: nil)
        #expect(
            usage.body
                == .usageUpdated(
                    UsageLimits(
                        fiveHour: LimitWindow(utilization: 0.5, resetsAt: nil, updatedAt: nil),
                        sevenDay: nil)))
        let connectors = Fixture.event(
            EventType.connectorsUpdated, "{\"connectors\": \(Fixture.text("connectors"))}",
            session: nil)
        #expect(connectors.body == .connectorsUpdated(Fixture.connectors))
        let updated = Fixture.event(
            EventType.sessionUpdated,
            "{\"changes\": {\"pinned\": false}, \"session\": \(Fixture.json(Fixture.sessions[1]))}")
        guard case .sessionUpdated(let session) = updated.body else {
            throw Unexpected(updated.body)
        }
        #expect(session.id == Fixture.sessions[1].id)
        #expect(session.title == "Dark mode contrast")
    }

    @Test func workspaceEvents() {
        #expect(
            Fixture.event(
                EventType.sessionWorkspace,
                #"{"path": "/w/s1", "branch": "agent/s1", "base_ref": "abc", "linked": [".env"], "missing": [], "existing": []}"#
            ).body
                == .workspace(SessionWorkspace(path: "/w/s1", branch: "agent/s1", baseRef: "abc")))
        #expect(
            Fixture.event(
                EventType.sessionWorkspace, #"{"path": "/w/s1", "branch": null, "base_ref": null}"#
            ).body == .workspace(SessionWorkspace(path: "/w/s1", branch: nil, baseRef: nil)))
        #expect(Fixture.event(EventType.sessionWorkspace, #"{"branch": "b"}"#).body == .other)
    }

    /// B119: a move says where the chat works now; it may have no branch or worktree.
    @Test func aMoveReadsItsPlace() throws {
        let body = Fixture.event(
            EventType.sessionWorkspace,
            #"""
            {"path": "/r", "branch": null, "base_ref": "abc", "mode": "in_place",
             "worktree_path": null, "earlier_worktrees": [
               {"path": "/w/old", "branch": "agent/old", "base_ref": "abc",
                "started_at": "2026-11-04T10:00:00Z", "ended_at": "2026-11-04T11:00:00Z",
                "state": "deleted"}]}
            """#
        ).body
        guard case .workspace(let workspace) = body else {
            Issue.record("not a workspace event: \(body)")
            return
        }
        #expect(workspace.path == "/r")
        #expect(workspace.mode == .inPlace)
        #expect(workspace.worktreePath == nil)
        let earlier = try #require(workspace.earlierWorktrees?.first)
        #expect(earlier.name == "agent/old")
        #expect(earlier.state == .deleted)
    }

    /// B119: a session reads with and without the new fields, as older daemons send it.
    @Test func sessionsReadWithAndWithoutTheirEarlierWorktrees() throws {
        let plain = Fixture.text("session_detail")
        let old = Fixture.decode(Session.self, json: plain)
        #expect(old.movable == nil)
        #expect(old.earlier.isEmpty)

        let moved = plain.replacingOccurrences(
            of: #""id""#,
            with: #"""
                "movable": true, "moved_at": "2026-11-04T11:00:00Z", "earlier_worktrees": [
                  {"path": "/w/kept", "branch": null, "base_ref": null,
                   "started_at": "2026-11-04T10:00:00Z", "ended_at": "2026-11-04T11:00:00Z",
                   "state": "kept"}], "id"
                """#,
            options: [], range: plain.range(of: #""id""#))
        let session = Fixture.decode(Session.self, json: moved)
        #expect(session.movable == true)
        #expect(session.movedAt != nil)
        let earlier = try #require(session.earlier.first)
        #expect(earlier.name == "kept")
        #expect(earlier.state == .kept)
    }

    @Test func unknownTypesAndBadPayloadsReadAsOther() {
        #expect(Fixture.event("daemon.started", #"{"version": "0.1.0"}"#).body == .other)
        #expect(Fixture.event(EventType.sessionDelta, #"{"text": 3}"#).body == .other)
        #expect(Fixture.event(EventType.sessionState, #"{}"#).body == .other)
    }

    @Test func unknownBlocksAndMissingErrorFlags() throws {
        let event = Fixture.event(
            EventType.sessionMessage,
            #"{"blocks": [{"type": "image"}, {"type": "tool_result", "tool_use_id": "t", "content": "x"}], "parent_tool_use_id": "toolu_9"}"#
        )
        guard case .message(let message) = event.body else { throw Unexpected(event.body) }
        #expect(
            message.blocks == [.unknown, .toolResult(toolUseID: "t", content: "x", isError: false)])
        #expect(message.parentToolUseID == "toolu_9")
    }
}

struct Unexpected: Error {
    init(_ value: Any) {
        description = "\(value)"
    }

    let description: String
}
