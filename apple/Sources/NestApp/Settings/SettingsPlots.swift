import NestKit
import SwiftUI

/// The middle of a row: a word or two if it needs them, then a value or a bar.
struct CaptionedPlot<Plot: View>: View {
    var caption = ""
    var alignment = VerticalAlignment.center
    @ViewBuilder let plot: () -> Plot

    var body: some View {
        HStack(alignment: alignment, spacing: 0) {
            if !caption.isEmpty {
                Text(caption)
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(width: SettingsColumns.caption, alignment: .leading)
            }
            plot().frame(maxWidth: .infinity, alignment: .leading)
        }
        .frame(maxWidth: SettingsColumns.middle, alignment: .leading)
    }
}

/// A small table of what each choice allows.
struct ChoiceTable: View {
    let choices: [String]
    let rows: [(name: String, values: [String])]

    var body: some View {
        Grid(alignment: .leading, horizontalSpacing: 0, verticalSpacing: 10) {
            line("", choices)
            ForEach(rows, id: \.name) { line($0.name, $0.values) }
        }
        .font(.ui(TypeSize.button))
        .foregroundStyle(Palette.t2)
    }

    private func line(_ name: String, _ values: [String]) -> some View {
        GridRow {
            Text(name)
                .font(.ui(TypeSize.body))
                .foregroundStyle(Palette.t1)
                .frame(width: SettingsColumns.label, alignment: .leading)
            ForEach(Array(values.enumerated()), id: \.offset) { _, value in
                Text(value).lineLimit(1).frame(maxWidth: 140, alignment: .leading)
            }
        }
    }
}
