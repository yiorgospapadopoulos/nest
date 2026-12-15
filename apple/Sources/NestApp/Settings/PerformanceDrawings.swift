import NestKit
import SwiftUI

/// A new chat's context: its size, then a band for each part from one block out to the parts'
/// names and numbers.
struct ContextFlowView: View {
    let flow: ContextFlow

    private static let colors: [String: Color] = {
        typealias Lane = DesignTokens.Colors.Lane
        let lanes = [
            Lane.blue, Lane.teal, Lane.orange, Lane.violet, Lane.yellow, Lane.pink, Lane.lime,
        ]
        return Dictionary(
            uniqueKeysWithValues: zip(ContextFlow.parts, lanes.map { Color($0) }))
    }()

    var body: some View {
        HStack(spacing: 12) {
            total.frame(width: SettingsColumns.label, alignment: .leading)
            bands.frame(minWidth: 120, maxWidth: 396).frame(height: flow.height)
            names.frame(width: 238, height: flow.height, alignment: .topLeading)
            Spacer(minLength: 0)
        }
        .padding(.top, 10)
        .padding(.bottom, 12)
    }

    private var total: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(flow.total.label).font(.ui(TypeSize.body, .semibold))
            Text(flow.total.text).font(.ui(34, .semibold))
            HStack(spacing: 6) {
                if let sub = flow.total.sub {
                    Text(sub).foregroundStyle(Palette.t2)
                }
                if let change = flow.total.change {
                    PerfChangeText(change: change)
                }
            }
        }
        .settingsHelp(flow.total.previousText.map { "Previous run \($0)" })
        .accessibilityElement(children: .combine)
    }

    private var bands: some View {
        Canvas { context, size in
            for band in flow.bands {
                context.fill(
                    Self.path(band, width: size.width),
                    with: .color(Self.colors[band.id] ?? Palette.t2))
            }
        }
        .accessibilityHidden(true)
    }

    /// From the block to its words, bent in between and straight at the end.
    private static func path(_ band: ContextFlow.Band, width: Double) -> Path {
        let (bend, straight) = (width * 0.44, width * 0.88)
        var path = Path()
        path.move(to: CGPoint(x: 0, y: band.start))
        path.addCurve(
            to: CGPoint(x: straight, y: band.end), control1: CGPoint(x: bend, y: band.start),
            control2: CGPoint(x: bend, y: band.end))
        path.addLine(to: CGPoint(x: width, y: band.end))
        path.addLine(to: CGPoint(x: width, y: band.end + band.thickness))
        path.addLine(to: CGPoint(x: straight, y: band.end + band.thickness))
        path.addCurve(
            to: CGPoint(x: 0, y: band.start + band.thickness),
            control1: CGPoint(x: bend, y: band.end + band.thickness),
            control2: CGPoint(x: bend, y: band.start + band.thickness))
        path.closeSubpath()
        return path
    }

    private var names: some View {
        ZStack(alignment: .topLeading) {
            ForEach(flow.bands) { band in
                let row = PerfRow(band.metric)
                HStack(spacing: 8) {
                    Text(row.label).lineLimit(1).frame(width: 124, alignment: .leading)
                    Text(band.metric.text)
                        .fontWeight(.semibold)
                        .frame(width: 46, alignment: .trailing)
                    if let change = band.metric.change {
                        PerfChangeText(change: change)
                    }
                }
                .font(.ui(TypeSize.body))
                .frame(height: 18)
                .settingsHelp(row.help)
                .accessibilityElement(children: .combine)
                .offset(x: 6, y: band.middle - 9)
            }
        }
    }
}

/// This run's dot beside the previous one's ring in the middle of the track.
struct PerfTrack: View {
    let place: Double
    let color: Color

    var body: some View {
        Canvas { context, size in
            let (middle, y) = (size.width / 2, size.height / 2)
            let now = place * size.width
            func line(_ from: Double, _ to: Double) -> Path {
                Path {
                    $0.move(to: CGPoint(x: from, y: y))
                    $0.addLine(to: CGPoint(x: to, y: y))
                }
            }
            func dot(_ x: Double, _ radius: Double) -> Path {
                Path(
                    ellipseIn: CGRect(
                        x: x - radius, y: y - radius, width: radius * 2, height: radius * 2))
            }
            context.stroke(line(0, size.width), with: .color(Palette.divider))
            context.stroke(line(middle, now), with: .color(color), lineWidth: 2)
            context.fill(dot(middle, 3.2), with: .color(Palette.windowOpaque))
            context.stroke(dot(middle, 3.2), with: .color(color), lineWidth: 1.5)
            context.fill(dot(now, 4), with: .color(color))
        }
        .accessibilityHidden(true)
    }
}

/// Each day's number on a line, over the days' names.
struct PerfDays: View {
    let series: PerfSeries

    private static let color = Color(DesignTokens.Colors.Lane.violet)

    var body: some View {
        Canvas { context, size in
            let box = CGRect(x: 10, y: 18, width: size.width - 20, height: size.height - 36)
            let points = PerfPlots.line(series.points.map(\.value), in: box)
            guard let first = points.first, let last = points.last else { return }
            let line = Path { $0.addLines(points) }
            var area = line
            area.addLine(to: CGPoint(x: last.x, y: box.maxY))
            area.addLine(to: CGPoint(x: first.x, y: box.maxY))
            area.closeSubpath()
            context.fill(area, with: .color(Self.color.opacity(0.13)))
            context.stroke(line, with: .color(Self.color), lineWidth: 1.8)
            for (day, point) in zip(series.points, points) {
                let dot = Path(
                    ellipseIn: CGRect(x: point.x - 2.6, y: point.y - 2.6, width: 5.2, height: 5.2))
                context.fill(dot, with: .color(Palette.windowOpaque))
                context.stroke(dot, with: .color(Self.color), lineWidth: 1.7)
                context.draw(
                    Text("\(Int(day.value.rounded()))").font(.ui(10)).foregroundStyle(Palette.t1),
                    at: CGPoint(x: point.x, y: point.y - 11))
                context.draw(
                    Text(PerfPlots.weekday(day.day)).font(.ui(10)).foregroundStyle(Palette.t2),
                    at: CGPoint(x: point.x, y: size.height - 6))
            }
        }
        .frame(height: 160)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(series.label)
        .accessibilityValue(
            series.points.map { "\($0.day): \(Int($0.value.rounded()))" }.joined(separator: ", "))
    }
}
