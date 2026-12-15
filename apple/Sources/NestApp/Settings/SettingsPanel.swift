import AppKit
import NestKit
import SwiftUI

/// Settings inside the window (B118): a large panel over the dimmed chats, which stay mounted
/// underneath, so that it stays in the window's own space. Esc, Cmd-W, the X or a click on
/// the dim close it; the sheets of its pages sit over all of it.
struct SettingsPanel: View {
    private static let maxSize = CGSize(width: 1080, height: 820)

    @Environment(Shell.self) private var shell
    @Environment(AppController.self) private var controller

    var body: some View {
        // A sheet of Settings or over the window takes VoiceOver from the panel.
        let covered =
            shell.overlay != nil || shell.settingsSheetOpen || controller.pairing != nil
        ZStack {
            Palette.scrim
                .ignoresSafeArea()
                .contentShape(Rectangle())
                .onTapGesture { shell.closeSettings() }
                .accessibilityHidden(true)
            SettingsView()
                .overlay(alignment: .topTrailing) { closeButton }
                .clipShape(.rounded(Radius.sheet))
                .sheetSurface()
                .modal("Settings")
                .accessibilityHidden(covered)
                .frame(maxWidth: Self.maxSize.width, maxHeight: Self.maxSize.height)
                .padding(.horizontal, 48)
                .padding(.vertical, 32)
            SettingsSheets()
            // Esc closes the topmost thing only: a sheet has its own.
            if shell.overlay == nil, !shell.settingsSheetOpen, controller.pairing == nil {
                Button("Close") { shell.closeSettings() }
                    .keyboardShortcut(.cancelAction)
                    .opacity(0)
                    .frame(width: 0, height: 0)
                    .accessibilityHidden(true)
            }
        }
    }

    private var closeButton: some View {
        SheetCloseButton(label: "Close settings", kind: .plain) { shell.closeSettings() }
            // In the page's header, its glyph on the page's right margin.
            .frame(height: SettingsDetail.headerHeight)
            .padding(.trailing, 22)
    }
}

/// The sheets Settings' pages open.
struct SettingsSheets: View {
    var body: some View {
        ZStack {
            ConfigurationModals()
            PairDaemonModal()
            AddLocalModal()
            SetupSheets()
        }
    }
}

/// The list of pages and the chosen page beside it, in the app's accent and mode.
struct SettingsView: View {
    @Environment(Shell.self) private var shell
    @Environment(\.reducedMotion) private var reduceMotion

    var body: some View {
        let settings = shell.settings
        HStack(spacing: 0) {
            SettingsSidebar()
                .frame(width: SettingsSidebar.width)
                .background(Palette.side)
            Separator(axis: .vertical)
            SettingsDetail()
        }
        .background(Palette.windowOpaque)
        .ignoresSafeArea()
        .overlay(alignment: .top) {
            if let toast = shell.toast {
                ToastView(toast: toast)
                    .padding(.top, 14)
                    .transition(.dropIn(reduceMotion: reduceMotion))
            }
        }
        .foregroundStyle(Palette.t1)
        .environment(\.accentColors, AccentColors(accent: settings.accent))
        .environment(\.settingsLook, true)
        .preferredColorScheme(settings.theme.colorScheme)
    }
}

extension ThemeMode {
    var colorScheme: ColorScheme? {
        switch self {
        case .auto: nil
        case .light: .light
        case .dark: .dark
        }
    }
}

/// The page's header, 50 points high, and its scrolling body.
struct SettingsDetail: View {
    static let headerHeight = 50.0
    @Environment(Shell.self) private var shell

    var body: some View {
        let page = currentPage
        VStack(spacing: 0) {
            header(page)
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    pageBody(page)
                }
                .padding(.horizontal, 40)
                // With a heading's own room above it.
                .padding(.top, -10)
                .padding(.bottom, 56)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .scrollIndicators(.automatic)
            .id(page)
        }
    }

    private func header(_ page: SettingsPage) -> some View {
        HStack(spacing: 8) {
            if let parent = page.parent {
                Button {
                    shell.openSettings(parent)
                } label: {
                    HStack(spacing: 6) {
                        Image(systemName: Icon.chevronLeft)
                            .font(.system(size: 10, weight: .medium))
                        Text(parent.title).font(.ui(17))
                    }
                    .foregroundStyle(Palette.t2)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .pointerStyle(.link)
                .help("Back to \(parent.title)")
                .accessibilityLabel("Back to \(parent.title)")
            }
            let repo: Repo? =
                if case .project(let name) = page { shell.app.repo(name) } else { nil }
            if let repo {
                ProjectIcon(project: repo.name, repo: repo, size: 16)
            }
            Text(page.title)
                .font(.ui(17, .bold))
                .lineLimit(1)
                .accessibilityAddTraits(.isHeader)
            if let repo {
                ProjectTabs(repo: repo).padding(.leading, 12)
            }
            Spacer(minLength: 16)
            tools(page)
        }
        .padding(.leading, 40)
        // Room for the panel's close button.
        .padding(.trailing, 60)
        .frame(height: Self.headerHeight)
        .overlay(alignment: .bottom) { Separator() }
    }

    /// What acts on the whole page, beside the close button.
    @ViewBuilder private func tools(_ page: SettingsPage) -> some View {
        switch page {
        case .shortcuts: RestoreShortcuts()
        case .performance: PerformanceTools()
        case .tools:
            Text(ConfigurationText.about)
                .font(.ui(TypeSize.button))
                .foregroundStyle(Palette.t2)
                .lineLimit(1)
        default: EmptyView()
        }
    }

    /// A removed project's page falls back to General.
    private var currentPage: SettingsPage {
        if case .project(let name) = shell.settingsPage, shell.app.repo(name) == nil {
            return .general
        }
        return shell.settingsPage
    }

    @ViewBuilder private func pageBody(_ page: SettingsPage) -> some View {
        switch page {
        case .general: GeneralPage()
        case .appearance: AppearancePage()
        case .notifications: NotificationsPage()
        case .shortcuts: ShortcutsPage()
        case .accounts: AccountsPage()
        case .usage: UsagePage()
        case .chats: ChatsPage()
        case .pixies: PixiesPage()
        case .permissions: PermissionsPage()
        case .tools: ConfigurationView()
        case .devices: DevicesPage()
        case .apps: AppsPage()
        case .storage: StoragePage()
        case .about: AboutPage()
        case .performance: PerformancePage()
        case .project(let name): ProjectPage(project: name)
        case .addProject: AddProjectPage()
        }
    }
}
