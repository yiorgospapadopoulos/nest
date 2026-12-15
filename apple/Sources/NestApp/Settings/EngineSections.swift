import NestKit
import SwiftUI

/// An engine's own setup in Instructions and tools: what it takes from Shared, what Shared
/// lacks of its, and its plugins, connectors and files.
struct EngineSection: View {
    let engine: EngineConfiguration
    @Environment(Shell.self) private var shell

    var body: some View {
        let store = shell.model.configuration
        let missing = ConfigurationText.missing(engine.missingFromShared)
        VStack(alignment: .leading, spacing: 0) {
            heading
            UsesSharedRow(engine: engine)
            if let missing {
                SettingsRow(label: "Not in Shared yet", middle: { Text(missing).lineLimit(1) }) {
                    Button("Copy to Shared") {
                        shell.settingsChange("Could not read what the copy would do") {
                            try await store.startCopy(engine.id)
                        }
                    }
                    .buttonStyle(.nest(.soft))
                    .accessibilityLabel(ConfigurationText.copyTitle(engine.id))
                }
            }
            if let done = store.done, done.engine == engine.id {
                SettingsRow(
                    label: missing == nil ? "Shared matches \(engine.name)" : "Copied to Shared",
                    middle: {
                        Text(done.summary).fixedSize(horizontal: false, vertical: true)
                    }
                ) {
                    Button("Undo") {
                        shell.settingsChange("Could not undo the copy") {
                            try await store.undoCopy()
                        }
                    }
                    .buttonStyle(.nest(.soft))
                }
            }
            if engine.item(.plugins) != nil {
                PluginsRow(engine: engine)
            }
            if engine.item(.connectors) != nil {
                ConnectorsRow()
            }
            FilesRow(engine: engine)
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel(engine.name)
    }

    private var heading: some View {
        HStack(spacing: 8) {
            EngineMark(provider: engine.id, size: 16)
            SettingsTitle(title: engine.name)
                .settingsHelp(engine.account)
            Text(ConfigurationText.version(engine))
                .font(.ui(TypeSize.button))
                .foregroundStyle(Palette.t2)
                .help(ConfigurationText.versionHelp(engine))
            Spacer(minLength: 8)
            SettingsValue(text: ConfigurationText.shortPath(engine.configFolder), mono: true)
        }
        .settingsHeadingSpace()
    }
}

private struct UsesSharedRow: View {
    let engine: EngineConfiguration
    @Environment(Shell.self) private var shell

    var body: some View {
        let store = shell.model.configuration
        SettingsRow(
            label: "Uses shared",
            middle: {
                HStack(spacing: 18) {
                    ForEach(SharedItem.allCases, id: \.self) { item in
                        let value = engine.usesShared[item]
                        HStack(spacing: 7) {
                            Switch(isOn: value.on) {
                                shell.settingsChange("Could not change \(item.title)") {
                                    try await store.setUsesShared(
                                        engine: engine.id, item, on: !value.on)
                                }
                            }
                            .disabled(
                                value.fixed
                                    || store.busy.contains("uses:\(engine.id):\(item.rawValue)")
                            )
                            .accessibilityLabel("\(engine.name) uses shared \(item.title)")
                            Text(item.title).foregroundStyle(Palette.t1)
                        }
                        .settingsHelp(
                            value.fixed ? ConfigurationText.fixedCaption(engine.id, item) : nil)
                    }
                }
                .fixedSize()
            }
        ) {
        }
    }
}

/// The installed plugins by name, opening their list; Browse and Marketplaces beside them.
private struct PluginsRow: View {
    let engine: EngineConfiguration
    @Environment(Shell.self) private var shell

