import NestKit
import SwiftUI

/// Settings > Devices (B177.8.9): the devices paired with the daemon this Mac talks to, by
/// when each was last seen, with Revoke, and pairing a new one with a one-time code; then the
/// other computers that run Nest (B105).
struct DevicesPage: View {
    @Environment(Shell.self) private var shell
    @State private var revoking: Device?
    /// Pair a device is asking whether Nest is shared on the tailnet yet.
    @State private var askingTailscale = false
    /// Tailscale is not ready, so pairing says why before the guide opens (B173).
    @State private var tailscaleFirst = false

    var body: some View {
        let devices = shell.model.devices
        SettingsSection(title: devices.pairedWith ?? "Paired devices") {
            ForEach(devices.devices) { device in
                DeviceRow(device: device) { revoking = device }
            }
            if let code = devices.pairingCode {
                PairingCodeView(code: code, done: { devices.clearPairingCode() })
                    .frame(maxWidth: .infinity)
                    .padding(14)
                    .softFill(radius: 8)
                    .padding(.top, 12)
            } else {
                SettingsRow(label: "Pair a device") {
                    if askingTailscale {
                        Fireflies()
                    }
                    Button("Show a code") { pair() }
                        .buttonStyle(.nest(.primary))
                        .disabled(askingTailscale || devices.isCreatingCode)
                }
            }
        }
        .task { try? await devices.load() }
        .confirmationDialog(
            "Revoke \(revoking?.name ?? "this device")?",
            isPresented: Binding(get: { revoking != nil }, set: { if !$0 { revoking = nil } }),
            titleVisibility: .visible, presenting: revoking
        ) { device in
            Button("Revoke", role: .destructive) { revoke(device) }
            Button("Cancel", role: .cancel) {}
        } message: { _ in
            Text("It stops working at once and has to be paired again.")
        }
        .alert("Set up Tailscale first", isPresented: $tailscaleFirst) {
            Button("Set up Tailscale") { shell.openGuide(at: .tailscale) }
                .keyboardShortcut(.defaultAction)
            Button("Cancel", role: .cancel) {}
        } message: {
            Text(
                "A phone reaches Nest through Tailscale, and that is not ready on this computer yet."
            )
        }
        ComputersSection()
    }

    /// A code is no use before the phone can reach Nest: until Nest is shared on Tailscale,
    /// an alert offers the guide's Tailscale step instead (B130, B173).
    private func pair() {
        let devices = shell.model.devices
        let setup = shell.model.setup
        askingTailscale = true
        shell.settingsChange("Could not create a pairing code") {
            let needsSharing = await setup.pairingNeedsSharing()
            askingTailscale = false
            if needsSharing {
                tailscaleFirst = true
            } else {
                try await devices.createPairingCode()
            }
        }
    }

    private func revoke(_ device: Device) {
        let devices = shell.model.devices
        shell.settingsChange("Could not revoke \(device.name)") {
            try await devices.revoke(device)
            shell.show("Revoked \(device.name)", kind: .done)
        }
    }
}

/// A device, when it was last seen, and Revoke.
private struct DeviceRow: View {
    let device: Device
    let revoke: () -> Void
    @Environment(Shell.self) private var shell

    var body: some View {
        let devices = shell.model.devices
        let title = devices.title(device)
        SettingsRow(
            label: title,
            middle: {
                Text(
                    [devices.seenText(device), devices.note(device)].compactMap { $0 }
                        .joined(separator: ", ")
                )
                .lineLimit(1)
            }
        ) {
            if devices.canRevoke(device) {
                Button("Revoke", action: revoke)
                    .buttonStyle(.nest(.soft))
                    .disabled(devices.revoking.contains(device.id))
                    .accessibilityLabel("Revoke \(title)")
            }
        }
    }
}

/// This Mac and the paired remote daemons: the connected one says so, the others offer
/// Connect, and remotes can be removed. Then pairing with another.
private struct ComputersSection: View {
    @Environment(Shell.self) private var shell
    @Environment(AppController.self) private var controller
    @State private var removing: RemoteDaemon?

    var body: some View {
        let daemons = controller.daemons
        let connected = shell.model.link.remote?.id
        SettingsSection(title: "Other computers running Nest", help: DaemonText.daemonsNote) {
            row(
                DaemonText.thisMac, address: DaemonAddress.display(daemons.local.baseURL),
                help: DaemonText.localDetail(daemons.local)
            ) {
                state(connected: connected == nil) { controller.use(nil) }
            }
            ForEach(daemons.remotes) { remote in
                row(
                    remote.machine, address: DaemonAddress.display(remote.baseURL),
                    help: DaemonText.remoteDetail(remote, calendar: .current)
                ) {
                    state(connected: connected == remote.id) { controller.use(remote.id) }
                    RowActionsMenu(title: remote.machine, bare: true) {
                        Button("Remove", role: .destructive) { removing = remote }
                    }
                }
            }
            SettingsRow(label: "Connect to another computer") {
                Button("Enter its code") { controller.beginPairing() }
                    .buttonStyle(.nest(.soft))
            }
        }
        .confirmationDialog(
            "Remove \(removing?.machine ?? "this computer")?",
            isPresented: Binding(get: { removing != nil }, set: { if !$0 { removing = nil } }),
            titleVisibility: .visible, presenting: removing
        ) { remote in
            Button("Remove", role: .destructive) { controller.remove(remote.id) }
            Button("Cancel", role: .cancel) {}
        } message: { remote in
            Text(DaemonText.removeMessage(remote.machine))
        }
    }

    private func row(
        _ title: String, address: String, help: String,
        @ViewBuilder control: @escaping () -> some View
    ) -> some View {
        SettingsRow(
            label: title,
            middle: {
                CaptionedPlot { SettingsValue(text: address, mono: true).settingsHelp(help) }
            }, control: control)
    }

    @ViewBuilder
    private func state(connected: Bool, connect: @escaping () -> Void) -> some View {
        if connected {
            StatusLabel(tone: .review, label: "Connected")
        } else {
            Button("Connect", action: connect).buttonStyle(.nest(.soft))
        }
    }
}
