import NestKit
import SwiftUI

/// Settings > Usage (B177.8.9): every account's limits on a clock, the tokens of a day, week,
/// month or year by engine and model with what used them, then the usage settings.
struct UsagePage: View {
    @Environment(Shell.self) private var shell
    @State private var narrow = false

    var body: some View {
        VStack(alignment: .leading, spacing: 44) {
            LimitsSection(narrow: narrow)
            UsagePeriodView(narrow: narrow)
        }
        .padding(.top, 36)
        .frame(maxWidth: .infinity, alignment: .leading)
        .onGeometryChange(for: Bool.self) {
            $0.size.width < 600
        } action: {
            narrow = $0
        }
        .task { try? await shell.model.usage.loadPeriod() }
        TopBarSection()
    }
}

/// The limits, how fresh they are and how often the daemon asks for them (D031).
private struct LimitsSection: View {
    let narrow: Bool
    @Environment(Shell.self) private var shell
    @State private var resetting: EngineAccount?

    var body: some View {
        let accounts = shell.model.accounts.accounts
        let usage = shell.model.usage
        let groups = UsageMeter.allGroups(accounts, choice: shell.settings.usageMeter)
        let without = UsageMeter.enginesWithoutLimits(
            accounts, providers: shell.providers.providers)
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 16) {
                SettingsTitle(title: "Limits")
                Spacer(minLength: 0)
                UsageRefresh(groups: groups)
                HStack(spacing: 8) {
                    Text("Check limits").foregroundStyle(Palette.t2)
                    DropdownMenu(
                        title: UsageText.refreshInterval(usage.refreshMinutes)
                    ) {
                        ForEach(UsageText.refreshChoices, id: \.self) { minutes in
                            Button(UsageText.refreshInterval(minutes)) {
                                shell.settingsChange("Could not change the usage settings") {
                                    try await usage.setRefreshMinutes(minutes)
                                }
                            }
                        }
                    }
                    .disabled(usage.settings == nil)
                }
            }
            .padding(.bottom, 14)
            TimelineView(.everyMinute) { _ in
                LimitsTimelineView(groups: groups, now: usage.now(), narrow: narrow) { group in
                    resetting = accounts.first { $0.id == group.id }
                }
            }
            if !without.isEmpty {
                Separator().padding(.top, 10).padding(.bottom, 8)
                FlowLayout(spacing: 22) {
                    ForEach(without, id: \.self) { provider in
                        HStack(spacing: 7) {
                            EngineMark(provider: provider, size: 13)
                            Text(AccountText.engine(provider)).foregroundStyle(Palette.t2)
                        }
                    }
                    Text("No limits reported").foregroundStyle(Palette.t3)
                }
            }
        }
        .font(.ui(TypeSize.ui))
        .task { try? await usage.loadSettings() }
        .limitResetConfirmation($resetting)
    }
}

/// Which accounts the usage meter at the top right shows, and in which order, on this Mac
/// only (B98): a check per account, in the user's order; a click on the row toggles it, and
/// its grip, or Alt and the arrow keys, move it.
private struct TopBarSection: View {
    @Environment(Shell.self) private var shell
    @Environment(\.reducedMotion) private var reduceMotion
    @State private var drag: RowDrag?
    @State private var rowHeight = 36.0

    private struct RowDrag {
        let id: String
        let start: Int
        let translation: Double
    }

    var body: some View {
        let settings = shell.settings
        let entries = UsageMeter.entries(shell.model.accounts.accounts, choice: settings.usageMeter)
        let ids = entries.map(\.id)
        SettingsSection(title: "Top bar shows", help: UsageMeter.topBarHelp) {
            ForEach(Array(entries.enumerated()), id: \.element.id) { index, entry in
                let dragged = drag?.id == entry.id
                SettingsRow(
                    label: entry.name,
                    leading: {
                        Image(systemName: Icon.grip)
                            .font(.system(size: 10))
                            .foregroundStyle(Palette.t3)
                            .frame(width: 14, height: 20)
                            .contentShape(Rectangle())
                            .pointerStyle(.grabIdle)
                            .gesture(reorder(entry.id, at: index, ids: ids))
                            .help("Drag to reorder")
                            .accessibilityHidden(true)
                        EngineMark(provider: entry.provider, size: 12)
                            .foregroundStyle(Palette.t2)
                    }
                ) {
                    if !entry.detail.isEmpty {
                        Text(entry.detail)
                            .font(.ui(TypeSize.button))
                            .foregroundStyle(Palette.t2)
                    }
                    SettingsCheckBox(on: entry.shown)
                }
                .background(dragged ? Palette.windowOpaque : .clear)
                .onGeometryChange(for: Double.self) {
                    $0.size.height
                } action: {
                    rowHeight = $0
                }
                .offset(y: offset(of: index, dragged: dragged, count: ids.count))
                .zIndex(dragged ? 1 : 0)
                .animation(
                    dragged || reduceMotion ? nil : .smooth(duration: 0.18),
                    value: drag.map { target(of: $0, count: ids.count) }
                )
                .contentShape(Rectangle())
                .onTapGesture {
                    settings.setUsageMeter(entry.id, shown: !entry.shown, entries: entries)
                }
                .accessibilityElement(children: .combine)
                .accessibilityAddTraits(entry.shown ? [.isButton, .isSelected] : .isButton)
                .accessibilityLabel("Show \(entry.name) in the top bar")
                .accessibilityHint("Alt and the arrow keys move it")
                .keyboardActivatable {
                    settings.setUsageMeter(entry.id, shown: !entry.shown, entries: entries)
                }
                .onKeyPress(keys: [.upArrow, .downArrow]) { press in
                    guard press.modifiers.contains(.option) else { return .ignored }
                    let offset = press.key == .upArrow ? -1 : 1
                    settings.orderUsageMeter(UsageMeter.moved(ids, entry.id, by: offset))
                    return .handled
                }
            }
        }
        .task { try? await shell.model.accounts.load() }
    }

    private func target(of drag: RowDrag, count: Int) -> Int {
        TabReorder.target(
            from: drag.start, translation: drag.translation, step: rowHeight, count: count)
    }

    /// The dragged row follows the pointer; the rows it passes slide aside.
    private func offset(of index: Int, dragged: Bool, count: Int) -> Double {
        guard let drag else { return 0 }
        if dragged {
            return drag.translation
        }
        return TabReorder.offset(
            of: index, from: drag.start, to: target(of: drag, count: count), step: rowHeight)
    }

    private func reorder(_ id: String, at index: Int, ids: [String]) -> some Gesture {
        DragGesture(minimumDistance: 2, coordinateSpace: .global)
            .onChanged { value in
                drag = RowDrag(id: id, start: index, translation: value.translation.height)
            }
            .onEnded { value in
                let landing = RowDrag(id: id, start: index, translation: value.translation.height)
                withAnimation(reduceMotion ? nil : .smooth(duration: 0.18)) {
                    shell.settings.orderUsageMeter(
                        UsageMeter.moved(
                            ids, from: index, to: target(of: landing, count: ids.count)))
                    drag = nil
                }
            }
    }
}
