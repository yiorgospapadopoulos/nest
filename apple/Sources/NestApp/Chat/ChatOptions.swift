import NestKit
import SwiftUI

/// What a chat runs with, or a new one will, and how each part changes.
@MainActor
struct ChatOptions {
    /// The draft's key, and the chat that runs, if any.
    let chat: String
    let live: String?
    /// A pixie's chat, whose page has these: only its context shows.
    let pixie: Bool
    let shell: Shell

    private var session: Session? { live.flatMap(shell.sessions.session) }
    private var draft: ComposerDraft? { isDraft ? shell.draft(for: chat) : nil }
    var isDraft: Bool { shell.isDraft(chat) }

    var provider: String? { shell.provider(forChat: chat) }
    var model: String? { isDraft ? draft?.model : session?.model }
    var effort: Effort? { isDraft ? draft?.effort : session?.effort }
    var catalog: ModelCatalog { shell.catalog(forChat: chat) }
    var modelName: String { catalog.label(for: model) }
    var runsLocal: Bool { shell.model.local.model(model) != nil }
    var levels: [Effort] { catalog.thinkingLevels(for: model) }
    /// Autopilot holds the chat in Bypass until it ends (B120).
    var locked: Bool { shell.onAutopilot(chat) }
    var mode: PermissionMode {
        if locked { return .bypassPermissions }
        return (isDraft ? draft?.permission : session?.permissionMode) ?? .default
    }
    /// Nil on an engine without a sandbox.
    var sandbox: Bool? { shell.sandbox(forChat: chat) }
    var context: SessionContext? { isDraft ? nil : session?.context }
    /// Nil where the engine compacts its own way.
    var compactAt: CompactAt? {
        context != nil && shell.supports(.compactWindow, chat: chat)
            ? CompactAt(session?.compactAt) : nil
    }

    var sections: [ModelListSection] {
        shell.providers.modelSections(
            claude: shell.agents.catalog, provider: provider, isDraft: isDraft
        ).map { ModelListSection($0, provider: provider, model: model) }
    }

    func pick(_ entry: ModelListSection.Entry, in section: ModelListSection) {
        let catalog = shell.providers.catalog(for: section.provider, claude: shell.agents.catalog)
        guard let info = catalog.info(for: entry.id) else { return }
        shell.setModel(info, on: section.provider, for: chat)
    }

    /// "Model: Opus 5.5, Thinking: Medium, Permission mode: Ask, Context 41 percent".
    var spoken: String {
        var parts: [String] = []
        if !pixie {
            let thinking = levels.isEmpty ? "not available" : effort?.label ?? "not set"
            parts = [
                "Model: \(modelName)", "Thinking: \(thinking)", "Permission mode: \(mode.label)",
            ]
        }
        if let context {
            parts.append("Context \(Int(context.percent.rounded())) percent")
        }
        return parts.joined(separator: ", ")
    }
}

/// The composer's one control for what a chat runs with (B177.8.12): model, thinking, mode
/// and context in a line that opens them all in a panel.
struct OptionsButton: View {
    let options: ChatOptions
    @State private var open = false
    @State private var hovering = false
    /// Its middle, from the window's top.
    @State private var middle = 0.0

    var body: some View {
        if !options.pixie || options.context != nil {
            Button {
                open.toggle()
            } label: {
                OptionsSummary(options: options)
                    .background(hovering || open ? Palette.selection : .clear, in: .rounded(6))
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .pointerStyle(.link)
            .onHover { hovering = $0 }
            .help(options.spoken)
            .accessibilityLabel(options.spoken)
            .onGeometryChange(for: Double.self) {
                $0.frame(in: .global).midY
            } action: {
                middle = $0
            }
            .popover(isPresented: $open, arrowEdge: .top) {
                OptionsPanel(options: options) { open = false }
                    .keepsPopoverPlaced(button: middle)
            }
        }
    }
}

/// The line itself. In a narrow pane it takes the short words, then gives up the percentage,
/// the thinking and the mode, whole, before the model's name is cut.
struct OptionsSummary: View {
    private enum Fit: Int, CaseIterable {
        case full, short, noPercent, noThinking, noMode
    }

