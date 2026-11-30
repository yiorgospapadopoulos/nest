import NestKit
import SwiftUI

/// Every version's release notes at the top of Features (B175): one fold-open row per
/// version with its day. The version this device was updated to says "New" and is open
/// while the page shows; listing it here ends that on the daemon, so the next visit finds
/// every row closed.
struct ReleaseNotesList: View {
    @Environment(Shell.self) private var shell
    /// Rows opened or closed here, by version; the rest keep their default.
    @State private var choices: [String: Bool] = [:]

    var body: some View {
        let store = shell.model.releaseNotes
        if let releases = store.notes?.releases, !releases.isEmpty {
            VStack(alignment: .leading, spacing: 0) {
                Text("Release notes")
                    .font(.ui(10.5, .medium))
                    .foregroundStyle(Palette.t3)
                    .accessibilityAddTraits(.isHeader)
                    .padding(.top, 14)
                    .padding(.bottom, 8)
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(releases) { release in
                        let isNew = store.isNew(release)
                        let open = choices[release.version] ?? isNew
                        ReleaseRow(release: release, isNew: isNew, open: open) {
                            withAnimation(.smooth(duration: 0.2)) {
                                choices[release.version] = !open
                            }
                        }
                    }
                }
                .overlay(alignment: .top) { Separator() }
            }
            .padding(.bottom, 8)
            .task { await store.listShown() }
            .onDisappear { store.listHidden() }
        }
    }
}

/// A version's row, styled as the areas above it, with its changes under it while open.
private struct ReleaseRow: View {
    let release: Release
    let isNew: Bool
    let open: Bool
    let toggle: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Button(action: toggle) {
                HStack(spacing: 10) {
                    HStack(spacing: 8) {
                        Text(release.version)
                            .font(.ui(TypeSize.ui, .medium))
                            .monospacedDigit()
                        if isNew {
                            NewBadge()
                        }
                    }
                    Spacer(minLength: 8)
                    Text(ReleaseDay.text(release.date, now: Date(), month: .short))
                        .font(.ui(TypeSize.ui))
                        .foregroundStyle(Palette.t3)
                        .monospacedDigit()
                    Image(systemName: Icon.chevronRight)
                        .font(.system(size: 8, weight: .semibold))
                        .foregroundStyle(Palette.t3)
                        .rotationEffect(.degrees(open ? 90 : 0))
                        .frame(width: 10)
                }
                .padding(.vertical, 11)
                .frame(minHeight: 40)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .pointerStyle(.link)
            .accessibilityLabel("Nest \(release.version)")
            .accessibilityValue(open ? "Expanded" : "Collapsed")
            if open {
                ReleaseChanges(
                    changes: release.changes, size: TypeSize.ui, spacing: 6, indent: 12,
                    color: Palette.t2
                )
                .padding(.leading, 16)
                .padding(.top, 2)
                .padding(.bottom, 12)
            }
        }
        .overlay(alignment: .bottom) { Separator() }
    }
}
