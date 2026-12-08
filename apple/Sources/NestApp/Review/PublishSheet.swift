import NestKit
import SwiftUI

/// Approving a review: the commit message and, for a worktree chat without one, the pull
/// request choice, then each git step's progress; a failed step shows its error output and
/// can be tried again. Opening a pull request pushes (B56), and so does Approve for a chat
/// whose pull request is open, beside Approve and commit, which only commits (B101).
struct PublishSheet: View {
    let approvalID: String
    @Environment(Shell.self) private var shell
    @State private var form: PublishForm?
    @State private var loadFailure: String?

    var body: some View {
        let approval = shell.approval(approvalID)
        let remote = approval.flatMap {
            shell.approvals.progress(session: $0.sessionID)?.failure?.pushRemote
        }
        // A push address to confirm brings Push there into view.
        SheetFrame(
            title: title, width: 540, scrollTarget: remote.map { _ in RemoteConfirmation.id }
        ) {
            if let approval, let form = Binding($form) {
                content(approval, form)
            } else {
                Text("This review was already resolved.")
                    .font(.ui(TypeSize.ui))
                    .foregroundStyle(Palette.t3)
                    .padding(.vertical, 20)
            }
        }
        .onAppear {
            if let approval {
                var opened = shell.approvals.publishForm(
                    for: approval, session: shell.sessions.session(approval.sessionID))
                opened.pushToPR = !shell.commitsOnly.contains(approval.id)
                form = opened
            }
        }
        // Approve sends the HEAD and fingerprint of the diff it shows, so it is read again
        // on every opening and Approve waits for it.
        .task(id: approvalID) {
            guard let approval else { return }
            loadFailure = nil
            do {
                try await shell.approvals.loadDiff(for: approval)
            } catch {
                loadFailure = "Could not read the changes: \(Shell.describe(error))"
            }
        }
    }

    private var title: String { form?.title ?? "Approve" }

