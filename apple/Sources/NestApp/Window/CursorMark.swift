import SwiftUI

/// Cursor's cube, from its brand assets (cursor.com/brand, `CUBE_2D_LIGHT.svg` and
/// `CUBE_2D_DARK.svg`), in their two inks. The 467 by 532 unit cube sits in a 640 unit box.
struct CursorMark: View {
    var size = 12.0

    var body: some View {
        MarkOutline(
            segments: Self.segments,
            box: CGRect(x: -86.64, y: -53.95, width: 640, height: 640)
        )
        .fill(Color(light: 0x26251E, dark: 0xEDECEC))
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }

    private static let segments: [MarkOutline.Segment] = [
        .move(457.43, 125.94), .line(244.42, 2.96),
        .curve(237.58, -0.99, 229.14, -0.99, 222.3, 2.96), .line(9.3, 125.94),
        .curve(3.55, 129.26, 0, 135.4, 0, 142.05), .line(0, 390.04),
        .curve(0, 396.69, 3.55, 402.83, 9.3, 406.15), .line(222.31, 529.13),
        .curve(229.15, 533.08, 237.59, 533.08, 244.43, 529.13), .line(457.44, 406.15),
        .curve(463.19, 402.83, 466.74, 396.69, 466.74, 390.04), .line(466.74, 142.05),
        .curve(466.74, 135.4, 463.19, 129.26, 457.44, 125.94), .line(457.43, 125.94), .close,
        .move(444.05, 151.99), .line(238.42, 508.15),
        .curve(237.03, 510.55, 233.36, 509.57, 233.36, 506.79), .line(233.36, 273.58),
        .curve(233.36, 268.92, 230.87, 264.61, 226.83, 262.27), .line(24.87, 145.67),
        .curve(22.47, 144.28, 23.45, 140.61, 26.23, 140.61), .line(437.49, 140.61),
        .curve(443.33, 140.61, 446.98, 146.94, 444.06, 152), .line(444.05, 152), .close,
    ]
}
