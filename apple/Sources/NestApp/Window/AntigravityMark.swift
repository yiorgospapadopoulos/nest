import SwiftUI

/// Antigravity's arch in its colours, drawn from the full colour icon in Google's
/// Antigravity press kit (`antigravity-icon__full-color.svg`): the arch in blue, with
/// blurred shapes of yellow, red, green and blue inside it. The 136 unit arch sits in a
/// 174 unit box starting 3 units into the source's, the same margin as `ClaudeMark`. Its
/// eleven blurs are too heavy to draw on every chat row, so each size is drawn once and reused.
struct AntigravityMark: View {
    var size = 12.0
    @Environment(\.displayScale) private var displayScale

    private struct Drawn: Hashable {
        let size: Double
        let scale: Double
    }
    private static var images: [Drawn: CGImage] = [:]

    var body: some View {
        Group {
            if let image = Self.image(Drawn(size: size, scale: displayScale)) {
                Image(decorative: image, scale: displayScale)
            }
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }

    private static func image(_ key: Drawn) -> CGImage? {
        if let image = images[key] { return image }
        let renderer = ImageRenderer(content: AntigravityDrawing(size: key.size))
        renderer.scale = key.scale
        let image = renderer.cgImage
        images[key] = image
        return image
    }
}

private struct AntigravityDrawing: View {
    let size: Double

    var body: some View {
        Canvas { context, canvas in
            let scale = min(canvas.width, canvas.height) / Self.box
            let place = CGAffineTransform(scaleX: scale, y: scale)
                .translatedBy(x: -Self.origin, y: -Self.origin)
            let arch = Path(cubics: Self.arch, transform: place)
            context.clip(to: arch)
            context.fill(arch, with: .color(Color(rgb: 0x3186FF)))
            for glow in Self.glows {
                context.drawLayer { layer in
                    layer.clip(to: Path(glow.region).applying(place))
                    layer.addFilter(.blur(radius: glow.blur * scale))
                    layer.fill(glow.shape(place), with: .color(Color(rgb: glow.rgb)))
                }
            }
        }
        .frame(width: size, height: size)
    }

    static let box = 174.0
    static let origin = 3.0

    /// The arch in the icon's units, rounded to hundredths: its start, then six curves.
    static let arch: [Double] = [
        144.25, 149.06, 151.75, 154.69, 163, 150.94, 152.69, 140.62, 121.75, 110.62, 128.31,
        28.12, 89.87, 28.12, 51.44, 28.12, 58, 110.62, 27.06, 140.62, 15.81, 151.88, 28, 154.69,
        35.5, 149.06, 64.56, 129.38, 62.69, 94.69, 89.87, 94.69, 117.06, 94.69, 115.19, 129.38,
        144.25, 149.06,
    ]

    /// One blurred shape: an ellipse (its centre, radii and turn in degrees) or an outline of
    /// curves, with its blur, which stays inside its own region as the source's filters do.
    struct Glow {
        enum Form {
            case ellipse(cx: Double, cy: Double, rx: Double, ry: Double, turn: Double)
            case outline([Double])
        }
        let form: Form
        let rgb: UInt32
        let blur: Double
        let region: CGRect

        func shape(_ place: CGAffineTransform) -> Path {
            switch form {
            case .ellipse(let cx, let cy, let rx, let ry, let turn):
                let spin = CGAffineTransform(rotationAngle: turn * .pi / 180)
                    .concatenating(CGAffineTransform(translationX: cx, y: cy))
                    .concatenating(place)
                return Path(ellipseIn: CGRect(x: -rx, y: -ry, width: rx * 2, height: ry * 2))
                    .applying(spin)
            case .outline(let numbers):
                return Path(cubics: numbers, transform: place)
            }
        }
    }

    /// The shapes in drawing order; the green one is drawn twice in the source too.
    static let glows: [Glow] = [
        Glow(
            form: .ellipse(cx: 59.61, cy: 5.04, rx: 36.62, ry: 43.09, turn: 96.48), rgb: 0xFFE432,
            blur: 6.25, region: CGRect(x: 4.1, y: -44.18, width: 111.04, height: 98.44)),
        Glow(
            form: .ellipse(cx: 155.16, cy: 54.93, rx: 47.41, ry: 48.45, turn: 76.92),
            rgb: 0xFC413D, blur: 30.23,
            region: CGRect(x: 46.3, y: -53, width: 217.73, height: 215.86)),
        Glow(
            form: .ellipse(cx: 14.6, cy: 65.44, rx: 49.55, ry: 64.19, turn: 74.13), rgb: 0x00B95C,
            blur: 25.7, region: CGRect(x: -100.02, y: -36.76, width: 229.24, height: 204.4)),
        Glow(
            form: .ellipse(cx: 14.6, cy: 65.44, rx: 49.55, ry: 64.19, turn: 74.13), rgb: 0x00B95C,
            blur: 25.7, region: CGRect(x: -100.02, y: -36.76, width: 229.24, height: 204.4)),
        Glow(
            form: .ellipse(cx: 18.12, cy: 67.41, rx: 48.57, ry: 53.47, turn: 45.61), rgb: 0x00B95C,
            blur: 25.7, region: CGRect(x: -84.4, y: -35, width: 205.04, height: 204.83)),
        Glow(
            form: .ellipse(cx: 121.84, cy: 166.94, rx: 46.64, ry: 44.91, turn: 76.92),
            rgb: 0x3186FF, blur: 24.42,
            region: CGRect(x: 27.99, y: 71.55, width: 187.69, height: 190.79)),
        Glow(
            form: .ellipse(cx: 88.81, cy: 0.02, rx: 53.95, ry: 56.9, turn: 114.18), rgb: 0xFBBC04,
            blur: 22.13, region: CGRect(x: -11.88, y: -98.71, width: 201.38, height: 197.45)),
        Glow(
            form: .outline([
                4.22, 239.06, -25.32, 227.47, 25.16, 132.06, 37.71, 100.08, 50.26, 68.11, 84.39,
                51.59, 113.92, 63.18, 143.46, 74.78, 178.47, 138.65, 165.92, 170.63, 153.37, 202.6,
                33.75, 250.66, 4.22, 239.06,
            ]), rgb: 0x3186FF, blur: 19.76,
            region: CGRect(x: -44.44, y: 19.95, width: 252.51, height: 260.4)),
        Glow(
            form: .outline([
                183.2, 120.31, 175.29, 129.54, 154.65, 124.84, 137.1, 109.8, 119.55, 94.77, 111.74,
                75.1, 119.65, 65.87, 127.55, 56.64, 148.19, 61.34, 165.74, 76.38, 183.29, 91.41,
                191.1, 111.08, 183.2, 120.31,
            ]), rgb: 0x749BFF, blur: 17.68,
            region: CGRect(x: 81.19, y: 25.77, width: 140.46, height: 134.64)),
        Glow(
            form: .ellipse(cx: 148.93, cy: 36.73, rx: 71.1, ry: 44.2, turn: 34.08), rgb: 0xFC413D,
            blur: 14.94, region: CGRect(x: 55.15, y: -47.25, width: 187.56, height: 167.96)),
        Glow(
            form: .ellipse(cx: 37.85, cy: 46.03, rx: 38.1, ry: 22.16, turn: 112.52), rgb: 0xFFEE48,
            blur: 18.49, region: CGRect(x: -24.26, y: -27.15, width: 124.22, height: 146.37)),
    ]
}
