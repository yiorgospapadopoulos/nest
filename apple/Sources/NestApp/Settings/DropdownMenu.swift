import NestKit
import SwiftUI

/// A small menu button: the value and a chevron.
struct DropdownMenu<Items: View>: View {
    let title: String
    @ViewBuilder let items: () -> Items

    var body: some View {
        Menu {
            items()
        } label: {
            DropdownLabel(title: title)
        }
        .menuStyle(.button)
        .buttonStyle(.plain)
        .pointerStyle(.link)
        .menuIndicator(.hidden)
        .fixedSize()
    }
}

/// The dropdown's face: its value, after its mark if it has one, and a chevron.
struct DropdownLabel: View {
    let title: String
    var mark: ModelMark?
    @State private var hovering = false

    var body: some View {
        HStack(spacing: 7) {
            if let mark { mark }
            Text(title).font(.ui(TypeSize.button)).lineLimit(1)
            Image(systemName: Icon.chevron)
                .font(.system(size: 8, weight: .semibold))
                .foregroundStyle(Palette.t2)
        }
        .foregroundStyle(Palette.t1)
        .padding(.horizontal, 8)
        .frame(height: Metrics.buttonHeight)
        .background(
            hovering ? Palette.controlHover : Palette.selection, in: .rounded(Radius.button)
        )
        .contentShape(Rectangle())
        .onHover { hovering = $0 }
    }
}
