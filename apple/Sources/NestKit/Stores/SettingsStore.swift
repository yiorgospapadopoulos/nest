import Foundation
import Observation

public enum ThemeMode: String, Sendable, CaseIterable {
    case auto, light, dark
}

public enum AccentName: String, Sendable, CaseIterable {
    case graphite, ocean, teal, moss, clay, rose
}

/// The app's appearance, Claude Code chat listing and notifications, kept between
/// launches. The defaults for new chats live on the daemon (`AgentsStore`).
@MainActor @Observable
public final class SettingsStore {
    enum Key {
        static let theme = "appearance.theme"
        static let accent = "appearance.accent"
        static let paneGrid = "workspace.paneGrid"
        static let notifications = "notifications."
        static let automatedChats = "claudeChats.showAutomated"
        static let backgroundImage = "appearance.background.image"
        static let backgroundEmpty = "appearance.background.empty"
        static let backgroundChats = "appearance.background.chats"
        static let backgroundGrain = "appearance.background.grain"
        static let backgroundProjects = "appearance.background.projects"
        static let sidebarWidth = "sidebar.width"
        /// The engines unchecked before B98, read once to seed the accounts' checks.
        static let usageMeterHidden = "usage.meter.hidden"
        static let usageMeterOrder = "usage.meter.order"
        static let usageMeterShown = "usage.meter.shown"
    }

    public var theme: ThemeMode {
        didSet { save(theme.rawValue, Key.theme) }
    }
    /// Colors primary buttons, selection and focus.
    public var accent: AccentName {
        didSet { save(accent.rawValue, Key.accent) }
    }
    /// How many panes opening by click builds up to: 2×2 (default, up to 4) or 3×3 (up to 9).
    public var paneGrid: PaneGrid {
        didSet { save(paneGrid.rawValue, Key.paneGrid) }
    }
    /// List Claude Code chats that scripts and tools started, not only the user's own.
    public var showAutomatedChats: Bool {
        didSet { save(showAutomatedChats ? "on" : "off", Key.automatedChats) }
    }

    /// The image behind the workspace (B39), on this Mac only.
    public var chatBackground: ChatBackgroundSettings {
        didSet { saveChatBackground() }
    }

    /// The left sidebar's width, the same in every project (B45).
    public var sidebarWidth: Double {
        didSet { save(String(sidebarWidth), Key.sidebarWidth) }
    }

    /// The accounts the usage meter at the top right shows, in their order (B98), on this
    /// Mac only.
    public private(set) var usageMeter: UsageMeterChoice

    /// Checks or unchecks an account of `entries`, the list as shown. The first check made
    /// keeps the others as they were shown, and from then on the default no longer applies.
    public func setUsageMeter(_ id: String, shown: Bool, entries: [MeterAccount]) {
        var checked = usageMeter.shown ?? Set(entries.filter(\.shown).map(\.id))
        if shown {
            checked.insert(id)
        } else {
            checked.remove(id)
        }
        usageMeter.shown = checked
        usageMeter.hiddenEngines = []
        save(checked.sorted().joined(separator: ","), Key.usageMeterShown)
        save(nil, Key.usageMeterHidden)
    }

    /// The accounts' ids in the order the user put them.
    public func orderUsageMeter(_ ids: [String]) {
        usageMeter.order = ids
        save(ids.joined(separator: ","), Key.usageMeterOrder)
    }

    /// Which notices reach macOS notifications.
    public var notifications: NotificationPreferences {
        didSet {
            for (name, path) in NotificationPreferences.fields {
                save(notifications[keyPath: path] ? "on" : "off", Key.notifications + name)
            }
        }
    }

    @ObservationIgnored let store: any KeyValueStore

