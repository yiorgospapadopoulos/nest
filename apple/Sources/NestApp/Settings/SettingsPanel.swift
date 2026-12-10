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
        SheetCloseButton(label: "Close settings", kind: .soft) { shell.closeSettings() }
            .foregroundStyle(Palette.t2)
            .padding(12)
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

/// A category sidebar with a search field and the projects, and the chosen page beside it,
/// in the app's accent and mode.
struct SettingsView: View {
    @Environment(Shell.self) private var shell
    @Environment(\.reducedMotion) private var reduceMotion

    var body: some View {
        let settings = shell.settings
        HStack(spacing: 0) {
            SettingsSidebar()
                .frame(width: 216)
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
        .preferredColorScheme(settings.theme.colorScheme)
        // Each opening of the panel is a new visit: what was new during the last one shows no
        // badge now, and the Features row's count is current from the start.
        .task {
            shell.model.features.beginVisit()
            try? await shell.model.features.load()
        }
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

extension SettingsPage {
    /// The sidebar's and header's symbol for a page that is not a project; Agents and
    /// Pixies draw their own glyphs instead.
    var symbol: String {
        switch self {
        case .general: "gearshape"
        case .appearance: "circle.lefthalf.filled"
        case .notifications: "bell"
        case .agents: "cpu"
        case .computer: Icon.pointer
        case .terminal: "terminal"
        case .usage: "chart.bar"
        case .performance: "gauge.with.needle"
        case .storage: "internaldrive"
        case .pixies: "face.smiling"
        case .accounts: "person.crop.circle"
        case .devices: "laptopcomputer.and.iphone"
        case .shortcuts: "keyboard"
        case .configuration: "slider.horizontal.3"
        case .features: "book"
        case .project: "folder"
        case .addProject: "plus"
        }
    }
}

/// A page's icon: a project's own, else its symbol.
struct SettingsPageIcon: View {
    let page: SettingsPage
    var size = 14.0
    @Environment(Shell.self) private var shell

    var body: some View {
        switch page {
        case .project(let name):
            ProjectIcon(project: name, repo: shell.app.repo(name), size: size + 2)
        case .pixies:
            PixieGlyph(side: size + 2)
        case .agents:
            RobotGlyph(side: size + 2)
        default:
            Image(systemName: page.symbol)
                .font(.system(size: size - 2))
                .foregroundStyle(Palette.t2)
                .frame(width: size + 2, height: size + 2)
        }
    }
}

private struct SettingsSidebar: View {
    @Environment(Shell.self) private var shell

    var body: some View {
        @Bindable var shell = shell
        let listed = SettingsPage.listed(
            projects: shell.app.repos.map(\.name), query: shell.settingsQuery,
            features: shell.model.features.labels)
        VStack(alignment: .leading, spacing: 0) {
            SearchField(text: $shell.settingsQuery)
                .padding(.horizontal, 10)
                .padding(.top, 14)
                .padding(.bottom, 8)
            ScrollView {
                VStack(alignment: .leading, spacing: 1) {
                    ForEach(listed.pages, id: \.self) { page in
                        SidebarItem(page: page)
                    }
                    if !listed.projects.isEmpty {
                        Text("Projects")
                            .font(.ui(10.5, .medium))
                            .foregroundStyle(Palette.t3)
                            .padding(.horizontal, 8)
                            .padding(.top, 12)
                            .padding(.bottom, 4)
                        ForEach(listed.projects, id: \.self) { page in
                            SidebarItem(page: page)
                        }
                    }
                    if listed.pages.isEmpty && listed.projects.isEmpty {
                        Text("No matches")
                            .font(.ui(10.5, .medium))
                            .foregroundStyle(Palette.t3)
                            .padding(8)
                    }
                }
                .padding(.horizontal, 8)
                .padding(.bottom, 8)
            }
            .scrollIndicators(.never)
            Separator()
            ServiceFooter()
        }
    }
}

private struct SearchField: View {
    @Binding var text: String

    var body: some View {
        HStack(spacing: 6) {
            Image(systemName: Icon.search)
                .font(.system(size: 10.5))
                .foregroundStyle(Palette.t3)
            TextField("", text: $text)
                .textFieldStyle(.plain)
                .font(.ui(TypeSize.ui))
                .overlay(alignment: .leading) {
                    Placeholder(text: "Search settings", shown: text.isEmpty)
                        .font(.ui(TypeSize.ui))
                }
                .accessibilityLabel("Search settings")
        }
        .padding(.horizontal, 8)
        .frame(height: 26)
        .background(Palette.soft, in: .rounded(7))
    }
}

private struct SidebarItem: View {
    let page: SettingsPage
    @Environment(Shell.self) private var shell

    var body: some View {
        let selected = shell.settingsPage == page
        Button {
            shell.openSettings(page)
        } label: {
            HStack(spacing: 8) {
                SettingsPageIcon(page: page)
                Text(page.title)
                    .font(.ui(TypeSize.ui))
                    .lineLimit(1)
                    .truncationMode(.tail)
                Spacer(minLength: 0)
                if page == .features {
                    NewFeaturesMark(count: shell.model.features.newCount)
                }
            }
            .padding(.horizontal, 8)
            .frame(height: 26)
            .contentShape(Rectangle())
            .listRow(selected: selected, radius: 6)
        }
        .buttonStyle(.plain)
        .pointerStyle(.link)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}

/// The Features row's count and dot in the run colour while anything is new (B103).
private struct NewFeaturesMark: View {
    let count: Int

    var body: some View {
        if count > 0 {
            HStack(spacing: 6) {
                Text("\(count)")
                    .font(.ui(11))
                    .monospacedDigit()
                Circle().frame(width: 6, height: 6)
            }
            .foregroundStyle(StatusTone.running.color)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("\(count) new")
        }
    }
}

/// Whether the Nest service answers.
private struct ServiceFooter: View {
    @Environment(Shell.self) private var shell

    var body: some View {
        let connected = shell.app.connection == .connected
        HStack(spacing: 8) {
            StatusDot(tone: connected ? .review : .waiting, size: 7)
            Text(connected ? "Nest service running" : "Nest service not connected")
                .lineLimit(1)
        }
        .font(.ui(TypeSize.meta))
        .foregroundStyle(Palette.t2)
        .padding(.horizontal, 14)
        .frame(height: 38)
    }
}

/// The page's sticky header and its scrolling body, up to 720 points wide, or 836 for Usage's
/// charts.
private struct SettingsDetail: View {
    @Environment(Shell.self) private var shell

    var body: some View {
        let page = currentPage
        VStack(spacing: 0) {
            HStack(spacing: 10) {
                SettingsPageIcon(page: page, size: 16)
                VStack(alignment: .leading, spacing: 1) {
                    Text(page.title).font(.ui(15, .semibold))
                    if case .project(let name) = page, let repo = shell.app.repo(name) {
                        Text(repo.path)
                            .font(.mono(TypeSize.meta))
                            .foregroundStyle(Palette.t2)
                            .lineLimit(1)
                            .truncationMode(.middle)
                            .textSelection(.enabled)
                    }
                }
                Spacer(minLength: 0)
            }
            .padding(.horizontal, 28)
            .padding(.top, 18)
            .padding(.bottom, 12)
            .overlay(alignment: .bottom) { Separator() }
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    pageBody(page)
                }
                .frame(maxWidth: page == .usage ? 836 : 720, alignment: .leading)
                .padding(.horizontal, 28)
                .padding(.top, 6)
                .padding(.bottom, 40)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .scrollIndicators(.automatic)
            .id(page)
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
        case .agents: AgentsPage()
        case .computer: ComputerPage()
        case .terminal: TerminalAgentsPage()
        case .usage: UsagePage()
        case .performance: PerformancePage()
        case .storage: StoragePage()
        case .pixies: PixiesPage()
        case .accounts: AccountsPage()
        case .devices: DevicesPage()
        case .shortcuts: ShortcutsPage()
        case .configuration: ConfigurationView()
        case .features: FeaturesPage()
        case .project(let name): ProjectPage(project: name)
        case .addProject: AddProjectPage()
        }
    }
}

// MARK: Rows

/// A small grey section title over its rows; rows are separated by thin lines.
struct SettingsSection<Content: View>: View {
    let title: String
    /// Rows draw their own lines; other content, such as a list, goes in bare.
    var bare = false
    /// The title at the size of the Usage page's own headings (B177.8.9).
    var large = false
    /// What the title means, shown while the pointer rests on it (B173).
    var help: String?
    /// A quiet note at the title's far end, with its symbol, such as "Drag to reorder".
    var hint: (symbol: String, text: String)?
    /// A quiet link at the title's far end to a related page (B173).
    var link: (text: String, action: @MainActor () -> Void)?
    @ViewBuilder let content: () -> Content

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            if !title.isEmpty {
                HStack(spacing: 4) {
                    Text(title)
                        .font(.ui(large ? TypeSize.callout : 11, .semibold))
                        .foregroundStyle(large ? Palette.t1 : Palette.t2)
                        .settingsHelp(help)
                    if let hint {
                        Spacer(minLength: 8)
                        Image(systemName: hint.symbol).font(.system(size: 9))
                        Text(hint.text).font(.ui(11))
                    }
                    if let link {
                        Spacer(minLength: 8)
                        // At the title's size: LinkButtonStyle sets a row's.
                        Button(action: link.action) {
                            HoverReader { hovering in
                                Text(link.text)
                                    .font(.ui(11))
                                    .foregroundStyle(Palette.link)
                                    .underline(hovering)
                                    .contentShape(Rectangle())
                                    .pointerStyle(.link)
                            }
                        }
                        .buttonStyle(.plain)
                    }
                }
                .foregroundStyle(Palette.t3)
                .padding(.bottom, 6)
            }
            if bare {
                content()
            } else {
                VStack(alignment: .leading, spacing: 0) { content() }
                    .overlay(alignment: .top) { Separator() }
            }
        }
        .padding(.top, 18)
    }
}

/// A label on the left, after an optional leading view such as a grip, and its control on
/// the right, over a thin line.
struct SettingsRow<Leading: View, Control: View>: View {
    let label: String
    /// What the label means, shown while the pointer rests on it (B173).
    var help: String?
    @ViewBuilder let leading: () -> Leading
    @ViewBuilder let control: () -> Control

