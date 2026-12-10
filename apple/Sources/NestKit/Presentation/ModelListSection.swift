import Foundation

/// An engine's part of the model list (B177.8.12): its name and plan beside its models.
public struct ModelListSection: Sendable, Hashable, Identifiable {
    public struct Entry: Sendable, Hashable, Identifiable {
        /// The model's value.
        public let id: String
        public let title: String
        /// What the engine or server says of the model.
        public let detail: String
        public let checked: Bool
        public let disabled: Bool
        /// Its note is a warning: weak at tools.
        public let warns: Bool
        /// The few words beside the name: a warning, or why its server cannot run it.
        public let note: String?
    }

    /// The shared local models' section.
    public static let localID = "local"

    public let id: String
    public let provider: String
    public let title: String
    public let detail: String
    /// On the user's own servers.
    public let isLocal: Bool
    /// The local ones whose server is stopped are left out, but for the one in use.
    public let entries: [Entry]

    /// A chat's or the agent defaults' section, for the engine (nil: Claude) and model now.
    public init(_ section: ModelSection, provider: String?, model: String?) {
        self.init(
            id: section.id, provider: section.provider, title: section.title,
            detail: section.detail, isLocal: section.local || section.engineLocal,
            entries: section.catalog.models.map { info in
                Entry(
                    id: info.value, title: info.displayName, detail: info.description,
                    checked: section.isSelected(info, provider: provider, model: model),
                    disabled: section.isDisabled(info), warns: section.warns(info),
                    note: Self.note(
                        info.description, warns: section.warns(info),
                        stopped: section.local && section.isDisabled(info)))
            })
    }

    /// A pixie's section.
    public init(_ section: PixieModelPicker.Section) {
        let shared = section.id == Self.localID
        self.init(
            id: section.id, provider: section.provider, title: section.title,
            detail: section.detail, isLocal: section.id.hasPrefix("local"),
            entries: section.entries.map { entry in
                Entry(
                    id: entry.id, title: entry.title, detail: entry.detail,
                    checked: entry.checked, disabled: entry.disabled, warns: entry.warns,
                    note: Self.note(
                        entry.detail, warns: entry.warns, stopped: shared && entry.disabled))
            })
    }

    private init(
        id: String, provider: String, title: String, detail: String, isLocal: Bool,
        entries: [Entry]
    ) {
        self.id = id
        self.provider = provider
        self.title = title
        self.detail = detail
        self.isLocal = isLocal
        self.entries =
            id == Self.localID ? entries.filter { $0.checked || !$0.disabled } : entries
    }

    /// "Weak at tools: edits may fail" is "Weak at tools" here.
    private static func note(_ detail: String, warns: Bool, stopped: Bool) -> String? {
        guard warns || stopped else { return nil }
        return detail.split(separator: ":").first.map(String.init)
    }
}
