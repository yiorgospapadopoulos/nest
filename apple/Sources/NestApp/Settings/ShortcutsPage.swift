import AppKit
import NestKit
import SwiftUI

/// Every command's shortcut by group: a click on the keys, then the new ones; another click or
/// Escape cancels (B81).
struct ShortcutsPage: View {
    @Environment(Shell.self) private var shell
    @State private var recorder = ShortcutRecorder()

    /// The window's commands are about as many as all the others.
    private static let columns: [[ShortcutGroup]] = [
        [.window], ShortcutGroup.allCases.filter { $0 != .window },
    ]

    var body: some View {
        SettingsHalves(Self.columns) { groups in
            ForEach(groups, id: \.self) { group in
                SettingsSection(title: group.rawValue) {
                    ForEach(group.actions, id: \.self) { action in
                        ShortcutRow(action: action, recorder: recorder)
                    }
                }
            }
        }
        // Restore defaults is in the page's header.
        .onChange(of: shell.shortcuts.hasChanges) { recorder.stop() }
        .onDisappear { recorder.stop() }
    }
}

/// Puts every command's keys back, in the page's header.
struct RestoreShortcuts: View {
    @Environment(Shell.self) private var shell

    var body: some View {
        Button("Restore defaults") { shell.shortcuts.restoreDefaults() }
            .buttonStyle(.nest(.soft))
            .disabled(!shell.shortcuts.hasChanges)
    }
}

private struct ShortcutRow: View {
    let action: ShortcutAction
    let recorder: ShortcutRecorder
    @Environment(Shell.self) private var shell

    var body: some View {
        let shortcuts = shell.shortcuts
        let recording = recorder.action == action
        SettingsRow(label: action.title) {
            if recorder.refusal?.action == action, let message = recorder.refusal?.message {
                Text(message)
                    .font(.ui(TypeSize.meta))
                    .foregroundStyle(StatusTone.failed.color)
                    .lineLimit(2)
                    .multilineTextAlignment(.trailing)
            }
            Button {
                if recording {
                    recorder.stop()
                } else {
                    recorder.start(action, in: shortcuts)
                }
            } label: {
                if recording {
                    Text("Press the new keys")
                        .font(.ui(TypeSize.button))
                        .foregroundStyle(Palette.t2)
                        .padding(.horizontal, 7)
                        .frame(height: 21)
                        .overlay {
                            RoundedRectangle.rounded(5).strokeBorder(Palette.t1, lineWidth: 1.5)
                        }
                        .contentShape(Rectangle())
                } else {
                    KeyCaps(shortcut: shortcuts.shortcut(for: action))
                }
            }
            .buttonStyle(.plain)
            .pointerStyle(.link)
            .fixedSize()
            .accessibilityLabel(recording ? "Cancel" : "Change \(action.title)")
            .accessibilityValue(recording ? "" : shortcuts.shortcut(for: action).display)
        }
    }
}

/// A cap for each key; Project 1 to 9 as its two ends.
private struct KeyCaps: View {
    let shortcut: Shortcut

    var body: some View {
        HoverReader { hovering in
            HStack(spacing: 8) {
                ForEach(Array(shortcut.caps.enumerated()), id: \.offset) { index, keys in
                    if index > 0 {
                        Text("to").foregroundStyle(Palette.t2)
                    }
                    HStack(spacing: 3) {
                        ForEach(Array(keys.enumerated()), id: \.offset) { _, key in
                            Text(key)
                                .padding(.horizontal, 6)
                                .frame(minWidth: 20, minHeight: 21)
                                .background(
                                    hovering ? Palette.controlHover : Palette.selection,
                                    in: .rounded(4))
                        }
                    }
                }
            }
            .font(.ui(TypeSize.button))
            .contentShape(Rectangle())
        }
    }
}

/// Reads the next key press while a command's shortcut is being recorded, before the menus
/// can act on it.
@MainActor @Observable
final class ShortcutRecorder {
    private(set) var action: ShortcutAction?
    /// Why the last keys were refused, for that command's row.
    private(set) var refusal: (action: ShortcutAction, message: String)?
    @ObservationIgnored private var monitor: Any?

    func start(_ action: ShortcutAction, in shortcuts: ShortcutsStore) {
        stop()
        self.action = action
        refusal = nil
        monitor = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { [weak self] event in
            guard let self else { return event }
            self.record(event, in: shortcuts)
            return nil
        }
    }

    func stop() {
        if let monitor {
            NSEvent.removeMonitor(monitor)
        }
        monitor = nil
        action = nil
    }

    private func record(_ event: NSEvent, in shortcuts: ShortcutsStore) {
        guard let action else { return }
        let flags = event.modifierFlags.intersection(.deviceIndependentFlagsMask)
        var modifiers = KeyModifiers()
        if flags.contains(.command) { modifiers.insert(.command) }
        if flags.contains(.shift) { modifiers.insert(.shift) }
        if flags.contains(.option) { modifiers.insert(.option) }
        if flags.contains(.control) { modifiers.insert(.control) }
        // The key as typed without modifiers, so Shift-[ stays "[".
        let characters = event.characters(byApplyingModifiers: [])
        guard
            let result = shortcuts.record(
                keyCode: event.keyCode, characters: characters, modifiers: modifiers, for: action)
        else { return }
        switch result.change {
        case .saved, .cancelled:
            stop()
        default:
            refusal = result.change.message(for: result.shortcut).map { (action, $0) }
        }
    }
}