    var body: some View {
        HStack(spacing: 16) {
            HStack(spacing: 8) {
                leading()
                Text(label)
                    .font(.ui(TypeSize.ui, .medium))
                    .fixedSize(horizontal: false, vertical: true)
                    .settingsHelp(help)
            }
            Spacer(minLength: 8)
            HStack(spacing: 6) { control() }
        }
        .padding(.vertical, 7)
        .frame(minHeight: 36)
        .overlay(alignment: .bottom) { Separator() }
    }
}

extension SettingsRow where Leading == EmptyView {
    init(label: String, help: String? = nil, @ViewBuilder control: @escaping () -> Control) {
        self.init(label: label, help: help, leading: { EmptyView() }, control: control)
    }
}

extension View {
    /// Plain text shown while the pointer rests here, with no mark of its own (B173).
    @ViewBuilder func settingsHelp(_ text: String?) -> some View {
        if let text {
            help(text)
        } else {
            self
        }
    }
}

/// A list row: an icon, a title with an optional line under it, and its controls.
struct SettingsListRow<Leading: View, Trailing: View>: View {
    let title: String
    /// The title in its own fonts, such as a server's app and address (B174); `title` stays
    /// its plain words.
    var styledTitle: Text?
    var detail: String?
    var mono = false
    /// A line under the detail in the wait colour, with the warning sign (B106).
    var warning: String?
    /// Greys all but the controls, such as a model whose server is not running (B174).
    var dimmed = false
    /// While set, the title is a field that edits it in place, starting from `initial`;
    /// `done` gets the text, or nil when cancelled.
    var rename: (initial: String, done: (String?) -> Void)?
    @ViewBuilder let leading: () -> Leading
    @ViewBuilder let trailing: () -> Trailing

