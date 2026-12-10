import NestKit
import SwiftUI

/// A choice in the composer's options panel or in a model list.
enum OptionChoice: Hashable {
    case model
    case effort(Effort)
    case permission(PermissionMode)
    case sandbox
    case compact
    case compactAt(CompactAt)
    case back
    case entry(section: String, model: String)
    case localEngine(String)
    case addLocal
}

/// The arrows, Return, Space and Escape in a popover of choices, as `ChoiceGrid` moves them.
struct ChoiceKeys: ViewModifier {
    let grid: ChoiceGrid<OptionChoice>
    /// Where the arrows start while none was used yet.
    let start: OptionChoice?
    @Binding var cursor: OptionChoice?
    let choose: (OptionChoice) -> Void
    let leave: () -> Void
    @FocusState private var focused: Bool

    func body(content: Content) -> some View {
        content
            .focusable()
            .focused($focused)
            .focusEffectDisabled()
            .onAppear { focused = true }
            .onKeyPress(keys: [.upArrow, .downArrow, .leftArrow, .rightArrow]) { press in
                cursor = grid.moving(direction(press.key), from: cursor ?? start)
                return .handled
            }
            .onKeyPress(keys: [.return, .space]) { _ in
                guard let choice = cursor ?? start else { return .ignored }
                choose(choice)
                return .handled
            }
            .onKeyPress(.escape) {
                leave()
                return .handled
            }
    }

    private func direction(_ key: KeyEquivalent) -> ChoiceGrid<OptionChoice>.Direction {
        switch key {
        case .upArrow: .up
        case .leftArrow: .left
        case .rightArrow: .right
        default: .down
        }
    }
}

/// One line of a panel of choices: its name, what it means at the right, then its mark.
struct ChoiceRow: View {
    static let height = 26.0

    let title: String
    var note = ""
    var noteColor = Palette.t2
    var checked = false
    var disabled = false
    /// The arrows are on it.
    var current = false
    let pick: () -> Void
    @State private var hovering = false

    var body: some View {
        Button(action: pick) {
            HStack(spacing: 10) {
                Text(title)
                    .font(.ui(TypeSize.ui))
                    .foregroundStyle(Palette.t1)
                    .layoutPriority(1)
                Spacer(minLength: 0)
                if !note.isEmpty {
                    Text(note)
                        .font(.ui(TypeSize.meta))
                        .foregroundStyle(noteColor)
                }
                Image(systemName: Icon.check)
                    .font(.system(size: 9, weight: .semibold))
                    .foregroundStyle(Palette.t1)
                    .opacity(checked ? 1 : 0)
            }
            .lineLimit(1)
            .padding(.horizontal, 8)
            .frame(maxWidth: .infinity)
            .frame(height: Self.height)
            .background(
                checked ? Palette.selection : hovering && !disabled ? Palette.soft : .clear,
                in: .rounded(5)
            )
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .currentChoice(current)
        .disabled(disabled)
        .pointerStyle(disabled ? nil : .link)
        .onHover { hovering = $0 }
        .accessibilityLabel(note.isEmpty ? title : "\(title), \(note)")
        .accessibilityAddTraits(checked ? .isSelected : [])
    }
}

extension View {
    /// The ring around the choice the arrows are on.
    func currentChoice(_ on: Bool) -> some View {
        modifier(CurrentChoice(on: on))
    }
}

private struct CurrentChoice: ViewModifier {
    let on: Bool
    @Environment(\.accentColors) private var accent

    func body(content: Content) -> some View {
        content.overlay {
            if on {
                RoundedRectangle.rounded(5).strokeBorder(accent.focus, lineWidth: 2)
            }
        }
    }
}

/// A model's mark: its engine's, or a computer for one on the user's own server.
struct ModelMark: View {
    let provider: String
    let local: Bool
    var size = 14.0

