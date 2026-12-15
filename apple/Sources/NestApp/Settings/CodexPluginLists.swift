import NestKit
import SwiftUI

/// Codex's own installed plugins, each with Remove.
struct CodexPluginRows: View {
    @Environment(Shell.self) private var shell

    var body: some View {
        let store = shell.model.configuration
        let installed = (store.codexPlugins ?? []).filter(\.installed)
        VStack(alignment: .leading, spacing: 0) {
            if store.codexPlugins != nil, installed.isEmpty {
                PluginRow {
                    Text("No plugins of Codex's own").foregroundStyle(Palette.t3)
                }
            }
            ForEach(installed) { plugin in
                CodexPluginRow(plugin: plugin)
            }
        }
        .task { try? await store.loadCodexPlugins() }
    }
}

private struct CodexPluginRow: View {
    let plugin: CodexPlugin
    @Environment(Shell.self) private var shell

    var body: some View {
        let store = shell.model.configuration
        PluginRow {
            HStack(spacing: 0) {
                Text(plugin.name).font(.ui(TypeSize.ui, .medium))
                if let marketplace = plugin.marketplace {
                    Text(" · \(marketplace)").foregroundStyle(Palette.t3)
                }
            }
            .lineLimit(1)
            .layoutPriority(1)
            Text(plugin.description ?? "")
                .foregroundStyle(Palette.t3)
                .lineLimit(1)
                .frame(maxWidth: .infinity, alignment: .leading)
            if plugin.installed {
                Button("Remove") {
                    shell.settingsChange("Could not remove \(plugin.name)") {
                        try await store.uninstallCodexPlugin(plugin.id)
                    }
                }
                .buttonStyle(.nest(.danger))
                .disabled(store.busy.contains(plugin.id))
            } else {
                Button("Install") {
                    shell.settingsChange("Could not install \(plugin.name)") {
                        try await store.installCodexPlugin(plugin.id)
                    }
                }
                .buttonStyle(.nest())
                .disabled(store.busy.contains(plugin.id))
            }
        }
    }
}

struct CodexBrowse: View {
    @Environment(Shell.self) private var shell
    @State private var query = ""

    var body: some View {
        let store = shell.model.configuration
        let offered = (store.codexPlugins ?? []).filter { !$0.installed }
        VStack(alignment: .leading, spacing: 0) {
            TextField("Search Codex's plugins", text: $query)
                .textFieldStyle(.plain)
                .font(.ui(TypeSize.ui))
                .padding(.horizontal, 8)
                .frame(height: 24)
                .background(Palette.soft, in: .rounded(Radius.button))
                .padding(.vertical, 10)
                .accessibilityLabel("Search Codex's plugins")
            if store.codexPlugins != nil, offered.isEmpty {
                EmptyLine(
                    text: query.isEmpty ? "The marketplaces offer no plugins" : "No plugins match")
            }
            ForEach(offered) { plugin in
                CodexPluginRow(plugin: plugin)
            }
        }
        .task(id: query) {
            try? await store.loadCodexPlugins(query: query)
        }
    }
}

struct CodexMarketplaces: View {
    @Environment(Shell.self) private var shell
    @State private var source = ""

    var body: some View {
        let store = shell.model.configuration
        VStack(alignment: .leading, spacing: 0) {
            ForEach(store.codexMarketplaces) { marketplace in
                SettingsListRow(title: marketplace.name, detail: marketplace.path, mono: true) {
                    SettingsBadge(symbol: "shippingbox")
                } trailing: {
                    Button("Remove") {
                        shell.settingsChange("Could not remove \(marketplace.name)") {
                            try await store.removeCodexMarketplace(marketplace.name)
                        }
                    }
                    .buttonStyle(.nest(.danger))
                    .disabled(store.busy.contains(marketplace.name))
                }
            }
            HStack(spacing: 6) {
                CardField(placeholder: "URL, path or GitHub repo", text: $source, submit: add)
                Button("Add", action: add)
                    .buttonStyle(.nest())
                    .disabled(source.trimmingCharacters(in: .whitespaces).isEmpty)
            }
            .padding(.top, 10)
        }
        .task { try? await store.loadCodexMarketplaces() }
    }

    private func add() {
        let text = source
        let store = shell.model.configuration
        shell.settingsChange("Could not add the marketplace") {
            if try await store.addCodexMarketplace(text) {
                source = ""
            }
        }
    }
}