    let options: ChatOptions

    var body: some View {
        ViewThatFits(in: .horizontal) {
            ForEach(Fit.allCases, id: \.self) { line($0) }
        }
        .font(.ui(TypeSize.button))
        .foregroundStyle(Palette.t2)
        .lineLimit(1)
        .frame(height: 28)
    }

    private func line(_ fit: Fit) -> some View {
        let full = fit == .full
        return HStack(spacing: full ? 6 : 7) {
            if !options.pixie {
                if !options.runsLocal {
                    EngineMark(provider: options.provider ?? ProviderInfo.claude, size: 13)
                }
                Text(full ? options.modelName : PaneFit.shortModel(options.modelName))
                    .foregroundStyle(Palette.t1)
                if fit.rawValue < Fit.noThinking.rawValue, !options.levels.isEmpty,
                    let effort = options.effort
                {
                    if full { dot }
                    Text(full ? effort.label : effort.shortLabel)
                }
                if fit != .noMode {
                    if full { dot }
                    Text(full ? options.mode.label : options.mode.shortLabel)
                        .foregroundStyle(modeColor)
                }
            }
            if let context = options.context {
                if full && !options.pixie { dot }
                ProgressRing(
                    value: context.percent / 100,
                    color: context.isHigh ? StatusTone.waiting.color : Palette.t2)
                if fit.rawValue < Fit.noPercent.rawValue {
                    Text(context.percentText)
                        .monospacedDigit()
                        .foregroundStyle(context.isHigh ? StatusTone.waiting.color : Palette.t2)
                }
            }
        }
        .padding(.horizontal, full ? 8 : 5)
    }

    private var dot: some View {
        Text("·").opacity(0.6)
    }

    private var modeColor: Color {
        options.locked
            ? StatusTone.failed.color
            : options.mode == .bypassPermissions ? StatusTone.waiting.color : Palette.t2
    }
}

/// Everything the summary names, in one panel: the model opens its list in the panel's place
/// and comes back, the rest is chosen where it stands. Escape leaves the model list, then
/// the panel.
struct OptionsPanel: View {
    static let width = 420.0
    private static let header = 34.0

    let options: ChatOptions
    /// Snapshots only: opens on the models.
    var startsOnModels = false
    let close: () -> Void
    @State private var choosesModel = false
    @State private var cursor: OptionChoice?

    var body: some View {
        Group {
            if choosesModel || startsOnModels {
                models
            } else {
                main
            }
        }
        .frame(width: Self.width)
    }

    // MARK: Models