    var body: some View {
        HStack(spacing: 10) {
            leading().opacity(dimmed ? 0.45 : 1)
            VStack(alignment: .leading, spacing: 1) {
                if let rename {
                    InlineField(
                        label: "Name", initial: rename.initial, font: .ui(TypeSize.ui, .medium),
                        center: false, done: rename.done
                    )
                    .frame(maxWidth: 220)
                } else if let styledTitle {
                    styledTitle.lineLimit(1).accessibilityLabel(title)
                } else {
                    Text(title).font(.ui(TypeSize.ui, .medium)).lineLimit(1)
                }
                if let detail {
                    Text(detail)
                        .font(mono ? .mono(TypeSize.meta) : .ui(TypeSize.meta))
                        .foregroundStyle(Palette.t3)
                        .lineLimit(2)
                        .truncationMode(.middle)
                }
                if let warning {
                    WarningLine(text: warning)
                }
            }
            .opacity(dimmed ? 0.45 : 1)
            Spacer(minLength: 8)
            HStack(spacing: 6) { trailing() }
        }
        .padding(.vertical, 8)
        .overlay(alignment: .bottom) { Separator() }
    }
}

/// A boxed checkmark, filled while on: several of many, such as what the top bar shows.
struct SettingsCheckBox: View {
    let on: Bool

