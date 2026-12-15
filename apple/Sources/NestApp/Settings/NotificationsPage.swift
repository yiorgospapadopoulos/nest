import NestKit
import SwiftUI

/// Settings > Notifications (B177.8.9): what reaches this Mac as a notification, then what
/// reaches the phone and ntfy; the iPhone keeps its own choices of the first.
struct NotificationsPage: View {
    private typealias Toggle = (title: String, path: WritableKeyPath<NotificationPreferences, Bool>)

    /// What waits on the user, beside how work goes; pixie reports have rows of their own.
    private static let halves: [(title: String, toggles: [Toggle])] = {
        let waiting: [WritableKeyPath<NotificationPreferences, Bool>] = [
            \.approvals, \.questions, \.pixieWaiting, \.stuck, \.errors,
        ]
        let toggles = NotificationPreferences.kindToggles.filter { $0.path != \.pixieReports }
        return [
            (
                "Needs you",
                waiting.compactMap { path in toggles.first { $0.path == path } }
            ),
            ("Progress", toggles.filter { !waiting.contains($0.path) }),
        ]
    }()

    var body: some View {
        SettingsHalves(Self.halves) { half in
            SettingsSection(title: half.title) {
                ForEach(half.toggles, id: \.title) { NoticeRow(title: $0.title, path: $0.path) }
            }
        }
        SettingsSection(title: "Pixie reports") {
            NoticeRow(title: "Pixie reports", path: \.pixieReports)
            ReportLevelRow()
        }
        UsageWarningSection()
        SettingsSection(title: "Phone") {
            PushRow()
            QuietHoursRow()
            TestNotificationRow()
        }
        SettingsSection(title: "On this computer") {
            NoticeRow(title: "Sound", path: \.sound)
        }
        NtfySection()
    }
}

private struct NoticeRow: View {
    let title: String
    let path: WritableKeyPath<NotificationPreferences, Bool>
    @Environment(Shell.self) private var shell

    var body: some View {
        let settings = shell.settings
        SettingsRow(label: title) {
            Switch(isOn: settings.notifications[keyPath: path]) {
                settings.notifications[keyPath: path].toggle()
            }
            .accessibilityLabel(title)
        }
    }
}

/// Which pixie reports reach the iPhone, one level for every pixie, kept on the daemon
/// (B85).
private struct ReportLevelRow: View {
    @Environment(Shell.self) private var shell

    var body: some View {
        let store = shell.model.notificationRules
        let level = store.rules?.pixieReportLevel ?? .action
        SettingsRow(label: ReportSeverity.phoneLevelTitle) {
            DropdownMenu(title: store.rules == nil ? "-" : level.phoneLevelLabel) {
                ForEach(ReportSeverity.phoneLevels, id: \.self) { choice in
                    OptionItem(title: choice.phoneLevelLabel, detail: "", checked: choice == level)
                    {
                        shell.settingsChange("Could not change where pixie reports go") {
                            try await store.setPixieReportLevel(choice)
                        }
                    }
                }
            }
            .accessibilityLabel(ReportSeverity.phoneLevelTitle)
        }
        .disabled(store.rules == nil)
        .task { try? await store.load() }
    }
}

/// When to warn before a limit is reached (D031).
private struct UsageWarningSection: View {
    @Environment(Shell.self) private var shell

    var body: some View {
        let usage = shell.model.usage
        let settings = usage.settings
        SettingsSection(title: "Usage limits") {
            SettingsRow(label: "Warn me at") {
                DropdownMenu(
                    title: settings.map { UsageText.warnLevel($0.warnPercent) } ?? "-"
                ) {
                    ForEach(UsageText.warnChoices, id: \.self) { percent in
                        OptionItem(
                            title: UsageText.warnLevel(percent), detail: "",
                            checked: settings.map { $0.warnPercent == percent } ?? false
                        ) { change { try await usage.setWarnPercent(percent) } }
                    }
                }
                .disabled(settings == nil)
                .accessibilityLabel("Warn me at")
            }
            SettingsRow(label: "Also as a notification") {
                let on = settings?.warnNotify ?? false
                Switch(isOn: on) { change { try await usage.setWarnNotify(!on) } }
                    .disabled(settings?.warnPercent == nil)
                    .accessibilityLabel("Usage warning as a notification")
            }
        }
        .task { try? await usage.loadSettings() }
    }

