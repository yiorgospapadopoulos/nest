import SwiftUI

/// GitHub's mark, from its logo files (brand.github.com, `GitHub_Invertocat_Black.svg`),
/// black on light and white on dark. Copilot CLI shows it: GitHub retired Copilot's own icon
/// in 2025, and lets this one show that a project works with GitHub. The 98 by 96 unit mark
/// sits in a 120 unit box.
struct GitHubMark: View {
    var size = 12.0

    var body: some View {
        MarkOutline(
            segments: Self.segments, box: CGRect(x: -11, y: -12, width: 120, height: 120)
        )
        .fill(Color(light: 0x000000, dark: 0xFFFFFF))
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }

    private static let segments: [MarkOutline.Segment] = [
        .move(41.44, 69.38), .curve(28.81, 67.85, 19.91, 58.76, 19.91, 46.99),
        .curve(19.91, 42.21, 21.63, 37.04, 24.5, 33.59),
        .curve(23.26, 30.43, 23.45, 23.73, 24.88, 20.96),
        .curve(28.71, 20.48, 33.88, 22.49, 36.94, 25.27),
        .curve(40.58, 24.12, 44.41, 23.54, 49.1, 23.54),
        .curve(53.79, 23.54, 57.61, 24.12, 61.06, 25.17),
        .curve(64.03, 22.49, 69.29, 20.48, 73.12, 20.96),
        .curve(74.46, 23.54, 74.65, 30.24, 73.4, 33.5),
        .curve(76.47, 37.13, 78.09, 42.01, 78.09, 46.99),
        .curve(78.09, 58.76, 69.19, 67.66, 56.37, 69.29),
        .curve(59.62, 71.39, 61.82, 75.99, 61.82, 81.25), .line(61.82, 91.21),
        .curve(61.82, 94.08, 64.22, 95.7, 67.09, 94.55),
        .curve(84.41, 87.95, 98, 70.63, 98, 49.19), .curve(98, 22.11, 75.99, 0, 48.9, 0),
        .curve(21.82, 0, 0, 22.11, 0, 49.19), .curve(0, 70.44, 13.49, 88.05, 31.68, 94.65),
        .curve(34.26, 95.61, 36.75, 93.88, 36.75, 91.3), .line(36.75, 83.64),
        .curve(35.41, 84.22, 33.69, 84.6, 32.16, 84.6),
        .curve(25.84, 84.6, 22.11, 81.16, 19.43, 74.74),
        .curve(18.38, 72.16, 17.23, 70.63, 15.03, 70.34),
        .curve(13.88, 70.25, 13.49, 69.77, 13.49, 69.19),
        .curve(13.49, 68.04, 15.41, 67.18, 17.32, 67.18),
        .curve(20.1, 67.18, 22.49, 68.91, 24.98, 72.45),
        .curve(26.89, 75.22, 28.9, 76.47, 31.29, 76.47),
        .curve(33.69, 76.47, 35.22, 75.61, 37.42, 73.4),
        .curve(39.05, 71.78, 40.29, 70.34, 41.44, 69.38), .close,
    ]
}