    var body: some View {
        if local {
            Image(systemName: Icon.machine)
                .font(.system(size: size - 3))
                .frame(width: size, height: size)
                .accessibilityHidden(true)
        } else {
            EngineMark(provider: provider, size: size)
        }
    }
}

/// Which engine local chats run on and Add local model, after the composer's models.
struct LocalModelChoices {
    let hasModels: Bool
    let engine: String
    let setEngine: (String) -> Void
    let add: () -> Void
}

/// Every engine with its mark, name and plan (or why it cannot run) beside its models
/// (B177.8.12). A long list shows four models and scrolls by itself. Real models only (B94);
/// local ones weak at tools say so, and the one in use is greyed with why when its server is
/// stopped (B106).
struct EngineModelList: View {
    typealias Section = ModelListSection

    static let width = 400.0
    static let visibleModels = 4

    let sections: [Section]
    var local: LocalModelChoices?
    /// The choice the arrows are on.
    var cursor: OptionChoice?
    let pick: (Section, Section.Entry) -> Void

    var body: some View {
        let shown = sections.filter {
            $0.id != Section.localID || local != nil || !$0.entries.isEmpty
        }
        let ids = shown.map(\.id)
        VStack(spacing: 0) {
            ForEach(shown) { section in
                if section.id != ids.first {
                    Divider()
                }
                part(
                    mark: ModelMark(provider: section.provider, local: section.isLocal),
                    title: section.title, detail: section.detail
                ) {
                    if section.id != Section.localID || !section.entries.isEmpty {
                        models(section)
                    }
                    if section.id == Section.localID {
                        addLocal
                    }
                }
                .id(section.id)
            }
            if local != nil, !ids.contains(Section.localID) {
                Divider()
                part(
                    mark: ModelMark(provider: "", local: true),
                    title: LocalModelText.menuTitle, detail: ""
                ) { addLocal }
            }
            if let local, local.hasModels {
                Divider()
                part(mark: EmptyView(), title: LocalModelText.runsOnTitle, detail: "") {
                    ForEach(LocalModelText.engines, id: \.self) { engine in
                        ChoiceRow(
                            title: LocalModelText.engineName(engine),
                            checked: local.engine == engine,
                            current: cursor == .localEngine(engine)
                        ) { local.setEngine(engine) }
                    }
                }
            }
        }
    }

    /// The engine a panel scrolls to: the one the arrows are in, or the picked model's.
    var shownSection: String? {
        guard case .entry(let section, _) = cursor ?? current else { return nil }
        return section
    }

    private func part(
        mark: some View, title: String, detail: String, @ViewBuilder rows: () -> some View
    ) -> some View {
        HStack(alignment: .top, spacing: 10) {
            HStack(alignment: .top, spacing: 8) {
                mark
                VStack(alignment: .leading, spacing: 0) {
                    Text(title)
                        .font(.ui(TypeSize.ui))
                        .foregroundStyle(Palette.t1)
                    if !detail.isEmpty {
                        Text(detail)
                            .font(.ui(TypeSize.meta))
                            .foregroundStyle(Palette.t2)
                    }
                }
                .fixedSize(horizontal: false, vertical: true)
            }
            .padding(.top, 5)
            .frame(width: 104, alignment: .leading)
            VStack(spacing: 0) { rows() }
                .padding(.leading, -8)
        }
        .padding(EdgeInsets(top: 8, leading: 14, bottom: 8, trailing: 12))
        .accessibilityElement(children: .contain)
        .accessibilityLabel(title)
    }

    @ViewBuilder private func models(_ section: Section) -> some View {
        if section.entries.isEmpty {
            Text("Models unavailable")
                .font(.ui(TypeSize.ui))
                .foregroundStyle(Palette.t2)
                .padding(.leading, 8)
                .frame(maxWidth: .infinity, alignment: .leading)
                .frame(height: ChoiceRow.height)
        } else if section.entries.count <= Self.visibleModels {
            VStack(spacing: 0) { rows(section) }
        } else {
            FewRows(
                checked: section.entries.first(where: \.checked)?.id,
                cursor: cursorModel(in: section)
            ) { rows(section) }
        }
    }

