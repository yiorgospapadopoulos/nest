import Foundation

/// A page of Settings (B81), in the groups its list shows them in (B177.8.9).
public enum SettingsPage: Sendable, Hashable {
    case general, appearance, notifications, shortcuts
    case accounts, usage, chats, pixies
    /// What chats and pixies may do by themselves: push, use apps (B150), leave the sandbox.
    case permissions
    /// What the agents read, shared and per engine (B97).
    case tools
    case devices
    /// Claude Code, Codex, other AI apps and the `nest` command working with chats (B151).
    case apps
    case storage, about
    /// How fast and how costly Nest is, run on request (B115). Opened from About Nest, and
    /// listed only while a search finds it.
    case performance
    /// A project's page, by repo name.
    case project(String)
    case addProject

    /// A heading of the list and the pages under it.
    public struct Group: Sendable, Equatable, Identifiable {
        public let title: String
        public let pages: [SettingsPage]

        public var id: String { title }
    }

    /// The pages before the projects, in order.
    public static let groups = [
        Group(title: "App", pages: [.general, .appearance, .notifications, .shortcuts]),
        Group(
            title: "Agents",
            pages: [.accounts, .usage, .chats, .pixies, .permissions, .tools]),
        Group(title: "Connections", pages: [.devices, .apps]),
        Group(title: "Nest", pages: [.storage, .about]),
    ]

    public var title: String {
        switch self {
        case .general: "General"
        case .appearance: "Appearance"
        case .notifications: "Notifications"
        case .shortcuts: "Keyboard shortcuts"
        case .accounts: "Accounts"
        case .usage: "Usage"
        case .chats: "Chats"
        case .pixies: "Pixies"
        case .permissions: "Permissions"
        case .tools: "Instructions and tools"
        case .devices: "Devices"
        case .apps: "Other apps"
        case .storage: "Storage"
        case .about: "About Nest"
        case .performance: "Performance"
        case .project(let name): name
        case .addProject: "Add project"
        }
    }

    /// The page that opened this one and stays chosen in the list; nil for a page of its own.
    public var parent: SettingsPage? { self == .performance ? .about : nil }

    /// The worktree rows Chats and each project both have (B141).
    static let worktreeLabels = [
        "Worktrees folder", "Branch name prefix", "Check out submodules",
        "Remove merged worktrees",
    ]

