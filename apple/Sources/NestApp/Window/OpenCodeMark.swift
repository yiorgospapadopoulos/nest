import SwiftUI

/// OpenCode's logo (opencode.ai/brand, `opencode-logo-light.svg` and `opencode-logo-dark.svg`):
/// a frame 4 by 5 strokes with a lighter shade inside, in their two pairs of greys. The stroke
/// is whole pixels of a Retina screen, as its rules ask.
struct OpenCodeMark: View {
    var size = 12.0

    var body: some View {
        let stroke = (size / 3).rounded() / 2
        Canvas { context, canvas in
            context.translateBy(
                x: (canvas.width - 4 * stroke).rounded(.down) / 2,
                y: (canvas.height - 5 * stroke).rounded(.down) / 2)
            context.scaleBy(x: stroke, y: stroke)
            context.fill(
                Path(CGRect(x: 1, y: 2, width: 2, height: 2)),
                with: .color(Color(light: 0xD2D2D2, dark: 0x4B4B4B)))
            var frame = Path(CGRect(x: 0, y: 0, width: 4, height: 5))
            frame.addRect(CGRect(x: 1, y: 1, width: 2, height: 3))
            context.fill(
                frame, with: .color(Color(light: 0x1F1F1F, dark: 0xEEEEEE)),
                style: FillStyle(eoFill: true))
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }
}
