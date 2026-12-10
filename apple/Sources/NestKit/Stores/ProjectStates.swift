import Observation

/// What the window around a project's workspace shows of its state: its side bars, its open
/// cards and its view.
public struct ProjectChrome: Sendable, Hashable {
    public var leftCollapsed: Bool
    public var rightCollapsed: Bool
    public var openCards: Set<RightCard>
    public var view: ProjectView

    init(_ state: ProjectState = ProjectState()) {
        leftCollapsed = state.leftCollapsed
        rightCollapsed = state.rightCollapsed
        openCards = state.openCards
        view = state.view
    }
}

/// Every project's state, its parts observed on their own: splitting, resizing, opening or
/// closing a pane wakes that project's workspace and the rows of the chats it moved, and
/// not the sidebar, the panels, the island or another project.
@MainActor @Observable
final class ProjectStates {
    /// The projects with a state.
    private(set) var names: Set<String> = []
    /// Kept after a project goes, as a view may still be watching for it to come back.
    @ObservationIgnored private var cells: [String: ProjectCell] = [:]

    /// The whole state; reading it wakes for any change in the project.
    subscript(name: String) -> ProjectState? {
        get { names.contains(name) ? cell(name).state : nil }
        set {
            cell(name).change(to: newValue ?? ProjectState())
            if names.contains(name) != (newValue != nil) {
                if newValue == nil {
                    names.remove(name)
                } else {
                    names.insert(name)
                }
            }
        }
    }

    /// The project's parts; those of a project without a state are a new one's.
    func cell(_ name: String) -> ProjectCell {
        if let cell = cells[name] {
            return cell
        }
        let cell = ProjectCell()
        cells[name] = cell
        return cell
    }
}

@MainActor @Observable
final class ProjectCell {
    private(set) var state = ProjectState()
    private(set) var chrome = ProjectChrome()
    /// The panes in the workspace, wherever they are.
    private(set) var panes: Set<String> = []
    /// The pane the user is on: the maximized one, else the focused one.
    private(set) var shownPane: String?
    /// How each open chat's sidebar row shows.
    @ObservationIgnored private let rows = PerChat<PaneRowState>()

    func row(of chat: String) -> PaneRowState {
        rows[chat] ?? .closed
    }

    func change(to new: ProjectState) {
        guard new != state else { return }
        state = new
        let chrome = ProjectChrome(new)
        if chrome != self.chrome {
            self.chrome = chrome
        }
        let panes = Set(new.layout.leaves)
        if panes != self.panes {
            self.panes = panes
        }
        let shown = new.layout.maximized ?? new.layout.focused
        if shown != shownPane {
            shownPane = shown
        }
        rows.replace(
            with: Dictionary(uniqueKeysWithValues: panes.map { ($0, new.layout.rowState(of: $0)) }))
    }
}