    /// What the page's rows are called, for the search field.
    public var labels: [String] {
        switch self {
        case .general:
            ["Keep the computer awake while chats work", "Default editor", "Voice input"]
        case .appearance:
            [
                "Mode", "Auto", "Light", "Dark", "Accent colour", "Chat background", "Image",
                "Visibility when empty", "Visibility with chats", "Grain", "Pixie pill",
                "Show the pixie pill", "Order in the pill", "Newest first", "Oldest first",
                "Use the free menu bar space", "Panes", "Most panes at once", "2×2", "3×3",
            ]
        case .notifications:
            ["Needs you", "Progress"] + NotificationPreferences.kindToggles.map(\.title)
                + [
                    ReportSeverity.phoneLevelTitle, "Usage limits", "Warn me at",
                    "Also as a notification", "Phone push", "Quiet hours", "Test notification",
                    "Sound", "Send to ntfy", "Server", "Topic", "Link address",
                ]
        case .shortcuts:
            ["Restore defaults"] + ShortcutGroup.allCases.map(\.rawValue)
                + ShortcutAction.allCases.map(\.title)
        case .accounts:
            [
                "Claude", "Codex", "Other engines", LocalModelText.sectionTitle,
                LocalModelText.addTitle, "Ollama", "LM Studio", "GitHub", "Sign in", "Sign out",
                "Add key", "Check again", "Claude Code", "Install for the terminal",
                "Closest limit", AccountText.limitResetRow, AccountText.bankedResetsTitle(0),
            ]
        case .usage:
            ["Limits", "5 hour", "Weekly", "Refresh", "Check limits"]
                + UsageUnit.allCases.map(\.title) + ["Subagents", "Top bar shows"]
        case .chats:
            [
                "Model", "Thinking", "Permission mode", "Work in", "Compact at",
                "Message box", "Suggested replies", "Archive chats idle for",
                "Show automated chats", "Worktrees",
            ] + Self.worktreeLabels + ["Stuck chats"] + StuckThreshold.allCases.map(\.title)
        case .pixies:
            [
                "Pause all habits", "New pixies start with", "Model", "Autonomy", "Project files",
                "Limits", "Skip habit runs when Claude usage is over", "Chats running at once",
                "Chats started per day",
            ]
        case .permissions:
            [
                "Push and open pull requests on their own", "Apps on this computer",
                "Let chats use apps", "Let pixies and habits use apps",
                "Accessibility for Nest Computer", "Screen Recording for Nest",
            ] + [ComputerKind.ios, .android, .browser].map(\.title)
                + ["Sandbox", "Chats a chat can start", "Artifact pages may ask Claude"]
        case .tools:
            [
                "Instructions", "AGENTS.md", "CLAUDE.md", "Skills", "New skill", "MCP servers",
                "Add server", "Claude", "Codex", "Uses shared", "Copy to Shared", "Plugins",
                "Browse", "Marketplaces", "Connectors", "Hooks", "Subagents", "Slash commands",
                "Permission rules", "Settings file", "Rules", "config.toml",
            ]
        case .devices:
            [
                "Pair a device", "Revoke", "Phone", "iPhone", "Android",
                "Other computers running Nest", "Connect to another computer",
            ]
        case .apps:
            ["Claude Code", "Codex", "Other MCP apps", "nest command", "Access"]
                + OutsideAccess.choices.map(\.title)
        case .storage:
            ["Space used"] + StorageText.Part.allCases.map(\.name)
                + ["Clean up", "Large attachments"]
        case .about:
            [
                "Version", "Update", "Undo update", "What's new", "Release notes", "Report a bug",
                "Restart Nest", "Rebuild the search index", "Check setup", "Performance",
                "Uninstall Nest",
            ]
        case .performance:
            [
                "Run all", "Clear old runs", "Context cost", "Turn speed and cache", "Load speed",
                "Waiting on you", "Activity", "Mac app", "What changed",
            ]
        case .project:
            [
                "General", "Folder", "Kind", "Default branch", "Push to", "Look", "Tab icon",
                "Sprite", "Colour", "Chat background", "Remove from Nest", "Chats and worktrees",
                "Work in", "Linked files", "Setup commands", "Setup time limit",
            ] + Self.worktreeLabels
                + [
                    "Artifacts", "Saved in this project", "Instructions and tools",
                    "Instructions", "Project skills", "MCP servers", ".mcp.json", "Triggers",
                ]
        case .addProject: ["Folder", "Add"]
        }
    }

    /// Whether the page's title or one of its rows contains the query, ignoring case and
    /// surrounding spaces; an empty query matches every page.
    public func matches(_ query: String) -> Bool {
        let query = query.trimmingCharacters(in: .whitespaces)
        guard !query.isEmpty else { return true }
        return ([title] + labels).contains { $0.localizedCaseInsensitiveContains(query) }
    }

    /// The list as the query leaves it: the groups, then each project and Add project.
    /// A search also finds Performance, after About Nest.
    public static func listed(projects: [String], query: String) -> [Group] {
        let searching = !query.trimmingCharacters(in: .whitespaces).isEmpty
        let projects = Group(
            title: "Projects", pages: projects.map(SettingsPage.project) + [.addProject])
        return (groups + [projects]).compactMap { group in
            let pages = group.pages.flatMap {
                searching && $0 == .about ? [$0, .performance] : [$0]
            }.filter { $0.matches(query) }
            return pages.isEmpty ? nil : Group(title: group.title, pages: pages)
        }
    }
}

/// The tabs of a project's settings page.
public enum ProjectSettingsTab: String, Sendable, CaseIterable {
    case general = "General"
    case worktrees = "Chats and worktrees"
    /// The project's own instructions, skills and MCP servers (B97).
    case tools = "Instructions and tools"
    /// GitHub events that start a chat in the project (B148).
    case triggers = "Triggers"

    /// A plain folder has no triggers.
    public static func tabs(git: Bool) -> [ProjectSettingsTab] {
        git ? allCases : allCases.filter { $0 != .triggers }
    }
}

/// The setup time limit's choices, in seconds, with a value set elsewhere kept.
public enum SetupTimeout {
    public static let choices = [300, 900, 1800]

    public static func choices(including value: Int) -> [Int] {
        choices.contains(value) ? choices : (choices + [value]).sorted()
    }

    /// "15 minutes", "90 seconds", "1 minute".
    public static func label(_ seconds: Int) -> String {
        guard seconds % 60 == 0 else { return "\(seconds) seconds" }
        let minutes = seconds / 60
        return minutes == 1 ? "1 minute" : "\(minutes) minutes"
    }
}
