import NestKit
import SwiftUI

/// Settings > Performance (B115, B177.8.9): what a new chat's context holds, the turns of each
/// day, then every section's numbers against the previous run's. The daemon writes every label
/// and number, and the Mac app measures its own section.
struct PerformancePage: View {
    @Environment(Shell.self) private var shell

    var body: some View {
        let store = shell.model.performance
        VStack(alignment: .leading, spacing: 0) {
            if let failure = store.failure {
                SettingsFailure(text: failure)
            }
            if let view = store.view {
                content(view, neverRun: store.state == .neverRun)
            } else if store.failure == nil {
                Fireflies().padding(.vertical, 24)
            }
        }
        .font(.ui(TypeSize.ui))
        .monospacedDigit()
        .padding(.top, 34)
        .task {
            if store.measureMac == nil {
                store.measureMac = { [weak shell] in
                    guard let shell else { return [:] }
                    return try await MacPerfProbe.measure(shell)
                }
            }
            await store.load()
        }
    }

    @ViewBuilder private func content(_ view: PerfView, neverRun: Bool) -> some View {
        if neverRun {
            Text("Nothing measured yet. Run all measures every section on the daemon and this Mac.")
                .foregroundStyle(Palette.t2)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.vertical, 6)
        }
        let flow = view.section("context").flatMap(ContextFlow.init)
        if let flow {
            ContextFlowView(flow: flow)
        }
        let cells = cells(view, neverRun: neverRun)
        VStack(alignment: .leading, spacing: 36) {
            ForEach(Array(stride(from: 0, to: cells.count, by: 2)), id: \.self) { start in
                HStack(alignment: .top, spacing: 44) {
                    ForEach(start..<start + 2, id: \.self) { index in
                        VStack(alignment: .leading, spacing: 14) {
                            if cells.indices.contains(index) {
                                let cell = cells[index]
                                PerfSectionView(
                                    section: cell.section, flow: flow,
                                    legend: cell.section.id == "turns" && !neverRun)
                                if cell.changes {
                                    PerfChanges(changes: view.changes)
                                }
                            }
                        }
                        .frame(maxWidth: .infinity, alignment: .topLeading)
                    }
                }
            }
        }
        .padding(.top, 24)
    }

    /// The days and the turns first, with what changed under the turns; then the sections, what
    /// the context's drawing leaves out, and the ones for a closer look.
    private func cells(_ view: PerfView, neverRun: Bool) -> [(section: PerfSection, changes: Bool)]
    {
        let first = ["activity", "turns"]
        let rest = view.sections.filter { !first.contains($0.id) && $0.id != "context" }
        let sections =
            (first + [nil]).compactMap { $0.flatMap(view.section) }
            + rest.filter { !$0.advanced } + [view.section("context")].compactMap { $0 }
            + rest.filter(\.advanced)
        return sections.map { ($0, $0.id == "turns" && !neverRun) }
    }
}

/// The last run, Clear old runs and Run all, in the page's header.
struct PerformanceTools: View {
    @Environment(Shell.self) private var shell

    var body: some View {
        let store = shell.model.performance
        TimelineView(.periodic(from: .now, by: 60)) { context in
            Text(PerfText.header(store.view, measuringMac: store.measuringMac, now: context.date))
                .font(.ui(TypeSize.button))
                .foregroundStyle(Palette.t2)
                .monospacedDigit()
                .lineLimit(1)
        }
        Button("Clear old runs") {
            Task { await store.clearOldRuns() }
        }
        .buttonStyle(.nest(.soft))
        .disabled(store.isRunning || (store.view?.runs ?? 0) == 0)
        Button(store.isRunning ? "Running" : "Run all") {
            Task { await store.runAll() }
        }
        .buttonStyle(.nest(.primary))
        .disabled(store.isRunning || store.view == nil)
    }
}

/// A section's heading over its part of the page, 26 points high.
private struct PerfHeading<Trailing: View>: View {
    let title: String
    var help: String?
    @ViewBuilder let trailing: () -> Trailing

    var body: some View {
        HStack(spacing: 8) {
            SettingsTitle(title: title).settingsHelp(help)
            trailing()
        }
        .frame(height: 26)
    }
}

/// A section's title with its Run, then its days or its numbers, or why it has none.
private struct PerfSectionView: View {
    let section: PerfSection
    let flow: ContextFlow?
    let legend: Bool
    @Environment(Shell.self) private var shell

    var body: some View {
        let store = shell.model.performance
        let ran = section.ranAt != nil
        VStack(alignment: .leading, spacing: 0) {
            PerfHeading(
                title: section.series != nil && ran ? "Turns a day" : section.title,
                help: section.note
            ) { tools(store) }
            if let error = section.error {
                SettingsFailure(text: error)
            } else if !ran, !store.isRunning(section) {
                Text("Not run yet").foregroundStyle(Palette.t2).padding(.vertical, 6)
            }
            if ran {
                if let series = section.series {
                    PerfDays(series: series)
                    PerfAverages(metrics: section.metrics)
                } else {
                    ForEach(PerfRow.rows(metrics)) { PerfMetricRow(row: $0) }
                }
            }
        }
    }

