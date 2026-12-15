import NestKit
import SwiftUI

/// Settings > Storage (B86): the space Nest uses by part, and the large attachments to clean up.
struct StoragePage: View {
    @Environment(Shell.self) private var shell

    var body: some View {
        let storage = shell.model.storage
        let lines = storage.usage.map(StorageText.lines) ?? []
        Group {
            if let usage = storage.usage {
                SpaceUsed(total: usage.totalBytes, lines: lines)
            } else {
                SettingsRow(label: "Space used", first: true) { SettingsValue(text: "-") }
                    .padding(.top, 24)
            }
            CleanUpSection(
                attachmentsBytes: storage.usage?.attachmentsBytes, largest: lines.first?.bytes)
        }
        .task { try? await storage.load() }
        .task { try? await storage.loadAttachments() }
    }
}

/// The total and its parts side by side, then a row for each with its own bar.
private struct SpaceUsed: View {
    let total: Int
    let lines: [StorageText.Line]

    var body: some View {
        let largest = Double(max(lines.first?.bytes ?? 0, 1))
        VStack(alignment: .leading, spacing: 11) {
            Text(StorageText.bytes(total))
                .font(.ui(34, .semibold))
                .monospacedDigit()
                .accessibilityLabel("Space used \(StorageText.bytes(total))")
            StorageBar(lines: lines)
        }
        .padding(.top, 34)
        .padding(.bottom, 24)
        ForEach(lines) { line in
            SettingsRow(
                label: line.part.name, help: line.part.help,
                middle: {
                    CaptionedPlot(caption: StorageText.share(line.share)) {
                        if line.bytes > 0 {
                            PlotBar(value: Double(line.bytes) / largest, color: line.part.color)
                        }
                    }
                }
            ) {
                Text(StorageText.bytes(line.bytes))
                    .font(.ui(TypeSize.body))
                    .monospacedDigit()
            }
        }
    }
}

/// A bar of a share of the plot's width, at least a sliver.
private struct PlotBar: View {
    let value: Double
    let color: Color

    var body: some View {
        GeometryReader { geometry in
            RoundedRectangle.rounded(2)
                .fill(color)
                .frame(width: max(geometry.size.width * value, 3))
        }
        .frame(height: 9)
        .accessibilityHidden(true)
    }
}

/// The parts side by side across the width, 2 points apart, tiny ones kept visible.
private struct StorageBar: View {
    let lines: [StorageText.Line]

    var body: some View {
        GeometryReader { geometry in
            let segments = StorageText.segments(
                lines, width: geometry.size.width, gap: 2, minimum: 3)
            HStack(spacing: 2) {
                ForEach(segments, id: \.part) { part, width in
                    Rectangle().fill(part.color).frame(width: width)
                }
            }
        }
        .frame(height: 26)
        .clipShape(.rounded(4))
        .accessibilityHidden(true)
    }
}

extension StorageText.Part {
    fileprivate var color: Color {
        typealias Lane = DesignTokens.Colors.Lane
        let lane =
            switch self {
            case .engines: Lane.teal
            case .chats: Lane.orange
            case .attachments: Lane.violet
            case .backups: Lane.blue
            case .app: Lane.root
            case .artifacts: Lane.yellow
            case .other: Lane.pink
            case .logs: Lane.lime
            }
        return Color(lane)
    }
}

/// The largest attachments, listed on Review to delete the ones no longer needed.
private struct CleanUpSection: View {
    let attachmentsBytes: Int?
    /// The largest part's size, the scale of the bars above.
    let largest: Int?
    @Environment(Shell.self) private var shell
    @State private var reviewing = false
    @State private var deleting: LargeAttachment?

    var body: some View {
        let storage = shell.model.storage
        let attachments = storage.attachments ?? []
        SettingsSection(title: "Clean up") {
            SettingsRow(
                label: "Large attachments",
                middle: {
                    if !attachments.isEmpty {
                        CaptionedPlot(caption: StorageText.files(attachments.count)) {
                            share(of: attachments)
                        }
                    }
                }
            ) {
                Button(reviewing ? "Done" : "Review") {
                    if reviewing {
                        reviewing = false
                    } else {
                        shell.settingsChange("Could not list the attachments") {
                            try await storage.loadAttachments()
                            reviewing = true
                        }
                    }
                }
                .buttonStyle(.nest(.soft))
            }
            if reviewing {
                AttachmentList(attachments: attachments) { deleting = $0 }
            }
        }
        .confirmationDialog(
            "Delete \(deleting?.name ?? "this attachment")?",
            isPresented: Binding(get: { deleting != nil }, set: { if !$0 { deleting = nil } }),
            titleVisibility: .visible, presenting: deleting
        ) { attachment in
            Button("Delete", role: .destructive) {
                shell.settingsChange("Could not delete \(attachment.name)") {
                    try await storage.delete(attachment)
                }
            }
            Button("Cancel", role: .cancel) {}
        } message: { _ in
            Text("It is deleted for good. Its chat shows that it is gone.")
        }
    }

    /// How much of the space attachments take is these files.
    private func share(of attachments: [LargeAttachment]) -> some View {
        let size = attachments.reduce(0) { $0 + $1.bytes }
        let all = max(size, attachmentsBytes ?? 0, 1)
        let scale = 0.6 * Double(all) / Double(max(all, largest ?? 0))
        let color = StorageText.Part.attachments.color
        return HStack(spacing: 8) {
            PlotBar(value: Double(size) / Double(all), color: color)
                .background(color.opacity(0.3), in: .rounded(2))
                .frame(width: max(SettingsColumns.plot * scale, 12))
            Text("\(StorageText.bytes(size)) of \(StorageText.bytes(all))").monospacedDigit()
        }
    }
}

private struct AttachmentList: View {
    let attachments: [LargeAttachment]
    let delete: (LargeAttachment) -> Void
    @Environment(Shell.self) private var shell

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            if attachments.isEmpty {
                Text("No attachments")
                    .font(.ui(TypeSize.button))
                    .foregroundStyle(Palette.t2)
                    .padding(.vertical, 8)
            }
            ForEach(attachments) { attachment in
                SettingsListRow(
                    title: attachment.name,
                    detail:
                        "\(StorageText.bytes(attachment.bytes)) · \(StorageText.source(of: attachment))"
                ) {
                    SettingsBadge(symbol: attachment.mediaType.hasPrefix("image") ? "photo" : "doc")
                } trailing: {
                    Button("Delete") { delete(attachment) }
                        .buttonStyle(.nest(.danger))
                        .disabled(shell.model.storage.deleting.contains(attachment.id))
                        .accessibilityLabel("Delete \(attachment.name)")
                }
            }
        }
        .padding(.leading, 12)
    }
}