    private func rows(_ section: Section) -> some View {
        ForEach(section.entries) { entry in
            ChoiceRow(
                title: entry.title, note: entry.note ?? "",
                noteColor: entry.warns ? StatusTone.waiting.color : Palette.t2,
                checked: entry.checked, disabled: entry.disabled,
                current: cursorModel(in: section) == entry.id
            ) { pick(section, entry) }
            .opacity(entry.disabled ? 0.5 : 1)
            .help(entry.detail)
            .id(entry.id)
        }
    }

    private func cursorModel(in section: Section) -> String? {
        guard case .entry(section.id, let model) = cursor else { return nil }
        return model
    }

    private var addLocal: some View {
        ChoiceRow(title: "\(LocalModelText.addTitle)…", current: cursor == .addLocal) {
            local?.add()
        }
        .opacity(local == nil ? 0 : 1)
        .frame(height: local == nil ? 0 : nil)
    }

    // MARK: Keyboard

    /// The choices top to bottom.
    var choices: [[OptionChoice]] {
        var rows: [[OptionChoice]] = []
        for section in sections {
            rows += section.entries.filter { !$0.disabled }
                .map { [.entry(section: section.id, model: $0.id)] }
            if section.id == Section.localID, local != nil {
                rows.append([.addLocal])
            }
        }
        guard let local else { return rows }
        if !sections.contains(where: { $0.id == Section.localID }) {
            rows.append([.addLocal])
        }
        return local.hasModels ? rows + LocalModelText.engines.map { [.localEngine($0)] } : rows
    }

    /// The model now, from which the arrows start.
    var current: OptionChoice? {
        for section in sections {
            if let entry = section.entries.first(where: \.checked) {
                return .entry(section: section.id, model: entry.id)
            }
        }
        return nil
    }

    func choose(_ choice: OptionChoice) {
        switch choice {
        case .entry(let id, let model):
            guard let section = sections.first(where: { $0.id == id }),
                let entry = section.entries.first(where: { $0.id == model })
            else { return }
            pick(section, entry)
        case .localEngine(let engine): local?.setEngine(engine)
        case .addLocal: local?.add()
        default: break
        }
    }
}

/// Four rows of a longer list, which scrolls by itself and opens on the checked one. Its
/// scroller is always drawn, as the system's hides until the list moves.
private struct FewRows<Rows: View>: View {
    let checked: String?
    let cursor: String?
    @ViewBuilder let rows: () -> Rows
    /// The scrolled share and the share in sight.
    @State private var position = ScrollPlace(top: 0, seen: 1)

    private let height = ChoiceRow.height * Double(EngineModelList.visibleModels)

    var body: some View {
        ScrollViewReader { proxy in
            ScrollView {
                VStack(spacing: 0) { rows() }
            }
            .scrollIndicators(.never)
            .frame(height: height)
            .onScrollGeometryChange(for: ScrollPlace.self) { geometry in
                let total = max(geometry.contentSize.height, 1)
                return ScrollPlace(
                    top: min(max(geometry.contentOffset.y / total, 0), 1),
                    seen: min(geometry.containerSize.height / total, 1))
            } action: { _, place in
                position = place
            }
            .overlay(alignment: .topTrailing) {
                Capsule()
                    .fill(Palette.t2.opacity(0.5))
                    .frame(width: 3, height: height * position.seen)
                    .offset(x: 6, y: height * position.top)
                    .allowsHitTesting(false)
                    .accessibilityHidden(true)
            }
            .onAppear { proxy.scrollTo(checked, anchor: .center) }
            .onChange(of: cursor) { _, cursor in
                if let cursor {
                    proxy.scrollTo(cursor)
                }
            }
        }
    }
}

private struct ScrollPlace: Equatable {
    let top: Double
    let seen: Double
}

/// The composer's model list on a button of its own, as Settings, a pixie's details and
/// Change model have it (B177.8.12); choosing a model closes it.
struct ModelPicker<Label: View>: View {
    let sections: [ModelListSection]
    var edge = Edge.bottom
    let pick: (ModelListSection, ModelListSection.Entry) -> Void
    @ViewBuilder let label: (_ open: Bool) -> Label
    @State private var open = false

