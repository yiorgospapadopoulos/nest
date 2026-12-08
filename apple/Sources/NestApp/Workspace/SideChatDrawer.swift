import NestKit
import SwiftUI

/// Ephemeral side-chat drawer anchored on the trailing side of a chat pane (B177.8).
struct SideChatDrawer: View {
    let chat: String
    var showDivider = true
    let onClose: () -> Void
    @Environment(Shell.self) private var shell
    @Environment(\.accentColors) private var accent
    @State private var draft = ""
    @State private var sending = false
    @State private var bringing: String?
    @FocusState private var inputFocused: Bool

    private var view: SideChatView? { shell.model.sideChats.view(of: chat) }
    private var messages: [SideChatMessage] { view?.messages ?? [] }
    private var running: Bool { view?.state == .running }
    private var streaming: String { view?.streamingText ?? "" }
    private var errorText: String? { view?.state == .error ? view?.error : nil }
    private var hasContent: Bool { !messages.isEmpty || running || errorText != nil }

    var body: some View {
        HStack(spacing: 0) {
            if showDivider {
                Rectangle().fill(Palette.divider).frame(width: 1)
            }
            VStack(spacing: 0) {
                header
                Rectangle().fill(Palette.divider).frame(height: 1)
                transcript
                Rectangle().fill(Palette.divider).frame(height: 1)
                composer
            }
            .background(Palette.side)
        }
        .task(id: chat) {
            await shell.model.sideChats.load(chat)
            inputFocused = true
        }
        .onExitCommand(perform: onClose)
    }

