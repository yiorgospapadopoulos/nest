import NestKit
import SwiftUI

/// The key to the columns and their totals (B177.8.9): each engine in its colour with its
/// share, its models under it in their shades, then the period's total.
struct EngineList: View {
    let split: UsageSplit
    let total: Int
    let chats: Int

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            ForEach(split.engines) { engine in
                VStack(alignment: .leading, spacing: 1) {
                    HStack(spacing: 7) {
                        Circle().fill(Color.engine(engine.provider)).frame(width: 11, height: 11)
                        Text(engine.title).fontWeight(.semibold)
                        Spacer(minLength: 8)
                        Text(UsageText.tokens(engine.tokens)).fontWeight(.semibold)
                        share(UsageText.share(engine.tokens, of: total))
                    }
                    ForEach(engine.models) { model in
                        HStack(spacing: 9) {
                            Circle()
                                .fill(Color.engine(engine.provider).opacity(model.shade))
                                .frame(width: 8, height: 8)
                                .padding(.leading, 1.5)
                            Text(model.label).truncationMode(.middle)
                            Spacer(minLength: 8)
                            Text(UsageText.tokens(model.tokens))
                            share("")
                        }
                        .font(.ui(TypeSize.meta))
                        .foregroundStyle(Palette.t2)
                        .accessibilityElement(children: .combine)
                    }
                }
                .padding(.bottom, 10)
            }
            Separator().padding(.bottom, 8)
            HStack(spacing: 7) {
                Text("Total").fontWeight(.semibold)
                Text(UsageText.chats(chats))
                    .font(.ui(TypeSize.meta))
                    .foregroundStyle(Palette.t3)
                Spacer(minLength: 8)
                Text(UsageText.tokens(total)).fontWeight(.semibold)
                share("")
            }
            .accessibilityElement(children: .combine)
        }
        .font(.ui(TypeSize.callout))
        .monospacedDigit()
        .lineLimit(1)
    }

    private func share(_ text: String) -> some View {
        Text(text)
            .font(.ui(TypeSize.meta))
            .foregroundStyle(Palette.t3)
            .frame(width: 38, alignment: .trailing)
    }
}