    /// The drawing has the context's other numbers.
    private var metrics: [PerfMetric] {
        guard section.id == "context", let flow else { return section.metrics }
        return section.metrics.filter { !flow.shows($0) }
    }

    @ViewBuilder private func tools(_ store: PerformanceStore) -> some View {
        if section.live {
            Image(systemName: "bolt")
                .font(.system(size: 9))
                .foregroundStyle(Palette.t3)
                .help("A run uses a little of your Claude usage")
                .accessibilityLabel("Uses your Claude usage")
        }
        Spacer(minLength: 0)
        if legend {
            PerfLegend()
        }
        if store.isRunning(section) {
            Fireflies(height: 9).accessibilityLabel("Running")
        } else if section.runner != .unknown {
            Button {
                Task { await store.run(section) }
            } label: {
                Label("Run", systemImage: Icon.play)
            }
            .buttonStyle(.nest(.plain, height: 22))
            .disabled(!store.canRun(section))
            .accessibilityLabel("Run \(section.title)")
            .padding(.trailing, -6)
        }
    }
}

/// What the track's two dots are.
private struct PerfLegend: View {
    var body: some View {
        HStack(spacing: 5) {
            Circle().strokeBorder(Palette.t2, lineWidth: 1.5).frame(width: 8, height: 8)
            Text("Previous")
            Circle().fill(Palette.t2).frame(width: 8, height: 8).padding(.leading, 6)
            Text("This run")
        }
        .font(.ui(TypeSize.meta))
        .foregroundStyle(Palette.t2)
        .accessibilityHidden(true)
    }
}

/// A number, with this run's place beside the previous one's.
private struct PerfMetricRow: View {
    let row: PerfRow

    var body: some View {
        let metric = row.metric
        HStack(spacing: 6) {
            Text(row.label).lineLimit(1)
            Spacer(minLength: 0)
            Group {
                if let place = PerfPlots.runPlace(metric) {
                    PerfTrack(place: place, color: PerfColors.tone(metric.change?.tone ?? .same))
                }
            }
            .frame(width: 62, height: 10)
            Text(metric.text)
                .fontWeight(.semibold)
                .lineLimit(1)
                .fixedSize()
                .frame(minWidth: 68, alignment: .trailing)
            Group {
                if let change = metric.change {
                    PerfChangeText(change: change)
                }
            }
            .frame(width: 40, alignment: .trailing)
        }
        .frame(minHeight: 26)
        .overlay(alignment: .top) { Separator() }
        .contentShape(Rectangle())
        .settingsHelp(row.help)
        .accessibilityElement(children: .combine)
    }
}

/// "▼ 25%" in its tone's colour.
struct PerfChangeText: View {
    let change: PerfChangeMark

    var body: some View {
        Text(change.text)
            .font(.ui(TypeSize.meta))
            .foregroundStyle(PerfColors.tone(change.tone))
            .lineLimit(1)
            .fixedSize()
    }
}

enum PerfColors {
    static func tone(_ tone: PerfTone) -> Color {
        switch tone {
        case .better: StatusTone.review.color
        case .worse: StatusTone.failed.color
        case .same, .unknown: Palette.t2
        }
    }
}

/// The averages under the days; each one's hover adds the longer period's.
private struct PerfAverages: View {
    let metrics: [PerfMetric]

    private static let shown: [(id: String, label: String, longer: String?)] = [
        ("turns_14", "14 days", nil), ("turns_90", "90 days", nil),
        ("chats_14", "Chats", "chats_90"), ("tokens_14", "Tokens", "tokens_90"),
    ]

    var body: some View {
        HStack(spacing: 8) {
            ForEach(Self.shown, id: \.id) { id, label, longer in
                if let metric = metrics.first(where: { $0.id == id }) {
                    let both = [metric] + metrics.filter { $0.id == longer }
                    HStack(spacing: 6) {
                        Text(label).foregroundStyle(Palette.t2)
                        Text(metric.text).fontWeight(.semibold)
                    }
                    .fixedSize()
                    .help(both.map { "\($0.label): \($0.text)" }.joined(separator: ". "))
                    if id != Self.shown.last?.id {
                        Spacer(minLength: 0)
                    }
                }
            }
        }
        .padding(.top, 4)
    }
}

/// What changed since the previous run, worst first, as the daemon tells it.
private struct PerfChanges: View {
    let changes: [PerfChange]

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            PerfHeading(title: "What changed") {}
            if changes.isEmpty {
                Text("Nothing changed much since the previous run")
                    .foregroundStyle(Palette.t2)
                    .padding(.vertical, 6)
            }
            ForEach(Array(changes.enumerated()), id: \.offset) { _, change in
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Circle()
                        .fill(PerfColors.tone(change.tone))
                        .frame(width: 6, height: 6)
                        .alignmentGuide(.firstTextBaseline) { $0[.bottom] + 1 }
                    Text(change.text)
                        .fixedSize(horizontal: false, vertical: true)
                        .textSelection(.enabled)
                }
                .padding(.vertical, 5)
                .frame(maxWidth: .infinity, alignment: .leading)
                .overlay(alignment: .top) { Separator() }
            }
        }
    }
}
