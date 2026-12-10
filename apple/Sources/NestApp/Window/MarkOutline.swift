import SwiftUI

/// A maker's mark from its SVG path's segments, in the path's own units, scaled from `box`
/// to the view. Filled by the nonzero rule, as the SVG is.
struct MarkOutline: Shape {
    enum Segment {
        case move(Double, Double)
        case line(Double, Double)
        case curve(Double, Double, Double, Double, Double, Double)
        case close
    }

    let segments: [Segment]
    let box: CGRect

    func path(in rect: CGRect) -> Path {
        let scale = min(rect.width, rect.height) / box.width
        func point(_ x: Double, _ y: Double) -> CGPoint {
            CGPoint(x: rect.minX + (x - box.minX) * scale, y: rect.minY + (y - box.minY) * scale)
        }
        var path = Path()
        for segment in segments {
            switch segment {
            case .move(let x, let y): path.move(to: point(x, y))
            case .line(let x, let y): path.addLine(to: point(x, y))
            case .curve(let x1, let y1, let x2, let y2, let x, let y):
                path.addCurve(to: point(x, y), control1: point(x1, y1), control2: point(x2, y2))
            case .close: path.closeSubpath()
            }
        }
        return path
    }
}