    var body: some View {
        ZStack {
            RoundedRectangle(cornerRadius: 4)
                .fill(on ? Palette.t1 : Color.clear)
            RoundedRectangle(cornerRadius: 4)
                .strokeBorder(on ? Palette.t1 : Palette.t3, lineWidth: 1.5)
            Image(systemName: Icon.check)
                .font(.system(size: 10, weight: .bold))
                .foregroundStyle(Palette.windowOpaque)
                .opacity(on ? 1 : 0)
        }
        .frame(width: 16, height: 16)
    }
}

/// A ring, thick while on, so its centre reads as a dot: one of many, such as the account
/// chats run on (B173).
struct SettingsRadio: View {
    let on: Bool

    var body: some View {
        Circle()
            .strokeBorder(on ? Palette.t1 : Palette.t3, lineWidth: on ? 4.5 : 1.5)
            .frame(width: 14, height: 14)
    }
}

/// A list's square badge: a letter or two, or a symbol.
struct SettingsBadge: View {
    var text: String?
    var symbol: String?

    var body: some View {
        Group {
            if let symbol {
                Image(systemName: symbol).font(.system(size: 11))
            } else {
                Text(text ?? "").font(.ui(10.5, .semibold))
            }
        }
        .foregroundStyle(Palette.t2)
        .frame(width: 26, height: 26)
        .background(Palette.soft, in: .rounded(6))
    }
}

/// Text in the secondary colour beside a control, in mono for paths and addresses.
struct SettingsValue: View {
    let text: String
    var mono = false

    var body: some View {
        Text(text)
            .font(mono ? .mono(TypeSize.meta) : .ui(TypeSize.ui))
            .foregroundStyle(Palette.t2)
            .lineLimit(1)
            .truncationMode(.middle)
            .textSelection(.enabled)
    }
}

/// Small underlined tabs, such as a project page's.
struct SettingsTabs<Tab: Hashable>: View {
    let tabs: [(Tab, String)]
    let selection: Tab
    let select: (Tab) -> Void

    var body: some View {
        HStack(spacing: 4) {
            ForEach(tabs, id: \.0) { tab, title in
                let on = tab == selection
                Button {
                    select(tab)
                } label: {
                    Text(title)
                        .font(.ui(TypeSize.ui))
                        .foregroundStyle(on ? Palette.t1 : Palette.t2)
                        .padding(.horizontal, 10)
                        .padding(.vertical, 7)
                        .overlay(alignment: .bottom) {
                            Rectangle().fill(on ? Palette.t1 : .clear).frame(height: 2)
                        }
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .pointerStyle(.link)
                .accessibilityAddTraits(on ? .isSelected : [])
            }
            Spacer(minLength: 0)
        }
        .overlay(alignment: .bottom) { Separator() }
        .padding(.top, 8)
        .padding(.bottom, 4)
    }
}

/// A short failure line under a control.
struct SettingsFailure: View {
    let text: String

    var body: some View {
        Text(text)
            .font(.ui(TypeSize.meta))
            .foregroundStyle(StatusTone.failed.color)
            .textSelection(.enabled)
            .fixedSize(horizontal: false, vertical: true)
            .padding(.vertical, 6)
    }
}

extension Shell {
    /// Runs a settings change, saying in a toast when it fails.
    func settingsChange(_ failure: String, _ action: @escaping @MainActor () async throws -> Void) {
        Task {
            do {
                try await action()
            } catch {
                show(error, doing: failure)
            }
        }
    }
}
