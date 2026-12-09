import Foundation

/// A group of the tree under a chat's row (B46).
public enum ChatTreeGroup: String, Sendable, Hashable {
    case pixies, subagents

    public var title: String {
        switch self {
        case .pixies: "Pixies"
        case .subagents: "Subagents"
        }
    }
}

/// A chat another chat started, with the tone of its status (B177.8.1), and the pixies,
/// teams and agents it has, which show under its row (D234).
public struct SpawnedChat: Sendable, Hashable {
    public let session: Session
    public let tone: StatusTone
    public let group: [ChatPixieEntry]
    public let agents: [TrackedAgent]

    public init(
        session: Session, tone: StatusTone, group: [ChatPixieEntry] = [],
        agents: [TrackedAgent] = []
    ) {
        self.session = session
        self.tone = tone
        self.group = group
        self.agents = agents
    }
}

/// A row of the tree under a chat, joined to the chat by tree lines: a group's title, a
/// pixie, a team with its members, a running subagent, or a chat it started.
public struct ChatTreeRow: Sendable, Hashable, Identifiable {
    public enum Kind: Sendable, Hashable {
        case group(ChatTreeGroup)
        case pixie(Pixie, ChatPixieEntry)
        /// With its leader's colour, `#RRGGBB`, when it has a known leader.
        case team(PixieTeam, color: String?, ChatPixieEntry)
        case member(Pixie, leader: Bool, state: PixieCallState?, team: ChatPixieEntry)
        case subagent(TrackedAgent)
        /// The "Chats" group's title, which folds; folded it counts its chats by state.
        case chats(title: String, open: Bool)
        case chat(SpawnedChat)
    }

    public let id: String
    public let kind: Kind
    /// The started chat a row under its row belongs to, which its work opens in and its
    /// actions act on; nil for the tree's own chat.
    public let owner: String?
    /// Levels below the chat: 0 for a group's title, 1 for its entries, 2 for a team's
    /// members and subagents started by a subagent, and so on.
    public let depth: Int
    /// For each level above this row, outermost first: a line runs on past this row to
    /// a later sibling at that level.
    public let guides: [Bool]
    /// The last child of its parent, so its elbow ends the line.
    public let isLast: Bool
}

public enum ChatTree {
    /// The tree under a chat: "Pixies" with each entry of its group (a team with its
    /// members), then "Chats" with the chats it started (only its title while folded), each
    /// with its own pixies, teams and running subagents under it (D234), then "Subagents"
    /// with its running subagents, those started by a subagent one level under it. The main agent and pixie calls (by their Agent call or their name) are not
    /// subagents here; pixies and teams no longer known are left out, and a group with
    /// nothing in it does not show.
    public static func rows(
        group: [ChatPixieEntry], agents: [TrackedAgent], pixies: [Pixie], teams: [PixieTeam],
        chats: [SpawnedChat] = [], chatsOpen: Bool = true
    ) -> [ChatTreeRow] {
        var roots: [Node] = []
        let entries = group.compactMap {
            node(for: $0, pixies: pixies, teams: teams, owner: nil)
        }
        if !entries.isEmpty {
            roots.append(Node(id: "pixies", kind: .group(.pixies), children: entries))
        }
        if !chats.isEmpty {
            let title = chatsOpen ? "Chats" : "Chats · \(summary(chats.map(\.tone)))"
            roots.append(
                Node(
                    id: "chats", kind: .chats(title: title, open: chatsOpen),
                    children: chatsOpen
                        ? chats.map { chatNode($0, pixies: pixies, teams: teams) } : []))
        }
        let subagents = subagentNodes(agents, group: group, pixies: pixies, owner: nil)
        if !subagents.isEmpty {
            roots.append(Node(id: "subagents", kind: .group(.subagents), children: subagents))
        }
        var rows: [ChatTreeRow] = []
        flatten(roots, guides: [], into: &rows)
        return rows
    }

