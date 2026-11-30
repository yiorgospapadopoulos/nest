import NestKit
import SwiftUI

/// The notes of the version Nest was updated to (B175), once on this device, in the middle
/// of the dimmed window. Done, Esc or a click outside puts them away for good; Earlier notes
/// also opens Settings at every version's notes.
struct ReleaseNoteSheet: View {
    @Environment(Shell.self) private var shell

    var body: some View {
        let store = shell.model.releaseNotes
        if let release = store.note {
            VStack(alignment: .leading, spacing: 0) {
                HStack(alignment: .firstTextBaseline, spacing: 12) {
                    Text("Nest \(release.version)")
                        .font(.ui(TypeSize.headline, .semibold))
                        .accessibilityAddTraits(.isHeader)
                    Spacer(minLength: 0)
                    Text(ReleaseDay.text(release.date, now: Date(), month: .long))
                        .font(.ui(TypeSize.body))
                        .foregroundStyle(Palette.t3)
                }
                .padding(.bottom, 16)
                ViewThatFits(in: .vertical) {
                    changes(release)
                    ScrollView { changes(release) }.scrollIndicators(.never)
                }
                HStack(spacing: 12) {
                    if store.hasEarlier {
                        Button {
                            shell.openEarlierNotes()
                        } label: {
                            Text("Earlier notes")
                                .font(.ui(TypeSize.ui))
                                .foregroundStyle(Palette.t2)
                        }
                        .buttonStyle(.plain)
                        .pointerStyle(.link)
                    }
                    Spacer(minLength: 0)
                    Button("Done") { shell.close() }
                        .buttonStyle(.nest(.primary, height: 28, sidePadding: 14))
                        .keyboardShortcut(.defaultAction)
                }
                .padding(.top, 22)
            }
            .padding(EdgeInsets(top: 22, leading: 24, bottom: 18, trailing: 24))
            .foregroundStyle(Palette.t1)
            .frame(width: 460)
            .sheetSurface()
        }
    }

    private func changes(_ release: Release) -> some View {
        ReleaseChanges(
            changes: release.changes, size: TypeSize.body, spacing: 9, indent: 14,
            color: Palette.t1)
    }
}

/// A version's changes, one a line behind a small dot; the note's and Settings' list.
struct ReleaseChanges: View {
    let changes: [String]
    let size: Double
    let spacing: Double
    let indent: Double
    let color: Color

    var body: some View {
        VStack(alignment: .leading, spacing: spacing) {
            ForEach(Array(changes.enumerated()), id: \.offset) { _, change in
                HStack(alignment: .firstTextBaseline, spacing: 0) {
                    Circle()
                        .fill(Palette.t3)
                        .frame(width: 4, height: 4)
                        .padding(.leading, 2)
                        .frame(width: indent, alignment: .leading)
                        // On the middle of the first line's small letters.
                        .alignmentGuide(.firstTextBaseline) {
                            $0[VerticalAlignment.center] + size * 0.3
                        }
                        .accessibilityHidden(true)
                    Text(change)
                        .font(.ui(size))
                        .foregroundStyle(color)
                        .lineSpacing(size * 0.25)
                        .fixedSize(horizontal: false, vertical: true)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
            }
        }
    }
}
