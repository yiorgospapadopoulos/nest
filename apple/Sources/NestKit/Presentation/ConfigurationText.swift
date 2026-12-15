import Foundation

/// The words of Settings > Instructions and tools (B97).
public enum ConfigurationText {
    /// How many skills show before "Show all N".
    public static let skillsShown = 4

    public static let about = "The same files Claude Code and Codex use in a terminal"
    /// None while local models make signing in optional (B106).
    public static func footer(signInOptional: Bool) -> String? {
        signInOptional ? nil : "Other engines appear here once you sign in"
    }
    public static let editorFooter = "Saved files apply from each chat's next message."
    /// What the copy popup does; the instructions part only when it replaces them.
    public static func copyIntro(_ preview: CopyPreview) -> String {
        let intro = "Skills and MCP servers are added to what Shared already has."
        return preview.instructions == nil
            ? intro : intro + " Only the instructions file is replaced."
    }

    /// A path under the home folder with `~` for it.
    public static func shortPath(_ path: String, home: String = NSHomeDirectory()) -> String {
        guard !home.isEmpty, path == home || path.hasPrefix(home + "/") else { return path }
        return "~" + path.dropFirst(home.count)
    }

    /// The engine's display name for an id such as `codex`.
    public static func engineName(_ id: String) -> String {
        switch id {
        case "claude": "Claude"
        case "codex": "Codex"
        default: id.prefix(1).uppercased() + id.dropFirst()
        }
    }

    /// The skills the list shows: the first few, or all of them once asked.
    public static func shownSkills(_ skills: [ConfigSkill], showAll: Bool) -> [ConfigSkill] {
        showAll ? skills : Array(skills.prefix(skillsShown))
    }

    /// "Show all 12" while some are hidden, "Show fewer" while all show, nil when they fit.
    public static func skillsToggle(count: Int, showAll: Bool) -> String? {
        guard count > skillsShown else { return nil }
        return showAll ? "Show fewer" : "Show all \(count)"
    }

    /// Where a skill comes from, in a word or two.
    public static func skillTag(_ skill: ConfigSkill) -> String {
        switch skill.source {
        case .yours: "yours"
        case .synced: "claude.ai account"
        case .plugin: skill.plugin.map { "plugin \($0)" } ?? "plugin"
        case .engineOnly: "\(engineName(skill.engine ?? "codex")) only"
        case .project: "project"
        case .unknown: "other"
        }
    }

    /// Whether a skill row has its Codex switch: claude.ai account skills, and any Codex
    /// does not load, while Codex uses the shared skills.
    public static func showsCodexSwitch(_ skill: ConfigSkill) -> Bool {
        guard let enabled = skill.codexEnabled else { return false }
        return skill.source == .synced || !enabled
    }

    /// The line beside a skill's name: its description, or where an engine-only one was
    /// found.
    public static func skillDetail(_ skill: ConfigSkill) -> String {
        if skill.source == .engineOnly {
            return "Found in \(engineName(skill.engine ?? "codex"))'s own skills folder"
        }
        return skill.description ?? ""
    }

    /// What Shared lacks of an engine's: "instructions, 2 skills, 1 MCP server"; nil when it
    /// has it all.
    public static func missing(_ missing: MissingFromShared) -> String? {
        var parts: [String] = []
        if missing.instructions {
            parts.append("instructions")
        }
        if !missing.skills.isEmpty {
            parts.append(count(missing.skills.count, "skill", "skills"))
        }
        if !missing.mcpServers.isEmpty {
            parts.append(count(missing.mcpServers.count, "MCP server", "MCP servers"))
        }
        return parts.isEmpty ? nil : parts.joined(separator: ", ")
    }

    /// The copy popup's plain warning about the one thing it replaces.
    public static func replaceWarning(_ engine: String) -> String {
        "Your shared instructions will be replaced with \(engineName(engine))'s. A copy of the current ones is saved first, so you can undo this."
    }

    public static func copyTitle(_ engine: String) -> String {
        "Copy \(engineName(engine))'s setup to Shared"
    }

    /// "Claude Code 2.1.163", "0.64.0": the engine Nest brings.
    public static func version(_ engine: EngineConfiguration) -> String {
        [engine.id == "claude" ? "Claude Code" : nil, engine.bundledVersion]
            .compactMap { $0 }.joined(separator: " ")
    }

    /// Where that engine comes from, and a CLI found on this Mac.
    public static func versionHelp(_ engine: EngineConfiguration) -> String {
        guard let standalone = engine.standalone else { return "Bundled with Nest" }
        let version = standalone.version.map { " \($0)" } ?? ""
        return
            "Bundled with Nest. Also on this Mac: \(shortPath(standalone.path))\(version)"
    }

    /// Why a switch cannot change, as its hover help.
    public static func fixedCaption(_ engine: String, _ item: SharedItem) -> String? {
        switch (engine, item) {
        case ("claude", .skills): "Claude's own folder is the shared one"
        case ("codex", .instructions): "Codex's own AGENTS.md is the shared one"
        default: nil
        }
    }

    /// An engine item's title.
    public static func itemTitle(_ kind: EngineItemKind) -> String {
        switch kind {
        case .plugins: "Plugins"
        case .connectors: "Connectors"
        case .hooks: "Hooks"
        case .subagents: "Subagents"
        case .commands: "Slash commands"
        case .permissions: "Permission rules"
        case .settings: "Settings file"
        case .rules: "Rules"
        case .unknown: "Other"
        }
    }