    @ViewBuilder private func content(_ approval: Approval, _ form: Binding<PublishForm>)
        -> some View
    {
        let progress = shell.approvals.progress(session: approval.sessionID)
        let running = progress?.isRunning ?? false
        let loaded = shell.approvals.isReviewLoaded(approval)
        let session = shell.sessions.session(approval.sessionID)
        let diff = shell.approvals.diffs[approval.sessionID]
        let hasCommittable = shell.approvals.hasCommittableFiles(approval, session: session)
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 8) {
                Text(approval.title).font(.ui(TypeSize.ui, .medium)).lineLimit(1)
                Spacer()
                if let review = approval.review {
                    DiffStat(
                        additions: review.additions, deletions: review.deletions,
                        files: review.files)
                }
            }
            .padding(.top, 14)
            if let diff {
                PublishTarget(diff: diff, pushes: form.wrappedValue.pushes).padding(.top, 10)
            }
            if let loadFailure {
                Text(loadFailure)
                    .font(.ui(TypeSize.meta))
                    .foregroundStyle(StatusTone.failed.color)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.top, 8)
            } else if !loaded {
                HStack(spacing: 8) {
                    Fireflies()
                    Text("Reading the changes…")
                        .font(.ui(TypeSize.meta))
                        .foregroundStyle(Palette.t3)
                }
                .padding(.top, 8)
            }
            if let diff, !diff.sharedFiles.isEmpty {
                FieldLabel(text: "Shared files")
                VStack(alignment: .leading, spacing: 8) {
                    ForEach(diff.sharedFiles) { file in
                        if let shared = file.shared {
                            HStack(spacing: 8) {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(file.path)
                                        .font(.mono(TypeSize.meta))
                                        .foregroundStyle(Palette.link)
                                        .lineLimit(1)
                                        .truncationMode(.middle)
                                    Text(
                                        "Also edited by \(SharedFilePeer.formatNames(shared.others))"
                                    )
                                    .font(.ui(TypeSize.caption))
                                    .foregroundStyle(Palette.t3)
                                }
                                Spacer(minLength: 8)
                                SharedFileOwnerMenu(
                                    approval: approval, path: file.path, shared: shared)
                            }
                        }
                    }
                    let heldCount = diff.heldBackFiles.count
                    if !hasCommittable {
                        Text(
                            "Every changed file is shared. Pick which chat takes at least one file before approving."
                        )
                        .font(.ui(TypeSize.meta))
                        .foregroundStyle(StatusTone.waiting.color)
                        .fixedSize(horizontal: false, vertical: true)
                    } else if heldCount > 0 {
                        Text(
                            heldCount == 1
                                ? "1 shared file is held back and will not be committed yet."
                                : "\(heldCount) shared files are held back and will not be committed yet."
                        )
                        .font(.ui(TypeSize.meta))
                        .foregroundStyle(Palette.t3)
                        .fixedSize(horizontal: false, vertical: true)
                    }
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 10)
                .softFill()
            }
            FieldLabel(text: "Commit message")
            SheetTextField(placeholder: "Commit message", text: form.commitMessage, lines: 3)
            if form.wrappedValue.canOpenPR {
                SheetRow(label: "Push and open a pull request") {
                    Switch(isOn: form.wrappedValue.openPR) { form.wrappedValue.openPR.toggle() }
                        .accessibilityLabel("Push and open a pull request")
                }
                .padding(.top, 8)
            }
            if let note = form.wrappedValue.note {
                Text(note)
                    .font(.ui(TypeSize.meta))
                    .foregroundStyle(Palette.t3)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.top, 8)
            }
            if let reply = form.wrappedValue.replyNote {
                Text(reply)
                    .font(.ui(TypeSize.meta))
                    .foregroundStyle(Palette.t3)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.top, 4)
            }
            if form.wrappedValue.steps.contains(.pr) {
                FieldLabel(text: "Pull request title (optional)")
                SheetTextField(
                    placeholder: form.wrappedValue.commitMessage, text: form.prTitle, lines: 1)
                FieldLabel(text: "Pull request description (optional)")
                SheetTextField(placeholder: "Optional", text: form.prBody, lines: 3)
            }
            if let progress {
                StepList(progress: progress) { url in
                    shell.pushThere(approval, form.wrappedValue, url: url)
                }
            }
            HStack(spacing: 6) {
                Spacer()
                Button("Cancel") { shell.close() }
                    .buttonStyle(.nest(.soft))
                if let number = form.wrappedValue.pullRequest {
                    // Beside Approve and push, a commit only; each button runs its own way,
                    // and the one that ran last offers Try again (B101).
                    let commitOnly = !form.wrappedValue.pushToPR
                    Button {
                        form.wrappedValue.pushToPR = false
                        shell.publish(approval, form.wrappedValue)
                    } label: {
                        Text(
                            commitOnly && progress?.failure != nil
                                ? "Try again" : PublishForm.commitTitle)
                    }
                    .buttonStyle(.nest(.plain))
                    .disabled(running || !loaded || !form.wrappedValue.canSubmit || !hasCommittable)
                    .help("Commit without pushing; the pull request stays as it is")
                    Button {
                        form.wrappedValue.pushToPR = true
                        shell.publish(approval, form.wrappedValue)
                    } label: {
                        if running && !commitOnly {
                            Label("Publishing…", systemImage: Icon.pullRequest)
                        } else {
                            Label(
                                !commitOnly && progress?.failure != nil
                                    ? "Try again" : PublishForm.pushTitle(number),
                                systemImage: Icon.pullRequest)
                        }
                    }
                    .buttonStyle(.nest(.primary))
                    .disabled(running || !loaded || !form.wrappedValue.canSubmit || !hasCommittable)
                    .keyboardShortcut(.defaultAction)
                } else {
                    Button {
                        shell.publish(approval, form.wrappedValue)
                    } label: {
                        let icon = form.wrappedValue.pushes ? Icon.pullRequest : Icon.check
                        if running {
                            Label("Publishing…", systemImage: icon)
                        } else {
                            Label(progress?.failure == nil ? title : "Try again", systemImage: icon)
                        }
                    }
                    .buttonStyle(.nest(.primary))
                    .disabled(running || !loaded || !form.wrappedValue.canSubmit || !hasCommittable)
                    .keyboardShortcut(.defaultAction)
                }
            }
            .padding(.top, 16)
        }
        .disabled(running)
    }
}

private struct FieldLabel: View {
    let text: String

    var body: some View {
        Text(text)
            .font(.ui(TypeSize.meta))
            .foregroundStyle(Palette.t3)
            .padding(.top, 12)
            .padding(.bottom, 4)
    }
}

private struct SheetTextField: View {
    let placeholder: String
    @Binding var text: String
    let lines: Int
    @Environment(\.accentColors) private var accent
    @FocusState private var focused: Bool