    var body: some View {
        Button {
            open.toggle()
        } label: {
            label(open)
        }
        .popover(isPresented: $open, arrowEdge: edge) {
            ModelPopover(sections: sections) { section, entry in
                open = false
                pick(section, entry)
            } close: {
                open = false
            }
        }
    }
}

private struct ModelPopover: View {
    let sections: [ModelListSection]
    let pick: (ModelListSection, ModelListSection.Entry) -> Void
    let close: () -> Void
    @State private var cursor: OptionChoice?

    var body: some View {
        let list = EngineModelList(sections: sections, cursor: cursor, pick: pick)
        PanelScroll(target: list.shownSection) { list }
            .frame(width: EngineModelList.width)
            .modifier(
                ChoiceKeys(
                    grid: ChoiceGrid(rows: list.choices), start: list.current, cursor: $cursor,
                    choose: list.choose, leave: close))
    }
}

/// A panel as tall as its content up to a height, then it scrolls. The height is there in
/// the first layout: a popover that grows after it opens hangs off the screen's bottom.
struct PanelScroll<Content: View>: View {
    static var maxHeight: Double { 480 }
    /// The part to keep in view, by its id.
    var target: String?
    /// What stands above it in the popover.
    var header = 0.0
    @ViewBuilder let content: () -> Content
    @Environment(\.popoverRoom) private var room

    var body: some View {
        ScrollViewReader { proxy in
            ScrollView { content() }
                .scrollBounceBehavior(.basedOnSize)
                .onChange(of: target, initial: true) { _, target in
                    if let target {
                        proxy.scrollTo(target)
                    }
                }
        }
        .frame(maxHeight: min(Self.maxHeight, room - header))
        .fixedSize(horizontal: false, vertical: true)
    }
}

/// Keeps a popover whose content changes height at its button: macOS holds its top edge, so
/// one above its button would grow down over it and off the screen. This holds the edge at
/// the button, and the content gets the room there is on that side.
private struct PlacedPopover: ViewModifier {
    /// The button's middle in its window, from the top.
    let button: Double
    @State private var place: Place?

    private struct Place {
        let window: NSWindow
        let above: Bool
        /// The edge at the button, in the screen's coordinates.
        let edge: Double
        let room: Double
    }

    func body(content: Content) -> some View {
        content
            .environment(\.popoverRoom, place?.room ?? .infinity)
            .onReceive(NotificationCenter.default.publisher(for: NSPopover.didShowNotification)) {
                guard place == nil, let popover = $0.object as? NSPopover else { return }
                place = find(popover)
            }
            .onReceive(NotificationCenter.default.publisher(for: NSWindow.didResizeNotification)) {
                guard let place, $0.object as? NSWindow === place.window else { return }
                let frame = place.window.frame
                let origin = place.above ? place.edge : place.edge - frame.height
                if abs(frame.minY - origin) > 0.5 {
                    place.window.setFrameOrigin(NSPoint(x: frame.minX, y: origin))
                }
            }
    }

    private func find(_ popover: NSPopover) -> Place? {
        guard let window = popover.contentViewController?.view.window,
            let parent = window.parent, let screen = window.screen?.visibleFrame
        else { return nil }
        let above = window.frame.midY > parent.frame.maxY - button
        let edge = above ? window.frame.minY : window.frame.maxY
        let room = above ? screen.maxY - edge : edge - screen.minY
        return Place(
            window: window, above: above, edge: edge,
            room: room - (window.frame.height - popover.contentSize.height))
    }
}

extension EnvironmentValues {
    /// The height a popover's content can take where it opened.
    @Entry fileprivate var popoverRoom = Double.infinity
}

extension View {
    /// For the content of a popover that changes height while open; `button` is the middle
    /// of the button it belongs to, from its window's top.
    func keepsPopoverPlaced(button: Double) -> some View {
        modifier(PlacedPopover(button: button))
    }
}