    /// A file's title in its engine's Files row; Codex's settings file is known by its name.
    public static func fileTitle(_ item: EngineItem, engine: String) -> String {
        guard item.kind == .settings, engine != "claude", let path = item.path else {
            return itemTitle(item.kind)
        }
        return fileName(path)
    }

    /// Where the file is and what it holds, as its hover help.
    public static func fileHelp(_ item: EngineItem) -> String {
        [item.path.map { shortPath($0) }, item.detail].compactMap { $0 }
            .filter { !$0.isEmpty }.joined(separator: ", ")
    }

    public static func fileName(_ path: String) -> String {
        URL(fileURLWithPath: path).lastPathComponent
    }

    /// "84 lines", or why there is nothing to count.
    public static func fileDetail(_ file: ConfigFileRef) -> String {
        guard file.exists else { return "Not made yet" }
        guard let lines = file.lines, lines > 0 else { return "" }
        return count(lines, "line", "lines")
    }

    /// The engines that load a shared skill.
    public static func skillEngines(_ skill: ConfigSkill) -> [String] {
        if skill.source == .engineOnly { return [skill.engine ?? "codex"] }
        return skill.codexEnabled == true ? ["claude", "codex"] : ["claude"]
    }

    /// The engines that have a shared server.
    public static func serverEngines(_ server: MCPServerEntry) -> [String] {
        server.convertible ? server.engines : ["claude"]
    }

    /// "Read by Claude and Codex".
    public static func readBy(_ engines: [String]) -> String {
        engines.isEmpty ? "No engine reads it" : "Read by \(list(engines.map(engineName)))"
    }

    // MARK: Copy popup

    /// The copy popup's sections, in order.
    public struct CopySection: Sendable, Hashable, Identifiable {
        public var title: String
        /// The bold first words, such as "Add 2", and the names after them.
        public var lead: String?
        public var names: String?
        /// Grey lines under it.
        public var notes: [String]

        public var id: String { title }
    }

    public static func copySections(_ preview: CopyPreview, engine: String) -> [CopySection] {
        let skills = preview.skills
        var skillNotes: [String] = []
        if !skills.already.isEmpty {
            skillNotes.append("\(skills.already.count) already in Shared, left as they are")
        }
        skillNotes += sameNameNotes(skills.sameName)
        let servers = preview.mcpServers
        var serverNotes: [String] = []
        if !servers.already.isEmpty {
            serverNotes.append("\(list(servers.already)) already in Shared")
        }
        for server in servers.notConvertible {
            serverNotes.append("\(server.name) stays with \(engineName(engine)): \(server.reason)")
        }
        return [
            section("Skills", skills.add, notes: skillNotes),
            section("MCP servers", servers.add, notes: serverNotes),
            CopySection(
                title: "Stays \(engineName(engine)) only", lead: nil, names: nil,
                notes: preview.stays.isEmpty ? [] : [sentence(preview.stays)]),
        ]
    }

    private static func section(_ title: String, _ add: [String], notes: [String])
        -> CopySection
    {
        CopySection(
            title: title, lead: add.isEmpty ? "Nothing to add" : "Add \(add.count)",
            names: add.isEmpty ? nil : add.joined(separator: ", "), notes: notes)
    }

    static let sharedHasIt = "Shared has a skill with this name"

    /// One line per reason, in the order the reasons first come.
    static func sameNameNotes(_ skills: [SameNameSkill]) -> [String] {
        var groups: [(reason: String, names: [String])] = []
        for skill in skills {
            if let index = groups.firstIndex(where: { $0.reason == skill.reason }) {
                groups[index].names.append(skill.name)
            } else {
                groups.append((skill.reason, [skill.name]))
            }
        }
        return groups.map { reason, group in
            let list = "(\(shortList(group)))"
            if reason == sharedHasIt {
                let one = group.count == 1
                return
                    "\(group.count) with the same name as \(one ? "a shared one" : "shared ones") \(list): Shared keeps its own"
            }
            // "Claude has it from plugin superpowers".
            if let range = reason.range(of: " has it from plugin ") {
                let engine = reason[..<range.lowerBound]
                let plugin = reason[range.upperBound...]
                return
                    "\(group.count) \(engine) already has from plugin \(plugin) \(list): left as they are"
            }
            return "\(group.count) skipped \(list): \(reason)"
        }
    }

    /// The first three names, then "and N more".
    public static func shortList(_ names: [String]) -> String {
        let shown = names.prefix(3).joined(separator: ", ")
        return names.count > 3 ? "\(shown) and \(names.count - 3) more" : shown
    }

    /// "context7", "context7 and serena", "a, b and c".
    static func list(_ names: [String]) -> String {
        guard names.count > 1 else { return names.first ?? "" }
        return names.dropLast().joined(separator: ", ") + " and " + names[names.count - 1]
    }

    /// The daemon's list joined, starting with a capital.
    static func sentence(_ items: [String]) -> String {
        let text = items.joined(separator: ", ")
        return text.prefix(1).uppercased() + text.dropFirst()
    }

    static func count(_ number: Int, _ one: String, _ many: String) -> String {
        "\(number) \(number == 1 ? one : many)"
    }

    /// A new skill's name as the daemon accepts it: lower case letters, digits and dashes,
    /// starting with a letter or digit, at most 64 characters.
    public static func isValidSkillName(_ name: String) -> Bool {
        guard let first = name.first, name.count <= 64,
            first.isASCII && (first.isLowercase || first.isNumber)
        else { return false }
        return name.allSatisfy { $0.isASCII && ($0.isLowercase || $0.isNumber || $0 == "-") }
    }
}
