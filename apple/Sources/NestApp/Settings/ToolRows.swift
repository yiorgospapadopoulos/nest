import NestKit
import SwiftUI

// The rows Instructions and tools shares with a project's tab (B177.8.9): a heading that says
// what the part costs in every new chat, and a row per file, skill or server with the engines
// that read it.

struct ToolSection<Tools: View, Content: View>: View {
    let title: String
    /// Shown while the pointer rests on the title.
    var help: String?
    var cost: ContextCost?
    @ViewBuilder let tools: () -> Tools
    @ViewBuilder let content: () -> Content

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 8) {
                SettingsTitle(title: title).settingsHelp(help)
                if let cost {
                    Text(cost.text)
                        .font(.ui(TypeSize.button))
                        .monospacedDigit()
                        .foregroundStyle(Palette.t2)
                }
                Spacer(minLength: SettingsColumns.gap)
                HStack(spacing: 12) { tools() }.layoutPriority(1)
            }
            .frame(minHeight: Metrics.buttonHeight)
            .settingsHeadingSpace()
            content()
        }
    }
}

/// A file, skill or server: what it is, the engines that read it, and its menu or button.
struct ToolRow<Control: View>: View {
    let name: String
    var help: String?
    let detail: String
    var mono = false
    let engines: [String]
    @ViewBuilder let control: () -> Control

    var body: some View {
        SettingsRow(
            label: name, help: help,
            middle: {
                CaptionedPlot {
                    Text(detail)
                        .font(mono ? .mono(TypeSize.button) : .ui(TypeSize.button))
                        .lineLimit(1)
                        .truncationMode(mono ? .middle : .tail)
                        .help(detail)
                }
            }
        ) {
            EngineMarks(engines: engines)
            control()
        }
    }
}

/// The engines that read it, each in its own place so the marks line up down the page.
private struct EngineMarks: View {
    let engines: [String]

    var body: some View {
        HStack(spacing: 10) {
            ForEach([ProviderInfo.claude, EngineMark.codex], id: \.self) { engine in
                EngineMark(provider: engine, size: 14)
                    .frame(width: 14, height: 14)
                    .opacity(engines.contains(engine) ? 1 : 0)
            }
        }
        .help(ConfigurationText.readBy(engines))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(ConfigurationText.readBy(engines))
    }
}

/// A quiet text button in a heading, beside an `AddLink`.
struct QuietButton: View {
    let title: String
    var mono = false
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HoverReader { hovering in
                Text(title)
                    .font(mono ? .mono(TypeSize.button) : .ui(TypeSize.button))
                    .foregroundStyle(hovering ? Palette.t1 : Palette.t2)
                    .contentShape(Rectangle())
            }
        }
        .buttonStyle(.plain)
        .pointerStyle(.link)
    }
}