    var body: some View {
        TextField("", text: $text, axis: .vertical)
            .accessibilityLabel(placeholder)
            .overlay(alignment: .topLeading) { Placeholder(text: placeholder, shown: text.isEmpty) }
            .lineLimit(lines...max(lines, 6))
            .textFieldStyle(.plain)
            .font(.ui(TypeSize.ui))
            .focused($focused)
            .padding(.horizontal, 9)
            .padding(.vertical, 6)
            .background(Palette.soft, in: .rounded(Radius.row))
            .overlay(
                RoundedRectangle.rounded(Radius.row)
                    .strokeBorder(focused ? accent.focus : .clear, lineWidth: 1)
            )
    }
}

/// Commit, push and pull request with their state; a failed step shows git's output.
private struct StepList: View {
    let progress: PublishProgress
    /// Approves again, pushing to the address origin pushes to now.
    let pushThere: (String) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            ForEach(progress.steps) { step in
                VStack(alignment: .leading, spacing: 4) {
                    HStack(spacing: 8) {
                        mark(step.state).frame(width: 12, height: 12)
                        Text(step.kind.title).font(.ui(TypeSize.ui))
                        Spacer()
                        Text(label(step.state))
                            .font(.ui(TypeSize.meta))
                            .foregroundStyle(Palette.t3)
                    }
                    if case .failed(let output) = step.state {
                        Text(output)
                            .font(.mono(TypeSize.meta))
                            .foregroundStyle(StatusTone.failed.color)
                            .textSelection(.enabled)
                            .padding(.leading, 20)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                }
            }
            if let failure = progress.failure, progress.failedStep != nil {
                Text(failure.message)
                    .font(.ui(TypeSize.meta))
                    .foregroundStyle(Palette.t3)
                Text(
                    "The review stays open. Fix the cause and try again; finished steps are skipped."
                )
                .font(.ui(TypeSize.meta))
                .foregroundStyle(Palette.t3)
            } else if let failure = progress.failure {
                // Refused before any step ran: the daemon's reason, and what to do.
                Text(failure.message)
                    .font(.ui(TypeSize.ui))
                    .foregroundStyle(StatusTone.failed.color)
                    .fixedSize(horizontal: false, vertical: true)
                if case .approveRefused(_, let reason, _) = failure, let hint = reason.hint {
                    Text(hint)
                        .font(.ui(TypeSize.meta))
                        .foregroundStyle(Palette.t3)
                }
                if let remote = failure.pushRemote {
                    RemoteConfirmation(remote: remote, push: pushThere)
                }
            }
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 10)
        .softFill()
        .padding(.top, 14)
    }

    @ViewBuilder private func mark(_ state: PublishStepState) -> some View {
        switch state {
        case .pending:
            Circle().strokeBorder(Palette.t3, lineWidth: 1).frame(width: 8, height: 8)
        case .running:
            Fireflies(height: 10)
        case .done:
            Image(systemName: Icon.check)
                .font(.system(size: 10, weight: .semibold))
                .foregroundStyle(StatusTone.review.color)
        case .failed:
            Image(systemName: Icon.close)
                .font(.system(size: 10, weight: .semibold))
                .foregroundStyle(StatusTone.failed.color)
        }
    }

    private func label(_ state: PublishStepState) -> String {
        switch state {
        case .pending: "Waiting"
        case .running: "Running"
        case .done: "Done"
        case .failed: "Failed"
        }
    }
}

/// Where origin pushes now, after approving was refused for it, and Push there (I-008).
private struct RemoteConfirmation: View {
    static let id = "push-remote"

    let remote: PushRemote
    let push: (String) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(remote.summary)
                .font(.ui(TypeSize.meta))
                .foregroundStyle(Palette.t3)
            ForEach(remote.urls, id: \.self) { url in
                Text(url)
                    .font(.mono(TypeSize.meta, .medium))
                    .textSelection(.enabled)
                    .lineLimit(1)
                    .truncationMode(.middle)
            }
            if let previous = remote.confirmedURL {
                Text("Confirmed before: \(previous)")
                    .font(.ui(TypeSize.meta))
                    .foregroundStyle(Palette.t3)
                    .lineLimit(1)
                    .truncationMode(.middle)
            }
            if let target = remote.target {
                Button {
                    push(target)
                } label: {
                    Label("Push there", systemImage: Icon.send)
                }
                .buttonStyle(.nest(.primary))
                .fixedSize()
                .help("Approve again and remember this address for the project")
            }
        }
        .padding(.top, 4)
        .id(Self.id)
    }
}