    private var models: some View {
        let list = EngineModelList(
            sections: options.sections, local: localChoices, cursor: cursor
        ) { section, entry in
            options.pick(entry, in: section)
            show(models: false)
        }
        return VStack(spacing: 0) {
            Button {
                show(models: false)
            } label: {
                HStack(spacing: 6) {
                    Image(systemName: Icon.chevronLeft)
                        .font(.system(size: 9, weight: .semibold))
                        .foregroundStyle(Palette.t2)
                    Text("Model")
                        .font(.ui(TypeSize.ui, .medium))
                        .foregroundStyle(Palette.t1)
                    Spacer(minLength: 0)
                }
                .padding(.horizontal, 12)
                .frame(height: Self.header)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .currentChoice(cursor == .back)
            .pointerStyle(.link)
            .accessibilityLabel("Back")
            Divider()
            PanelScroll(target: list.shownSection, header: Self.header) { list }
        }
        .modifier(
            ChoiceKeys(
                grid: ChoiceGrid(rows: [[.back]] + list.choices), start: list.current ?? .back,
                cursor: $cursor
            ) { choice in
                if choice == .back {
                    show(models: false)
                } else {
                    list.choose(choice)
                }
            } leave: {
                show(models: false)
            })
    }

    private func show(models: Bool) {
        cursor = nil
        choosesModel = models
    }

    private var localChoices: LocalModelChoices {
        let shell = options.shell
        let local = shell.model.local
        return LocalModelChoices(
            hasModels: local.hasModels, engine: local.engine,
            setEngine: { engine in
                guard engine != local.engine else { return }
                shell.settingsChange("Could not change the engine") {
                    try await local.setEngine(engine)
                }
            },
            add: {
                close()
                shell.openAddLocal()
            })
    }

    // MARK: Everything else

    private var main: some View {
        PanelScroll {
            VStack(spacing: 0) {
                if !options.pixie {
                    field("Model") { modelRow }
                    Divider()
                    field("Thinking") { thinking }
                    Divider()
                    field("Permissions") { permissions }
                        .accessibilityLabel("Permission mode")
                    if let on = options.sandbox {
                        Divider()
                        field("Sandbox") { sandbox(on) }
                    }
                }
                if let context = options.context {
                    if !options.pixie { Divider() }
                    field("Context") { contextRow(context) }
                }
                if let compactAt = options.compactAt {
                    Divider()
                    field("Compact at") {
                        segments(
                            CompactAt.choices, picked: compactAt, label: \.label,
                            choice: OptionChoice.compactAt)
                    }
                }
            }
        }
        .modifier(
            ChoiceKeys(
                grid: ChoiceGrid(rows: rows, picked: picked), start: rows.first?.first,
                cursor: $cursor, choose: choose, leave: close))
    }

    private func field(_ title: String, @ViewBuilder content: () -> some View) -> some View {
        HStack(alignment: .top, spacing: 10) {
            Text(title)
                .font(.ui(TypeSize.button))
                .foregroundStyle(Palette.t2)
                .frame(width: 82, height: ChoiceRow.height, alignment: .leading)
                .accessibilityHidden(true)
            content()
                .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(EdgeInsets(top: 8, leading: 14, bottom: 8, trailing: 12))
        .accessibilityElement(children: .contain)
        .accessibilityLabel(title)
    }

    private var modelRow: some View {
        ModelRowButton(options: options, current: cursor == .model) { choose(.model) }
            .padding(.leading, -8)
    }

    @ViewBuilder private var thinking: some View {
        if options.levels.isEmpty {
            Text("Not available for this model")
                .font(.ui(TypeSize.ui))
                .foregroundStyle(Palette.t2)
                .frame(height: ChoiceRow.height)
        } else {
            segments(
                options.levels, picked: options.effort, label: \.label,
                choice: OptionChoice.effort)
        }
    }

    private var permissions: some View {
        VStack(spacing: 0) {
            ForEach(options.catalog.permissionModes(for: options.model), id: \.self) { mode in
                ChoiceRow(
                    title: mode.label, note: mode.summary,
                    noteColor: mode != .bypassPermissions
                        ? Palette.t2
                        : options.locked ? StatusTone.failed.color : StatusTone.waiting.color,
                    checked: mode == options.mode, disabled: options.locked,
                    current: cursor == .permission(mode)
                ) { choose(.permission(mode)) }
            }
        }
        .padding(.leading, -8)
        .opacity(options.locked ? 0.5 : 1)
    }

    private func sandbox(_ on: Bool) -> some View {
        HStack(spacing: 8) {
            Text("Commands run in the engine's own sandbox")
                .font(.ui(TypeSize.meta))
                .foregroundStyle(Palette.t2)
                .accessibilityHidden(true)
            Spacer(minLength: 0)
            Switch(isOn: on, accent: true) { choose(.sandbox) }
                .currentChoice(cursor == .sandbox)
                .accessibilityLabel("Sandbox")
        }
        .frame(height: ChoiceRow.height)
        .disabled(options.locked)
    }

    private func contextRow(_ context: SessionContext) -> some View {
        HStack(spacing: 7) {
            ProgressRing(
                value: context.percent / 100,
                color: context.isHigh ? StatusTone.waiting.color : Palette.t2)
            Text(context.detail)
                .font(.ui(TypeSize.ui))
                .monospacedDigit()
                .foregroundStyle(Palette.t1)
            Spacer(minLength: 8)
            Button("Compact") { choose(.compact) }
                .buttonStyle(NestButtonStyle(kind: .soft, height: ChoiceRow.height))
                .currentChoice(cursor == .compact)
        }
        .frame(height: ChoiceRow.height)
    }

    private func segments<Value: Hashable>(
        _ values: [Value], picked: Value?, label: KeyPath<Value, String>,
        choice: @escaping (Value) -> OptionChoice
    ) -> some View {
        HStack(spacing: 2) {
            ForEach(values, id: \.self) { value in
                SegmentButton(
                    title: value[keyPath: label], on: value == picked,
                    current: cursor == choice(value)
                ) { choose(choice(value)) }
            }
        }
        .padding(.leading, -9)
    }

    // MARK: Keyboard

    private var rows: [[OptionChoice]] {
        var rows: [[OptionChoice]] = []
        if !options.pixie {
            rows = [[.model], options.levels.map(OptionChoice.effort)]
            if !options.locked {
                rows += options.catalog.permissionModes(for: options.model)
                    .map { [.permission($0)] }
                if options.sandbox != nil {
                    rows.append([.sandbox])
                }
            }
        }
        if options.context != nil {
            rows.append([.compact])
        }
        if options.compactAt != nil {
            rows.append(CompactAt.choices.map(OptionChoice.compactAt))
        }
        return rows.filter { !$0.isEmpty }
    }

    private var picked: Set<OptionChoice> {
        var picked: Set<OptionChoice> = []
        if let effort = options.effort {
            picked.insert(.effort(effort))
        }
        if let compactAt = options.compactAt {
            picked.insert(.compactAt(compactAt))
        }
        return picked
    }

    private func choose(_ choice: OptionChoice) {
        let shell = options.shell
        switch choice {
        case .model: show(models: true)
        case .effort(let effort): shell.setEffort(effort, for: options.chat)
        case .permission(let mode): shell.setPermission(mode, for: options.chat)
        case .sandbox: shell.setSandbox(options.sandbox != true, for: options.chat)
        case .compact:
            close()
            if let live = options.live {
                shell.compact(live)
            }
        case .compactAt(let size):
            if let live = options.live {
                shell.setCompactAt(size, for: live)
            }
        case .back, .entry, .localEngine, .addLocal: break
        }
    }
}

/// The panel's Model line, which opens the list.
private struct ModelRowButton: View {
    let options: ChatOptions
    let current: Bool
    let open: () -> Void
    @State private var hovering = false

    var body: some View {
        Button(action: open) {
            HStack(spacing: 7) {
                ModelMark(
                    provider: options.provider ?? ProviderInfo.claude, local: options.runsLocal)
                Text(options.modelName)
                    .font(.ui(TypeSize.ui))
                    .lineLimit(1)
                Spacer(minLength: 0)
                Image(systemName: Icon.chevronRight)
                    .font(.system(size: 9, weight: .semibold))
                    .foregroundStyle(Palette.t2)
            }
            .foregroundStyle(Palette.t1)
            .padding(.horizontal, 8)
            .frame(height: ChoiceRow.height)
            .background(hovering ? Palette.soft : .clear, in: .rounded(5))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .currentChoice(current)
        .pointerStyle(.link)
        .onHover { hovering = $0 }
        .accessibilityLabel("Model: \(options.modelName)")
    }
}

private struct SegmentButton: View {
    let title: String
    let on: Bool
    let current: Bool
    let pick: () -> Void
    @State private var hovering = false

    var body: some View {
        Button(action: pick) {
            Text(title)
                .font(.ui(TypeSize.button, on ? .medium : .regular))
                .foregroundStyle(on ? Palette.t1 : Palette.t2)
                .lineLimit(1)
                .fixedSize()
                .padding(.horizontal, 9)
                .frame(height: ChoiceRow.height)
                .background(
                    on ? Palette.selection : hovering ? Palette.soft : .clear, in: .rounded(5)
                )
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .currentChoice(current)
        .pointerStyle(.link)
        .onHover { hovering = $0 }
        .accessibilityAddTraits(on ? .isSelected : [])
    }
}
