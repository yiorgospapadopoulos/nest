import SwiftUI

/// Gemini's sparkle in Google's gradient, purple to blue, drawn from the sparkle Gemini's
/// own site shows (`gemini_sparkle_v002.svg`): a 28 unit mark inside a 36 unit box, the
/// same margin as `ClaudeMark`. The source's stretched radial gradient runs as a straight
/// line along its axis.
struct GeminiMark: View {
    var size = 12.0

    private var gradient: LinearGradient {
        LinearGradient(
            stops: [
                .init(color: Color(rgb: 0x9168C0), location: 0.07),
                .init(color: Color(rgb: 0x5684D1), location: 0.34),
                .init(color: Color(rgb: 0x1BA1E3), location: 0.67),
            ],
            startPoint: UnitPoint(x: 0.19, y: 0.43), endPoint: UnitPoint(x: 0.97, y: 0.69))
    }

    var body: some View {
        GeminiMarkShape()
            .fill(gradient)
            .frame(width: size, height: size)
            .accessibilityHidden(true)
    }
}

private struct GeminiMarkShape: Shape {
    /// The outline in the icon's units, rounded to hundredths: its start, then sixteen curves.
    static let outline: [Double] = [
        14, 28, 14, 26.06, 13.63, 24.24, 12.88, 22.54, 12.16, 20.84, 11.16, 19.36, 9.9, 18.09,
        8.64, 16.84, 7.16, 15.84, 5.46, 15.12, 3.76, 14.37, 1.94, 14, 0, 14, 1.94, 14, 3.76, 13.64,
        5.46, 12.91, 7.16, 12.17, 8.64, 11.16, 9.9, 9.9, 11.16, 8.64, 12.16, 7.16, 12.88, 5.46,
        13.63, 3.76, 14, 1.94, 14, 0, 14, 1.94, 14.36, 3.76, 15.09, 5.46, 15.83, 7.16, 16.84, 8.64,
        18.09, 9.9, 19.36, 11.16, 20.84, 12.17, 22.54, 12.91, 24.24, 13.64, 26.06, 14, 28, 14,
        26.06, 14, 24.24, 14.37, 22.54, 15.12, 20.84, 15.84, 19.36, 16.84, 18.09, 18.09, 16.84,
        19.36, 15.83, 20.84, 15.09, 22.54, 14.36, 24.24, 14, 26.06, 14, 28,
    ]
    static let box = 36.0
    static let margin = 4.0

    func path(in rect: CGRect) -> Path {
        let scale = min(rect.width, rect.height) / Self.box
        let place = CGAffineTransform(translationX: rect.minX, y: rect.minY)
            .scaledBy(x: scale, y: scale)
            .translatedBy(x: Self.margin, y: Self.margin)
        return Path(cubics: Self.outline, transform: place)
    }
}

extension Path {
    /// A closed outline of cubic curves from flat SVG numbers: the start point, then each
    /// curve's two control points and its end.
    init(cubics numbers: [Double], transform: CGAffineTransform) {
        func point(_ index: Int) -> CGPoint {
            CGPoint(x: numbers[index], y: numbers[index + 1]).applying(transform)
        }
        self.init()
        move(to: point(0))
        for index in stride(from: 2, to: numbers.count, by: 6) {
            addCurve(to: point(index + 4), control1: point(index), control2: point(index + 2))
        }
        closeSubpath()
    }
}

extension Color {
    /// A mark's two inks, for a light and a dark window.
    init(light: UInt32, dark: UInt32) {
        self.init(
            nsColor: NSColor(name: nil) { @Sendable appearance in
                let isDark = appearance.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua
                return NSColor(Color(rgb: isDark ? dark : light))
            })
    }

    /// A brand colour from its hex value, in sRGB.
    init(rgb: UInt32) {
        self.init(
            .sRGB, red: Double(rgb >> 16 & 0xFF) / 255, green: Double(rgb >> 8 & 0xFF) / 255,
            blue: Double(rgb & 0xFF) / 255)
    }
}
