import NestKit
import SwiftUI

/// The lists Instructions and tools opens over Settings, an engine's by its id.
enum ToolsSheet: Equatable {
    case connectors
    case plugins(String)
    case browse(String)
    case marketplaces(String)

    var title: String {
        switch self {
        case .connectors: "Connectors"
        case .plugins(let engine): "\(ConfigurationText.engineName(engine))'s plugins"
        case .browse(let engine): "\(ConfigurationText.engineName(engine))'s plugins to install"
        case .marketplaces(let engine): "\(ConfigurationText.engineName(engine))'s marketplaces"
        }
    }
}

struct ToolsSheetView: View {
    let sheet: ToolsSheet
    @Environment(Shell.self) private var shell

    var body: some View {
        SettingsSheetFrame(title: sheet.title, width: 640, close: { shell.toolsSheet = nil }) {
            switch sheet {
            case .connectors: ConnectorsList()
            case .plugins(ProviderInfo.claude): ClaudePluginRows()
            case .plugins: CodexPluginRows()
            case .browse(ProviderInfo.claude): BrowseSection()
            case .browse: CodexBrowse()
            case .marketplaces(ProviderInfo.claude): MarketplacesSection()
            case .marketplaces: CodexMarketplaces()
            }
        } footer: {
        }
    }
}

/// A sheet's title, scrolling body, and footer ending in Close.
struct SettingsSheetFrame<Content: View, Footer: View>: View {
    let title: String
    var width = 560.0
    let close: () -> Void
    @ViewBuilder let content: () -> Content
    @ViewBuilder let footer: () -> Footer

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(title)
                .font(.ui(TypeSize.body, .semibold))
                .padding(.bottom, 12)
                .accessibilityAddTraits(.isHeader)
            ScrollView {
                VStack(alignment: .leading, spacing: 0, content: content)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            .frame(maxHeight: 520)
            HStack(spacing: 8) {
                Spacer(minLength: 0)
                footer()
                Button("Close", action: close).buttonStyle(.nest(.soft, height: 30))
            }
            .padding(.top, 14)
        }
        .foregroundStyle(Palette.t1)
        .padding(20)
        .frame(width: width)
        .sheetSurface()
    }
}
