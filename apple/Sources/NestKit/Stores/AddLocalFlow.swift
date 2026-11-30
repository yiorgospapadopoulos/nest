import Foundation
import Observation

/// The Add local model sheet (B106, B174): Find on this Mac lists the running servers'
/// models, the saved servers Find does not look for and the downloaded models; Enter address
/// checks a server, with an optional key. Nothing starts chosen: the user ticks what they
/// want, with All and None over what the search shows. Add sends each server's chosen models.
@MainActor @Observable
public final class AddLocalFlow {
    public enum Tab: Hashable, Sendable {
        case find, address
    }

    /// Each tab has its own list, so the search starts again on it.
    public var tab: Tab {
        didSet { query = "" }
    }
    public private(set) var found: LocalFind?
    public private(set) var finding = false
    public var address = ""
    public var key = ""
    public var query = ""
    public private(set) var check: LocalCheck?
    /// The address the check was made for, as sent.
    public private(set) var checkedAddress: String?
    public private(set) var checking = false
    public private(set) var adding = false
    /// Chosen models, by `FoundModel.id`.
    private var selected: Set<String> = []

    public let store: LocalModelsStore

    /// Opened on a saved server's `address`, it starts on Enter address with it filled.
    public init(store: LocalModelsStore, tab: Tab = .find, address: String? = nil) {
        self.store = store
        self.tab = address == nil ? tab : .address
        self.address = address ?? ""
    }

    /// Looks again: what runs now, the saved servers and what waits in the model folders.
    public func find() async throws {
        finding = true
        defer { finding = false }
        found = try await store.api.findLocalModels()
    }

    public var canCheck: Bool { !trimmedAddress.isEmpty && !checking }

    /// Checks the typed address with the key, when one was typed.
    public func checkAddress() async throws {
        let address = trimmedAddress
        checking = true
        defer { checking = false }
        let check = try await store.api.checkLocalServer(address: address, key: typedKey)
        self.check = check
        checkedAddress = address
    }

    /// A saved server's models, from the Find tab: its address on Enter address, checked
    /// with no key typed, so the daemon uses the saved one.
    public func showSaved(_ server: LocalModelServer) async throws {
        tab = .address
        address = server.address
        key = ""
        try await checkAddress()
    }

    /// The line under Check, once checked.
    public var checkLine: LocalModelText.CheckLine? {
        guard let check, let checkedAddress else { return nil }
        return LocalModelText.checked(check, typed: checkedAddress)
    }

    /// The server at the address has a key saved, which Check and Add use when none is typed.
    public var keySaved: Bool {
        let address = check?.server?.address ?? trimmedAddress
        return store.servers.contains { $0.hasKey && $0.address == address }
    }

    /// The chat models the tab offers.
    public var choices: [FoundModel] {
        switch tab {
        case .find: found?.running ?? []
        case .address: okCheck?.models ?? []
        }
    }

    /// The models the tab lists that cannot chat; never chosen.
    public var others: [OtherModel] {
        switch tab {
        case .find: found?.others ?? []
        case .address: okCheck?.others ?? []
        }
    }

    /// Everything the list holds, for the search field's count.
    public var total: Int { choices.count + others.count }

    public var searchLabel: String { LocalModelText.search(count: total) }

    public var shown: [FoundModel] { choices.filter { matches($0.name, $0.model) } }

    public var shownOthers: [OtherModel] { others.filter { matches($0.name, $0.model) } }

    /// On Find the rows name their server, as several may run.
    public var withServer: Bool { tab == .find }

    /// Find looked and found no model at all.
    public var noneFound: Bool { tab == .find && found != nil && total == 0 }

    /// Added ones show checked.
    public func isSelected(_ model: FoundModel) -> Bool {
        model.added || selected.contains(model.id)
    }

    public func canToggle(_ model: FoundModel) -> Bool {
        !model.added
    }

    public func toggle(_ model: FoundModel) {
        guard canToggle(model) else { return }
        if !selected.insert(model.id).inserted {
            selected.remove(model.id)
        }
    }

    /// Every model the search shows is chosen, on top of what was.
    public func chooseAll() {
        selected.formUnion(shown.filter(canToggle).map(\.id))
    }

    /// Nothing the search shows stays chosen.
    public func chooseNone() {
        selected.subtract(shown.map(\.id))
    }

    private var chosen: [FoundModel] {
        choices.filter { !$0.added && selected.contains($0.id) }
    }

    public var addTitle: String { LocalModelText.add(count: chosen.count) }

    public var canAdd: Bool { !chosen.isEmpty && !adding }

    /// Adds each server's chosen models, servers in the order listed; the key goes only with
    /// an address entered. The list is read after it either way, for the servers' counts.
    public func add() async throws {
        adding = true
        defer { adding = false }
        let key = tab == .address ? typedKey : nil
        var addresses: [String] = []
        for model in chosen where !addresses.contains(model.address) {
            addresses.append(model.address)
        }
        let chosen = chosen
        do {
            for address in addresses {
                try await store.add(
                    address: address, key: key,
                    models: chosen.filter { $0.address == address }.map(\.model))
            }
        } catch {
            await store.load()
            throw error
        }
        await store.load()
    }

    /// Starts the app's server, then looks again.
    public func start(_ app: LocalApp) async throws {
        try await store.start(app)
        try await find()
    }

    private var okCheck: LocalCheck? {
        check.flatMap { $0.ok ? $0 : nil }
    }

    /// Whether the search shows the model: any part of its name or of the server's id for it.
    private func matches(_ name: String, _ model: String) -> Bool {
        let wanted = query.trimmingCharacters(in: .whitespaces).lowercased()
        return wanted.isEmpty || name.lowercased().contains(wanted)
            || model.lowercased().contains(wanted)
    }

    private var trimmedAddress: String {
        address.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private var typedKey: String? {
        let key = key.trimmingCharacters(in: .whitespacesAndNewlines)
        return key.isEmpty ? nil : key
    }
}
