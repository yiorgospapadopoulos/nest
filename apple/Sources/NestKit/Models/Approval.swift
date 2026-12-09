import Foundation

public enum ApprovalKind: String, UnknownSafeEnum {
    /// A tool call the agent waits to be allowed.
    case permission
    /// The agent's AskUserQuestion, waiting for answers.
    case question
    /// Changed files to approve or send feedback on; it stays pending across turns.
    case review
    /// A plan Claude finished in plan mode: Approve plan or Keep planning.
    case plan
    /// A green, mergeable pull request: Merge or Dismiss.
    case merge
    /// Review comments on the chat's pull request, waiting to go to the agent (B101).
    case reviewComments = "review_comments"
    /// A stacked chat's branch to move onto a new base, then push (B149).
    case restack
    case unknown
}

public enum ApprovalStatus: String, UnknownSafeEnum {
    case pending, resolved, expired, superseded
    case unknown
}

/// An item of the approval queue; `payload` depends on the kind.
public struct Approval: Codable, Sendable, Hashable, Identifiable {
    public var id: String
    public var sessionID: String
    /// The session's repo and title.
    public var repo: String
    public var title: String
    public var kind: ApprovalKind
    public var status: ApprovalStatus
    public var payload: JSONValue
    public var resolution: JSONValue?
    public var createdAt: Date
    public var resolvedAt: Date?

    enum CodingKeys: String, CodingKey {
        case id, repo, title, kind, status, payload, resolution
        case sessionID = "session_id"
        case createdAt = "created_at"
        case resolvedAt = "resolved_at"
    }

    public var permission: PermissionRequest? {
        kind == .permission ? try? payload.decode(PermissionRequest.self) : nil
    }

    public var question: QuestionRequest? {
        kind == .question ? try? payload.decode(QuestionRequest.self) : nil
    }

    public var review: ReviewSummary? {
        kind == .review ? try? payload.decode(ReviewSummary.self) : nil
    }

    public var plan: PlanRequest? {
        kind == .plan ? try? payload.decode(PlanRequest.self) : nil
    }

    public var merge: MergeProposal? {
        kind == .merge ? try? payload.decode(MergeProposal.self) : nil
    }

    public var reviewComments: ReviewCommentsRequest? {
        kind == .reviewComments ? try? payload.decode(ReviewCommentsRequest.self) : nil
    }

    public var restack: RestackRequest? {
        kind == .restack ? try? payload.decode(RestackRequest.self) : nil
    }

    /// The pixie call it was raised in: the tool use id the caller chat's pixie group lists
    /// for that call (a team member's is its leader's). Nil outside a pixie call (B114).
    public var call: String? {
        payload["call"]?.stringValue
    }

    /// Its Needs you row's key for staying open: a chat's review comments keep one row
    /// while the daemon supersedes them with the rest after each send (B101).
    public var foldKey: String {
        kind == .reviewComments ? "\(kind.rawValue)-\(sessionID)" : "approval-\(id)"
    }

    /// An answered question's questions, each with the answer the user gave (an option
    /// or their own text), in the question's order (B60). Empty for anything else.
    public var answeredQuestions: [QuestionAnswer] {
        guard let question, let answers = resolution?["answers"] else { return [] }
        return question.questions.compactMap { asked in
            answers[asked.question]?.stringValue.map {
                QuestionAnswer(question: asked.question, answer: $0)
            }
        }
    }
}

/// One question of an answered AskUserQuestion and the answer given.
public struct QuestionAnswer: Sendable, Hashable {
    public var question: String
    public var answer: String

    public init(question: String, answer: String) {
        self.question = question
        self.answer = answer
    }
}

