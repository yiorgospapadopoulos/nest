import AppKit
import NestKit
import SwiftUI

/// What the update offer's arrow opens, beside the left bar with its bottom level with the
/// button: the new Nest's first changes, the engines' versions, and Not now, which hides the
/// offer until the app is next opened. Esc, the arrow or a click elsewhere closes it; the
/// button itself stays in reach.
struct UpdatePanel: View {
    @Environment(Shell.self) private var shell

    var body: some View {
        if let button = shell.updateOfferFrame, let ready = shell.updates.ready,
            // A daemon that took the relaunch has nothing more to list.
            ready.app != nil || !ready.engines.isEmpty
        {
            GeometryReader { window in
                let origin = window.frame(in: .named(WindowSpace.name)).origin
                let button = button.offsetBy(dx: -origin.x, dy: -origin.y)
                ZStack(alignment: .bottomLeading) {
                    Color.clear
                        .contentShape(Outside(hole: button), eoFill: true)
                        .onTapGesture { shell.close() }
                        .accessibilityHidden(true)
                    content(ready)
                        .modal(OverlayLayer.name(of: .update))
                        // The button's margin, the bar's edge line and 8 past it.
                        .padding(.leading, button.maxX + 17)
                        .padding(.bottom, max(0, window.size.height - button.maxY))
                }
            }
            .onChange(of: shell.settingsOpen) { _, open in
                if open {
                    shell.close()
                }
            }
        }
    }

    private func content(_ ready: ReadyUpdate) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            if let app = ready.app {
                NewNest(app: app)
                if !ready.engines.isEmpty {
                    Separator().padding(.vertical, 12)
                }
            }
            VStack(spacing: 4) {
                ForEach(ready.engines) { EngineVersions(engine: $0) }
            }
            Button {
                shell.updates.hideStrip()
                shell.close()
            } label: {
                Text("Not now")
                    .font(.ui(TypeSize.button, .medium))
                    .foregroundStyle(Palette.t1)
            }
            .buttonStyle(.nest(.plain, sidePadding: 10))
            .overlay {
                RoundedRectangle.rounded(Radius.button)
                    .strokeBorder(Color(DesignTokens.Colors.Line.strong), lineWidth: 1)
                    .allowsHitTesting(false)
            }
            .disabled(ready.relaunching)
            .padding(.top, 14)
            .frame(maxWidth: .infinity, alignment: .trailing)
        }
        .font(.ui(TypeSize.small))
        .foregroundStyle(Palette.t1)
        .padding(.vertical, 14)
        .padding(.horizontal, 16)
        // Engines alone take what their versions need.
        .frame(minWidth: 224, maxWidth: ready.app == nil ? nil : 280)
        .fixedSize(horizontal: ready.app == nil, vertical: true)
        .sheetSurface()
        // Opaque: a chat's composer sits right behind it.
        .background(Palette.windowOpaque, in: .rounded(Radius.sheet))
    }
}

/// A new Nest's version and first changes, with its release page when there are more.
private struct NewNest: View {
    let app: AppUpdate

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(app.change)
                .font(.ui(TypeSize.subhead, .semibold))
                .accessibilityAddTraits(.isHeader)
            if !app.firstNotes.isEmpty {
                ReleaseChanges(
                    changes: app.firstNotes, size: TypeSize.small, spacing: 6, indent: 14,
                    color: Palette.t1)
            }
            if app.hasMoreNotes, let page = app.releasePage {
                Button {
                    NSWorkspace.shared.open(page)
                } label: {
                    HStack(spacing: 4) {
                        Text("Show more")
                            .underline(color: Color(DesignTokens.Colors.Line.strong))
                        Image(systemName: "arrow.up.right").font(.system(size: 8))
                    }
                    .font(.ui(TypeSize.small, .medium))
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .pointerStyle(.link)
                .padding(.leading, 14)
            }
        }
    }
}

private struct EngineVersions: View {
    let engine: EngineUpdate

    var body: some View {
        HStack(spacing: 8) {
            Text(engine.name)
            Spacer(minLength: 0)
            Text("\(Text("\(engine.current) →").foregroundStyle(Palette.t2)) \(engine.new)")
                .monospacedDigit()
        }
        .lineLimit(1)
        .accessibilityElement(children: .combine)
    }
}

/// Everything but `hole`, filled even-odd.
private struct Outside: Shape {
    let hole: CGRect

    func path(in rect: CGRect) -> Path {
        Path { path in
            path.addRect(rect)
            path.addRect(hole)
        }
    }
}