    private var header: some View {
        HStack(spacing: 6) {
            Image(systemName: "bubble.left.and.bubble.right")
                .font(.system(size: 11, weight: .medium))
                .foregroundStyle(Palette.t2)
            Text("Side chat")
                .font(.ui(TypeSize.ui, .medium))
                .foregroundStyle(Palette.t1)
            Spacer(minLength: 0)
            if hasContent {
                Button("Discard") {
                    Task {
                        do {
                            try await shell.model.sideChats.close(chat)
                            onClose()
                        } catch {
                            shell.show(error, doing: "Could not discard side chat")
                        }
                    }
                }
                .buttonStyle(.plain)
                .font(.ui(TypeSize.meta))
                .foregroundStyle(Palette.t3)
                .padding(.horizontal, 6)
                .padding(.vertical, 3)
                .help("Discard this side chat and clear its messages")
            }
            Button(action: onClose) {
                Image(systemName: "xmark")
                    .font(.system(size: 10, weight: .medium))
                    .foregroundStyle(Palette.t3)
                    .frame(width: 22, height: 22)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .help("Hide side chat (keeps its messages until discarded)")
            .accessibilityLabel("Close side chat")
        }
        .padding(.horizontal, 10)
        .frame(height: 34)
    }

    private var transcript: some View {
        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 10) {
                    if !hasContent {
                        Text(
                            "Ask a side question using this chat's context. Replies stay out of the main thread unless you bring an answer back."
                        )
                        .font(.ui(TypeSize.meta))
                        .foregroundStyle(Palette.t3)
                        .fixedSize(horizontal: false, vertical: true)
                        .padding(.top, 8)
                    }
                    ForEach(messages) { message in
                        messageRow(message)
                            .id(message.id)
                    }
                    if running {
                        if streaming.isEmpty {
                            HStack(spacing: 6) {
                                Fireflies(height: 10)
                                Text("Thinking…")
                                    .font(.ui(TypeSize.meta))
                                    .foregroundStyle(Palette.t3)
                            }
                            .id("streaming")
                        } else {
                            markdownText(streaming)
                                .id("streaming")
                        }
                    }
                    if let errorText {
                        Text(errorText)
                            .font(.ui(TypeSize.meta))
                            .foregroundStyle(StatusTone.failed.color)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    Color.clear.frame(height: 1).id("bottom")
                }
                .padding(12)
            }
            .onChange(of: messages.count) { _, _ in
                proxy.scrollTo("bottom", anchor: .bottom)
            }
            .onChange(of: streaming) { _, _ in
                proxy.scrollTo("bottom", anchor: .bottom)
            }
        }
    }

    @ViewBuilder
    private func messageRow(_ message: SideChatMessage) -> some View {
        if message.role == .user {
            HStack {
                Spacer(minLength: 24)
                Text(message.text)
                    .font(.ui(TypeSize.reading))
                    .foregroundStyle(Palette.t1)
                    .textSelection(.enabled)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 7)
                    .background(
                        RoundedRectangle.rounded(Radius.card).fill(Palette.soft)
                    )
            }
        } else {
            VStack(alignment: .leading, spacing: 6) {
                markdownText(message.text)
                HStack(spacing: 8) {
                    if message.broughtBack {
                        HStack(spacing: 4) {
                            Image(systemName: "checkmark")
                                .font(.system(size: 9, weight: .semibold))
                            Text("Brought to chat")
                        }
                        .font(.ui(TypeSize.meta))
                        .foregroundStyle(StatusTone.review.color)
                    } else {
                        Button {
                            bringBack(message.id)
                        } label: {
                            Text(bringing == message.id ? "Bringing…" : "Bring to chat")
                                .font(.ui(TypeSize.meta, .medium))
                                .foregroundStyle(Palette.t2)
                                .padding(.horizontal, 8)
                                .padding(.vertical, 4)
                                .background(
                                    RoundedRectangle.rounded(Radius.button).fill(Palette.soft)
                                )
                        }
                        .buttonStyle(.plain)
                        .disabled(bringing != nil)
                    }
                }
            }
        }
    }

    private func markdownText(_ raw: String) -> some View {
        let attributed = try? AttributedString(
            markdown: raw,
            options: AttributedString.MarkdownParsingOptions(
                interpretedSyntax: .inlineOnlyPreservingWhitespace))
        return Group {
            if let attributed {
                Text(attributed)
            } else {
                Text(raw)
            }
        }
        .font(.ui(TypeSize.reading))
        .foregroundStyle(Palette.t1)
        .textSelection(.enabled)
        .fixedSize(horizontal: false, vertical: true)
    }

    private var composer: some View {
        HStack(alignment: .bottom, spacing: 6) {
            TextField("Ask a side question…", text: $draft, axis: .vertical)
                .textFieldStyle(.plain)
                .font(.ui(TypeSize.reading))
                .lineLimit(1...5)
                .focused($inputFocused)
                .padding(.horizontal, 8)
                .padding(.vertical, 6)
                .background(
                    RoundedRectangle.rounded(Radius.card)
                        .fill(Palette.soft)
                        .overlay(
                            RoundedRectangle.rounded(Radius.card)
                                .strokeBorder(Palette.divider, lineWidth: 1)
                        )
                )
                .onSubmit {
                    submit()
                }
            if running {
                Button {
                    Task {
                        do {
                            try await shell.model.sideChats.stop(chat)
                        } catch {
                            shell.show(error, doing: "Could not stop side chat")
                        }
                    }
                } label: {
                    Image(systemName: "stop.fill")
                        .font(.system(size: 10, weight: .semibold))
                        .foregroundStyle(Palette.t1)
                        .frame(width: 28, height: 28)
                        .background(Circle().fill(Palette.soft))
                }
                .buttonStyle(.plain)
                .help("Stop")
                .accessibilityLabel("Stop side chat")
            } else {
                let canSend =
                    !sending && !draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                Button(action: submit) {
                    Image(systemName: "arrow.up")
                        .font(.system(size: 11, weight: .semibold))
                        .foregroundStyle(accent.onAccent)
                        .frame(width: 28, height: 28)
                        .background(Circle().fill(accent.accent))
                        .opacity(canSend ? 1 : 0.4)
                }
                .buttonStyle(.plain)
                .disabled(!canSend)
                .help("Send")
                .accessibilityLabel("Send side question")
            }
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 8)
    }

    private func submit() {
        let trimmed = draft.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, !running, !sending else { return }
        sending = true
        Task {
            defer { sending = false }
            do {
                try await shell.model.sideChats.send(chat, text: trimmed)
                draft = ""
            } catch {
                shell.show(error, doing: "Could not send side question")
            }
        }
    }

    private func bringBack(_ messageID: String) {
        guard bringing == nil else { return }
        bringing = messageID
        Task {
            defer { bringing = nil }
            do {
                try await shell.model.sideChats.bringBack(chat, messageID: messageID)
                shell.show("Brought into chat", kind: .done)
            } catch {
                shell.show(error, doing: "Could not bring answer back")
            }
        }
    }
}
