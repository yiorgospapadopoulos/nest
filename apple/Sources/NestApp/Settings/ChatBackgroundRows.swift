import NestKit
import SwiftUI

/// Choose an image, or Change and Remove once there is one.
struct ImageButtons: View {
    let hasImage: Bool
    let choose: () -> Void
    let remove: () -> Void

    var body: some View {
        HStack(spacing: 6) {
            if hasImage {
                Button("Change", action: choose).buttonStyle(.nest(.soft))
                Button("Remove", action: remove).buttonStyle(.nest(.soft))
            } else {
                Button(action: choose) {
                    Label("Choose an image", systemImage: "photo.badge.plus")
                }
                .buttonStyle(.nest(.soft))
            }
        }
    }
}

/// The image as an empty workspace shows it, over the window's base color, with a message and
/// its reply on it.
struct BackgroundPreview: View {
    let background: ChatBackground

    var body: some View {
        let shape = RoundedRectangle.rounded(Radius.card)
        let visibility = background.emptyVisibility
        Palette.windowOpaque
            .overlay {
                GrainedImage(path: background.image, grain: background.grain)
                    .opacity(visibility)
            }
            .overlay(alignment: .bottomLeading) {
                Text("The lockfile is older than package.json.\nI can update it and build again.")
                    .padding(.leading, 14)
                    .padding(.bottom, 12)
            }
            .overlay(alignment: .topTrailing) {
                Text("Why does the build fail?")
                    .padding(.horizontal, 9)
                    .padding(.vertical, 4)
                    .background(Palette.raised, in: .rounded(6))
                    .padding(12)
            }
            .font(.ui(10.5))
            .foregroundStyle(Palette.t1)
            .frame(width: 270, height: 92)
            .clipShape(shape)
            .overlay(shape.strokeBorder(Palette.divider))
            .accessibilityElement()
            .accessibilityLabel("Preview at \(Self.percent(visibility))")
    }

    static func percent(_ value: Double) -> String {
        "\(Int((value * 100).rounded()))%"
    }
}

/// The visibility sliders and the grain: 0 percent the plain image, 100 the full dither.
struct BackgroundRows: View {
    let background: ChatBackground
    let change: (ChatBackground) -> Void

    var body: some View {
        let visibility = ChatBackground.minVisibility...ChatBackground.maxVisibility
        PercentRow(
            label: "Visibility when empty", value: background.emptyVisibility, range: visibility
        ) { value in update { $0.emptyVisibility = ChatBackground.clamp(value) } }
        PercentRow(
            label: "Visibility with chats", value: background.chatsVisibility, range: visibility
        ) { value in update { $0.chatsVisibility = ChatBackground.clamp(value) } }
        PercentRow(label: "Grain", value: background.grain, range: 0...1) { value in
            update { $0.grain = ChatBackground.clampGrain(value) }
        }
    }

    private func update(_ apply: (inout ChatBackground) -> Void) {
        var next = background
        apply(&next)
        change(next)
    }
}

/// A slider in whole percent with its value after it.
private struct PercentRow: View {
    let label: String
    let value: Double
    let range: ClosedRange<Double>
    let change: (Double) -> Void

    var body: some View {
        SettingsRow(label: label) {
            Slider(
                value: Binding(get: { value * 100 }, set: { change(($0).rounded() / 100) }),
                in: range.lowerBound * 100...range.upperBound * 100
            )
            .controlSize(.small)
            .tint(Palette.t1)
            .frame(width: 220)
            .accessibilityLabel(label)
            Text(BackgroundPreview.percent(value))
                .font(.ui(TypeSize.button))
                .monospacedDigit()
                .foregroundStyle(Palette.t2)
                .frame(width: 38, alignment: .trailing)
        }
    }
}