    /// Values that are missing or no longer valid fall back to the defaults. Choices of
    /// removed settings (the wallpaper, glass theme and bubble color) stay in the store,
    /// unread.
    public init(store: any KeyValueStore = UserDefaultsStore()) {
        self.store = store
        theme = store.string(forKey: Key.theme).flatMap(ThemeMode.init) ?? .auto
        accent = store.string(forKey: Key.accent).flatMap(AccentName.init) ?? .graphite
        paneGrid = store.string(forKey: Key.paneGrid).flatMap(PaneGrid.init) ?? .twoByTwo
        showAutomatedChats = store.string(forKey: Key.automatedChats) == "on"
        chatBackground = Self.loadChatBackground(from: store)
        sidebarWidth = SidebarWidth.stored(store.string(forKey: Key.sidebarWidth))
        func list(_ key: String) -> [String]? {
            store.string(forKey: key).map { $0.split(separator: ",").map(String.init) }
        }
        usageMeter = UsageMeterChoice(
            order: list(Key.usageMeterOrder) ?? [],
            shown: list(Key.usageMeterShown).map(Set.init),
            hiddenEngines: Set(list(Key.usageMeterHidden) ?? []))
        var notifications = NotificationPreferences()
        for (name, path) in NotificationPreferences.fields {
            if let stored = store.string(forKey: Key.notifications + name) {
                notifications[keyPath: path] = stored == "on"
            }
        }
        // Questions shared the approvals toggle before they had their own.
        if store.string(forKey: Key.notifications + "questions") == nil {
            notifications.questions = notifications.approvals
        }
        self.notifications = notifications
    }

    private func save(_ value: String?, _ key: String) {
        store.set(value, forKey: key)
    }

    /// A project's own background as saved; a missing visibility is the global one.
    private struct StoredBackground: Codable {
        var image: String?
        var empty: Double?
        var chats: Double?
        var grain: Double?
    }

    private static func loadChatBackground(from store: any KeyValueStore)
        -> ChatBackgroundSettings
    {
        var settings = ChatBackgroundSettings()
        let image = store.string(forKey: Key.backgroundImage)?
            .trimmingCharacters(in: .whitespaces)
        settings.image = image?.isEmpty == false ? image : nil
        for (key, path) in [
            (Key.backgroundEmpty, \ChatBackgroundSettings.emptyVisibility),
            (Key.backgroundChats, \.chatsVisibility),
        ] {
            if let value = store.string(forKey: key).flatMap(Double.init) {
                settings[keyPath: path] = ChatBackground.clamp(value)
            }
        }
        if let grain = store.string(forKey: Key.backgroundGrain).flatMap(Double.init) {
            settings.grain = ChatBackground.clampGrain(grain)
        }
        let stored =
            store.string(forKey: Key.backgroundProjects).flatMap {
                try? JSONDecoder().decode([String: StoredBackground].self, from: Data($0.utf8))
            } ?? [:]
        for (project, background) in stored {
            guard let image = background.image, !image.isEmpty else { continue }
            settings.projects[project] = ChatBackground(
                image: image, emptyVisibility: background.empty ?? settings.emptyVisibility,
                chatsVisibility: background.chats ?? settings.chatsVisibility,
                grain: background.grain ?? settings.grain)
        }
        return settings
    }

    private func saveChatBackground() {
        let settings = chatBackground
        save(settings.image, Key.backgroundImage)
        save(String(settings.emptyVisibility), Key.backgroundEmpty)
        save(String(settings.chatsVisibility), Key.backgroundChats)
        save(String(settings.grain), Key.backgroundGrain)
        let projects = settings.projects.mapValues {
            StoredBackground(
                image: $0.image, empty: $0.emptyVisibility, chats: $0.chatsVisibility,
                grain: $0.grain)
        }
        let encoder = JSONEncoder()
        encoder.outputFormatting = .sortedKeys
        // Encoding plain strings and numbers cannot fail.
        let json = try? encoder.encode(projects)
        save(json.map { String(decoding: $0, as: UTF8.self) }, Key.backgroundProjects)
    }
}