public struct PermissionRequest: Decodable, Sendable, Hashable {
    public var tool: String
    public var input: JSONValue
    /// The engine's own sentence for the prompt, when it gives one.
    public var title: String?
    /// Why Claude Code asks, when it says, such as the rule or path involved.
    public var reason: String?
    /// What "Always allow" allows, in words: Claude Code's suggested rule, such as
    /// `Bash(npm test:*)`, else the exact call, such as `Bash(rm -rf build)` (B59). Null
    /// in older events and for other providers.
    public var alwaysRule: String?
    /// False when the daemon offers no "Always allow", such as for removing a worktree that
    /// still holds work (B141). Missing in older events, which offer it.
    public var always: Bool
    /// Set on a computer use card (B150): what it asks about which target.
    public var computer: ComputerAsk?

    enum CodingKeys: String, CodingKey {
        case tool, input, title, reason, always, computer
        case alwaysRule = "always_rule"
    }

    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        tool = try container.decode(String.self, forKey: .tool)
        input = try container.decode(JSONValue.self, forKey: .input)
        title = try container.decodeIfPresent(String.self, forKey: .title)
        reason = try container.decodeIfPresent(String.self, forKey: .reason)
        alwaysRule = try container.decodeIfPresent(String.self, forKey: .alwaysRule)
        always = try container.decodeIfPresent(Bool.self, forKey: .always) ?? true
        computer = try? container.decodeIfPresent(ComputerAsk.self, forKey: .computer)
    }

    /// A chat asking to start chats (B177.8.1): allowed or denied once, never always.
    public var isStartChat: Bool { tool == "start_chat" }

    /// The call on one line: the tool and its main argument, or the site a sandboxed command
    /// asks to reach (B177.2).
    public var call: String {
        if tool == "SandboxNetworkAccess" {
            return "network access to \(input["host"]?.stringValue ?? "a site")"
        }
        return "\(tool) \(ToolSummary.argument(tool: tool, input: input))"
    }

    /// The suggested rule, unless blank.
    public var suggestedRule: String? {
        alwaysRule.flatMap { $0.trimmingCharacters(in: .whitespaces).isEmpty ? nil : $0 }
    }

    /// The "Always allow" button, naming exactly what it allows: the rule, else the tool.
    public var alwaysAllowTitle: String {
        "Always allow \(suggestedRule ?? tool)"
    }

    /// What "Always allow" does, for its help text.
    public var alwaysAllowHelp: String {
        suggestedRule.map { "Allow \($0) without asking again" }
            ?? "Allow \(tool) without asking again in this chat"
    }
}

public struct QuestionRequest: Decodable, Sendable, Hashable {
    public var toolUseID: String
    public var questions: [Question]

    enum CodingKeys: String, CodingKey {
        case questions
        case toolUseID = "tool_use_id"
    }
}

public struct Question: Decodable, Sendable, Hashable {
    public var question: String
    public var header: String?
    public var multiSelect: Bool
    public var options: [QuestionOption]

    enum CodingKeys: String, CodingKey {
        case question, header, options
        case multiSelect = "multi_select"
    }
}

public struct QuestionOption: Decodable, Sendable, Hashable {
    public var label: String
    public var description: String?
    /// The option the agent prefers.
    public var recommended: Bool
}

public struct ReviewSummary: Decodable, Sendable, Hashable {
    public var base: String?
    public var files: Int
    public var additions: Int
    public var deletions: Int
    public var paths: [String]
    /// The agent's last summary of the work.
    public var summary: String?
    /// Shared files that wait for the user to pick a chat (B177.3).
    public var heldBackPaths: [String]

    enum CodingKeys: String, CodingKey {
        case base, files, additions, deletions, paths, summary
        case heldBackPaths = "held_back_paths"
    }

    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        base = try container.decodeIfPresent(String.self, forKey: .base)
        files = try container.decode(Int.self, forKey: .files)
        additions = try container.decode(Int.self, forKey: .additions)
        deletions = try container.decode(Int.self, forKey: .deletions)
        paths = try container.decode([String].self, forKey: .paths)
        summary = try container.decodeIfPresent(String.self, forKey: .summary)
        heldBackPaths = try container.decodeIfPresent([String].self, forKey: .heldBackPaths) ?? []
    }
}
