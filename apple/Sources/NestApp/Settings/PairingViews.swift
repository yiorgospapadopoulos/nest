import NestKit
import SwiftUI

/// Pair a daemon, over Settings with a scrim like its other sheets.
struct PairDaemonModal: View {
    @Environment(AppController.self) private var controller

    var body: some View {
        if let pairing = controller.pairing {
            ZStack {
                Palette.scrim
                    .ignoresSafeArea()
                    .onTapGesture { controller.pairing = nil }
                PairDaemonSheet(pairing: pairing).padding(40)
            }
        }
    }
}

/// The address, the code and this Mac's name there; the found machine and errors show in
/// place.
private struct PairDaemonSheet: View {
    @Bindable var pairing: DaemonPairing
    @Environment(AppController.self) private var controller

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Pair with a daemon on another machine").font(.ui(TypeSize.body, .semibold))
            Text(
                LocalizedStringKey(
                    "On that machine, open Nest's Settings > Devices > Pair a device, or run"
                        + " `nestd pair` in Terminal. Its address is the name"
                        + " `tailscale serve` gives it.")
            )
            .foregroundStyle(Palette.t2)
            .fixedSize(horizontal: false, vertical: true)
            FormLine(label: "Address") {
                CardField(
                    placeholder: "mac-mini.tail1a2b.ts.net", text: $pairing.address,
                    submit: { Task { await pairing.check() } }
                )
                .font(.mono(TypeSize.meta))
            }
            FormLine(label: "Pairing code") {
                CardField(placeholder: "K7QMR4XP", text: $pairing.code)
                    .font(.mono(TypeSize.reading))
                    .frame(width: 160)
            }
            FormLine(label: "Name for this Mac there") {
                CardField(placeholder: "MacBook Air", text: $pairing.deviceName)
            }
            if let error = pairing.error {
                Label(error, systemImage: Icon.warning)
                    .labelStyle(TightLabelStyle())
                    .font(.ui(TypeSize.meta))
                    .foregroundStyle(StatusTone.failed.color)
            } else if let found = pairing.foundText {
                StatusLabel(tone: .review, label: found)
            }
            HStack(spacing: 8) {
                if pairing.isBusy {
                    Fireflies()
                }
                Spacer()
                Button("Cancel") { controller.pairing = nil }
                    .buttonStyle(.nest())
                    .keyboardShortcut(.cancelAction)
                Button("Pair and connect") { controller.pair() }
                    .buttonStyle(.nest(.primary))
                    .disabled(!pairing.canPair)
                    .keyboardShortcut(.defaultAction)
            }
            .padding(.top, 6)
        }
        .font(.ui(TypeSize.ui))
        .foregroundStyle(Palette.t1)
        .padding(20)
        .frame(width: 500)
        .sheetSurface()
    }
}

/// The one-time code, large, with its countdown; Settings adds where to enter it and Done.
struct PairingCodeView: View {
    let code: PairingCode
    /// Settings' card; the guide's step has the code in place, with no Done.
    var done: (() -> Void)?
    @Environment(Shell.self) private var shell

    var body: some View {
        let devices = shell.model.devices
        VStack(alignment: done == nil ? .leading : .center, spacing: 8) {
            Text(code.code)
                .font(.mono(done == nil ? 36 : 24, .semibold))
                .tracking(6)
                .textSelection(.enabled)
                .accessibilityLabel("Pairing code \(code.code)")
            TimelineView(.periodic(from: .now, by: 1)) { context in
                Text(devices.expiryText(at: context.date))
                    .font(.ui(TypeSize.meta))
                    .monospacedDigit()
                    .foregroundStyle(
                        devices.secondsLeft(at: context.date) > 0
                            ? Palette.t3 : StatusTone.failed.color)
            }
            if done != nil {
                Text("Open your tailnet address in the phone's browser, then enter this code.")
                    .font(.ui(TypeSize.meta))
                    .foregroundStyle(Palette.t3)
                    .multilineTextAlignment(.center)
            }
            HStack(spacing: 6) {
                Button("New code") {
                    Task { try? await devices.createPairingCode() }
                }
                .buttonStyle(.nest(done == nil ? .soft : .plain))
                if let done {
                    Button("Done", action: done).buttonStyle(.nest(.soft))
                }
            }
            .padding(.top, 2)
        }
    }
}
