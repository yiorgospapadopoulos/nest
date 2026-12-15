import NestKit
import SwiftUI

/// ntfy's switch in Settings > Notifications, with its fields under it while on, saved on the
/// daemon as they change; a refused one goes back (B130). The daemon turns it on only with a
/// topic, so turning it on with none makes a long random one, which the user can change.
struct NtfySection: View {
    @Environment(Shell.self) private var shell

    var body: some View {
        SettingsSection(title: "ntfy") {
            if let ntfy = shell.model.notificationRules.rules?.ntfy {
                SettingsRow(label: "Send to ntfy") {
                    Switch(isOn: ntfy.enabled) {
                        shell.saveNtfy {
                            if $0.enabled {
                                $0.enabled = false
                            } else {
                                $0.turnOn()
                            }
                        }
                    }
                    .accessibilityLabel("Send to ntfy")
                }
                if ntfy.enabled {
                    NtfyDetails(ntfy: ntfy)
                }
            }
        }
        .task { try? await shell.model.notificationRules.load() }
    }
}

/// The server, topic and link address, and the risk of a public topic.
private struct NtfyDetails: View {
    let ntfy: NtfySettings
    @Environment(Shell.self) private var shell

    var body: some View {
        NtfyField(label: "Server", value: ntfy.server) { server in
            shell.saveNtfy { $0.server = server.trimmingCharacters(in: .whitespaces) }
        }
        NtfyField(
            label: "Topic", value: ntfy.topic ?? "",
            risk: "Anyone who knows the topic can read its messages"
        ) { topic in
            shell.saveNtfy { $0.topic = Self.optional(topic) }
        }
        NtfyField(
            label: "Link address", value: ntfy.clickBaseURL ?? "",
            placeholder: "https://computer.tailnet.ts.net"
        ) { address in
            shell.saveNtfy { $0.clickBaseURL = Self.optional(address) }
        }
    }

    /// An emptied optional field is none.
    private static func optional(_ text: String) -> String? {
        let trimmed = text.trimmingCharacters(in: .whitespaces)
        return trimmed.isEmpty ? nil : trimmed
    }
}

extension Shell {
    func saveNtfy(_ apply: @escaping (inout NtfySettings) -> Void) {
        let store = model.notificationRules
        settingsChange("Could not save ntfy") { try await store.changeNtfy(apply) }
    }
}

/// A field that saves when it is left.
private struct NtfyField: View {
    let label: String
    let value: String
    var placeholder = ""
    var risk: String?
    let save: (String) -> Void
    @State private var typed: String?

    var body: some View {
        SettingsRow(
            label: label,
            middle: {
                if let risk { SettingsRisk(text: risk) }
            }
        ) {
            CardField(
                placeholder: placeholder,
                text: Binding(get: { typed ?? value }, set: { typed = $0 }),
                submit: commit, blur: commit
            )
            .font(.mono(TypeSize.meta))
            .accessibilityLabel(label)
            .frame(width: 210)
        }
        .onDisappear(perform: commit)
    }

    private func commit() {
        if let typed, typed != value {
            save(typed)
        }
        typed = nil
    }
}