    private func change(_ action: @escaping @MainActor () async throws -> Void) {
        shell.settingsChange("Could not change the usage settings", action)
    }
}

/// How many phones get push notifications from this daemon.
private struct PushRow: View {
    @Environment(Shell.self) private var shell

    var body: some View {
        let devices = shell.model.devices
        let on = (devices.pushDevices ?? 0) > 0
        SettingsRow(
            label: "Phone push",
            middle: {
                if let text = devices.pushText { CaptionedPlot(caption: text) { EmptyView() } }
            }
        ) {
            StatusLabel(
                tone: on ? .review : .done,
                label: devices.pushDevices == nil ? "-" : on ? "On" : "Off", hollow: !on)
        }
        .task { try? await devices.loadPushStatus() }
    }
}

/// The hours, by this computer's clock, when no phone gets a notification.
private struct QuietHoursRow: View {
    @Environment(Shell.self) private var shell

    var body: some View {
        let store = shell.model.notificationRules
        let quiet = store.rules?.quietHours
        SettingsRow(label: "Quiet hours") {
            if let quiet {
                TimeField(label: "Quiet hours from", minutes: quiet.start) { start in
                    set(QuietHours(start: start, end: quiet.end))
                }
                Text("to").font(.ui(TypeSize.button)).foregroundStyle(Palette.t2)
                TimeField(label: "Quiet hours until", minutes: quiet.end) { end in
                    set(QuietHours(start: quiet.start, end: end))
                }
            }
            Switch(isOn: quiet != nil) { set(quiet == nil ? .standard : nil) }
                .accessibilityLabel("Quiet hours")
        }
        .disabled(store.rules == nil)
    }

    private func set(_ hours: QuietHours?) {
        let store = shell.model.notificationRules
        shell.settingsChange("Could not change the quiet hours") {
            try await store.setQuietHours(hours)
        }
    }
}

/// A time of the day, typed or stepped, as minutes from midnight.
private struct TimeField: View {
    let label: String
    let minutes: Int
    let change: (Int) -> Void

    /// A day of 24 hours whatever the clock here does, as the minutes are of no date.
    private static let calendar = {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = .gmt
        return calendar
    }()

    var body: some View {
        DatePicker(
            label,
            selection: Binding(
                get: { Date(timeIntervalSince1970: Double(minutes) * 60) },
                set: { date in
                    let parts = Self.calendar.dateComponents([.hour, .minute], from: date)
                    change((parts.hour ?? 0) * 60 + (parts.minute ?? 0))
                }),
            displayedComponents: .hourAndMinute
        )
        .datePickerStyle(.field)
        .labelsHidden()
        .controlSize(.small)
        .environment(\.calendar, Self.calendar)
        .environment(\.timeZone, .gmt)
        .fixedSize()
        .accessibilityLabel(label)
    }
}

/// Send, then a quiet "Sent", or why it could not go in the failure colour (B173).
private struct TestNotificationRow: View {
    @Environment(Shell.self) private var shell
    @State private var sent = false
    @State private var failure: String?
    @State private var sending = false

    var body: some View {
        SettingsRow(label: "Test notification") {
            if sent {
                Text(failure ?? "Sent")
                    .font(.ui(TypeSize.button))
                    .foregroundStyle(failure == nil ? Palette.t2 : StatusTone.failed.color)
                    .lineLimit(2)
            }
            Button("Send", action: send)
                .buttonStyle(.nest(.soft))
                .disabled(sending)
                .accessibilityLabel("Send a test notification")
        }
    }

    private func send() {
        let sound = shell.settings.notifications.sound
        sending = true
        Task {
            failure = await Notifier.sendTest(sound: sound)
            sent = true
            sending = false
        }
    }
}