    /// Started chats counted by state, such as "2 working, 5 done"; states with none are
    /// left out.
    public static func summary(_ tones: [StatusTone]) -> String {
        let order: [StatusTone] = [.running, .waiting, .review, .done, .failed, .interrupted]
        return order.compactMap { tone in
            let count = tones.count { $0 == tone }
            return count == 0 ? nil : "\(count) \(word(of: tone))"
        }
        .joined(separator: ", ")
    }

    /// A started chat's state in a word or two.
    public static func word(of tone: StatusTone) -> String {
        switch tone {
        case .running: "working"
        case .waiting: "needs you"
        case .review: "to review"
        case .done: "done"
        case .failed: "failed"
        case .interrupted: "stopped"
        }
    }

    /// A member's state in words; one the leader has not called yet says so.
    public static func label(of state: PixieCallState?) -> String {
        state?.label ?? "not called yet"
    }

    private struct Node {
        let id: String
        let kind: ChatTreeRow.Kind
        var owner: String?
        var children: [Node] = []
    }

    /// A started chat with what it has working under it; a started chat starts none, so
    /// one level is all there is.
    private static func chatNode(_ chat: SpawnedChat, pixies: [Pixie], teams: [PixieTeam])
        -> Node
    {
        let owner = chat.session.id
        let entries = chat.group.compactMap {
            node(for: $0, pixies: pixies, teams: teams, owner: owner)
        }
        let agents = subagentNodes(chat.agents, group: chat.group, pixies: pixies, owner: owner)
        return Node(id: "chat:\(owner)", kind: .chat(chat), children: entries + agents)
    }

    private static func node(
        for entry: ChatPixieEntry, pixies: [Pixie], teams: [PixieTeam], owner: String?
    ) -> Node? {
        // Rows of a started chat get ids of their own, apart from the tree chat's.
        let prefix = owner.map { "chat:\($0)/" } ?? ""
        if entry.kind == .team {
            guard let team = teams.first(where: { $0.id == entry.teamID }) else { return nil }
            let members = entry.members.compactMap { member -> Node? in
                guard let pixie = pixies.first(where: { $0.id == member.pixieID }) else {
                    return nil
                }
                return Node(
                    id: "\(prefix)\(entry.id)/\(pixie.id)",
                    kind: .member(pixie, leader: member.leader, state: member.state, team: entry),
                    owner: owner)
            }
            return Node(
                id: prefix + entry.id,
                kind: .team(team, color: team.leaderColor(among: pixies), entry),
                owner: owner, children: members)
        }
        guard let pixie = pixies.first(where: { $0.id == entry.pixieID }) else { return nil }
        return Node(id: prefix + entry.id, kind: .pixie(pixie, entry), owner: owner)
    }

    private static func subagentNodes(
        _ agents: [TrackedAgent], group: [ChatPixieEntry], pixies: [Pixie], owner: String?
    ) -> [Node] {
        let prefix = owner.map { "chat:\($0)/" } ?? ""
        let calls = Set(group.flatMap(\.calls).map(\.toolUseID))
        let slugs = Set(pixies.map(\.slug))
        let shown = agents.filter { agent in
            !agent.isMain && agent.status == .running && !calls.contains(agent.id)
                && !slugs.contains(agent.name)
        }
        let ids = Set(shown.map(\.id))
        func children(of parent: String?) -> [Node] {
            shown.filter { agent in
                guard parent != nil else { return agent.parent.map { !ids.contains($0) } ?? true }
                return agent.parent == parent
            }
            .map {
                Node(
                    id: prefix + $0.id, kind: .subagent($0), owner: owner,
                    children: children(of: $0.id))
            }
        }
        return children(of: nil)
    }

    private static func flatten(_ nodes: [Node], guides: [Bool], into rows: inout [ChatTreeRow]) {
        for (index, node) in nodes.enumerated() {
            let last = index == nodes.count - 1
            rows.append(
                ChatTreeRow(
                    id: node.id, kind: node.kind, owner: node.owner, depth: guides.count,
                    guides: guides, isLast: last))
            flatten(node.children, guides: guides + [!last], into: &rows)
        }
    }
}