    var body: some View {
        let claude = engine.id == ProviderInfo.claude
        let (extensions, store) = (shell.model.extensions, shell.model.configuration)
        let names =
            claude
            ? extensions.plugins?.map(\.name)
            : store.codexPlugins?.filter(\.installed).map(\.name)
        let markets = claude ? extensions.marketplaces.count : store.codexMarketplaces.count
        SettingsRow(
            label: "Plugins",
            middle: {
                if let names, names.isEmpty {
                    Text("None")
                } else if let names {
                    QuietButton(title: names.joined(separator: ", ")) {
                        shell.toolsSheet = .plugins(engine.id)
                    }
                    .lineLimit(1)
                    .accessibilityLabel("\(engine.name)'s plugins")
                }
            }
        ) {
            QuietButton(title: markets > 0 ? "Marketplaces \(markets)" : "Marketplaces") {
                shell.toolsSheet = .marketplaces(engine.id)
            }
            .padding(.trailing, 4)
            Button("Browse") { shell.toolsSheet = .browse(engine.id) }
                .buttonStyle(.nest(.soft))
                .accessibilityLabel("Browse \(engine.name)'s plugins")
        }
        .task {
            if claude {
                try? await extensions.loadInstalled()
            } else {
                try? await store.loadCodexPlugins()
                try? await store.loadCodexMarketplaces()
            }
        }
    }
}

/// Claude's connectors with their state, opening their list.
private struct ConnectorsRow: View {
    /// How many the row names; the list has all of them.
    private static let shown = 4
    @Environment(Shell.self) private var shell

    var body: some View {
        let store = shell.model.connectors
        let more = store.connectors.count - Self.shown
        SettingsRow(
            label: "Connectors",
            middle: {
                Button {
                    shell.toolsSheet = .connectors
                } label: {
                    HoverReader { hovering in
                        FlowLayout(spacing: 14, lineSpacing: 6) {
                            if store.connectors.isEmpty {
                                Text("None yet")
                            }
                            ForEach(store.shown(Self.shown)) { connector in
                                HStack(spacing: 7) {
                                    StatusDot(tone: connector.state.tone, size: 6)
                                    Text(connector.summary).lineLimit(1)
                                }
                            }
                            if more > 0 {
                                Text("and \(more) more")
                            }
                        }
                        .foregroundStyle(hovering ? Palette.t1 : Palette.t2)
                        .padding(.vertical, 6)
                        .contentShape(Rectangle())
                    }
                }
                .buttonStyle(.plain)
                .pointerStyle(.link)
                .accessibilityLabel("Connectors")
            }
        ) {
        }
        .task { try? await store.load() }
    }
}

/// The engine's own files: each opens in the editor, or its folder in Finder.
private struct FilesRow: View {
    let engine: EngineConfiguration
    @Environment(Shell.self) private var shell

    var body: some View {
        let files = engine.items.filter { $0.kind != .plugins && $0.kind != .connectors }
        if !files.isEmpty {
            SettingsRow(
                label: "Files",
                middle: {
                    FlowLayout(spacing: 16, lineSpacing: 6) {
                        ForEach(files) { FileLink(item: $0, engine: engine) }
                    }
                    .padding(.vertical, 6)
                }
            ) {
            }
        }
    }
}

private struct FileLink: View {
    let item: EngineItem
    let engine: EngineConfiguration
    @Environment(Shell.self) private var shell

    var body: some View {
        let title = ConfigurationText.fileTitle(item, engine: engine.id)
        if let path = item.path {
            Button {
                if item.folder {
                    LocalOpen.folder(path)
                } else {
                    shell.editConfiguration(path, title: title, note: "\(engine.name) only")
                }
            } label: {
                HoverReader { hovering in
                    label(title, hovering: hovering).contentShape(Rectangle())
                }
            }
            .buttonStyle(.plain)
            .pointerStyle(.link)
            .help(ConfigurationText.fileHelp(item))
            // A folder opens in Finder on this Mac (B105); a file edits over the API.
            .localOnly(shell, when: item.folder, DaemonText.appsOff)
        } else {
            label(title, hovering: false).settingsHelp(item.detail)
        }
    }

    private func label(_ title: String, hovering: Bool) -> some View {
        HStack(spacing: 4) {
            Text(title).foregroundStyle(hovering ? Palette.t1 : Palette.t2)
            if let count = item.count {
                Text("\(count)").monospacedDigit().foregroundStyle(Palette.t1)
            }
        }
        .fixedSize()
    }
}
