import Foundation
import Testing

@testable import NestKit

/// The words of local models (B106), as the approved mockup has them.
@Suite struct LocalModelTextTests {
    static func model(
        _ name: String, app: String? = "LM Studio", context: Int? = 65_536,
        tools: LocalToolUse = .good, reason: String? = nil, running: Bool = true,
        loaded: Bool? = nil
    ) -> LocalModel {
        LocalModel(
            id: "lm_\(name)", serverID: "s", model: name, name: name, address: "localhost:1234",
            app: app, context: context, tools: tools, weakReason: reason, running: running,
            loaded: loaded)
    }

    @Test func contextIsInThousandsOfTokens() {
        #expect(LocalModelText.context(65_536) == "64k")
        #expect(LocalModelText.context(131_072) == "128k")
        #expect(LocalModelText.context(32_768) == "32k")
        #expect(LocalModelText.context(4_096) == "4k")
        #expect(LocalModelText.context(32_000) == "31k")
        #expect(LocalModelText.context(1_048_576) == "1M")
        #expect(LocalModelText.context(500) == "500")
        #expect(LocalModelText.context(nil) == nil)
    }

    /// On Find a row names its server; in one server's own list only the context and
    /// whether it is loaded.
    @Test func aFoundModelsLineNamesItsServerOnlyOnFind() {
        let found = FoundModel(
            address: "localhost:1234", app: "LM Studio", model: "q", name: "q", context: 65_536,
            loaded: true)
        #expect(
            LocalModelText.foundPlace(found, withServer: true)
                == "LM Studio · localhost:1234 · 64k context · loaded")
        #expect(LocalModelText.foundPlace(found, withServer: false) == "64k context · loaded")
        let bare = FoundModel(address: "localhost:8080", model: "m", name: "m", loaded: false)
        #expect(LocalModelText.foundPlace(bare, withServer: false) == "")
        #expect(LocalModelText.foundPlace(bare, withServer: true) == "localhost:8080")
    }

    /// "2 of 14 models added", the key when saved, and the count alone for a server saved
    /// before its total was kept.
    @Test func aServerSaysHowManyOfItsModelsWereAdded() {
        let server = LocalModelServer(
            id: "s", address: "localhost:1234", app: "LM Studio", added: 2, served: 14)
        #expect(LocalModelText.serverLine(server) == "2 of 14 models added")
        #expect(LocalModelText.serverTitle(server) == "LM Studio")
        var keyed = server
        keyed.hasKey = true
        #expect(LocalModelText.serverLine(keyed) == "2 of 14 models added · key saved")
        let older = LocalModelServer(id: "s", address: "10.0.0.5:8080", added: 1)
        #expect(LocalModelText.serverLine(older) == "1 model added")
        #expect(LocalModelText.serverTitle(older) == "10.0.0.5:8080")
        #expect(
            LocalModelText.serverLine(LocalModelServer(id: "s", address: "a", added: 2))
                == "2 models added")
    }

    @Test func aServerSaysWhetherItAnswers() {
        let up = LocalModelServer(id: "s", address: "a")
        var down = up
        down.running = false
        #expect(
            LocalModelText.serverState(up)
                == LocalModelText.RowState(text: "Answers", tone: .review))
        #expect(
            LocalModelText.serverState(down)
                == LocalModelText.RowState(text: "Server not running", tone: .waiting))
        #expect(LocalModelText.savedState(up).text == "Answers")
        #expect(
            LocalModelText.savedState(down)
                == LocalModelText.RowState(text: "Not answering", tone: .waiting))
        #expect(LocalModelText.start(.ollama) == "Start Ollama")
        #expect(LocalModelText.start(.lmstudio) == "Start LM Studio")
    }

    /// Removing a server says what goes with it.
    @Test func removingAServerSaysWhatGoesWithIt() {
        let keep =
            "Chats on its models keep their history; choose another model to go on with them."
        #expect(
            LocalModelText.removeServerMessage(LocalModelServer(id: "s", address: "a")) == keep)
        #expect(
            LocalModelText.removeServerMessage(
                LocalModelServer(id: "s", address: "a", hasKey: true, added: 1))
                == "Its model goes with it. Its saved key is deleted. \(keep)")
        #expect(
            LocalModelText.removeServerMessage(LocalModelServer(id: "s", address: "a", added: 3))
                == "Its 3 models go with it. \(keep)")
    }

    /// Tools first, then loaded where the server says, and nothing while it does not answer.
    @Test func aModelUnderItsServerSaysItsState() {
        #expect(LocalModelText.modelState(Self.model("q")) == nil)
        #expect(
            LocalModelText.modelState(Self.model("q", loaded: true))
                == LocalModelText.RowState(text: "Loaded", tone: .review))
        #expect(
            LocalModelText.modelState(Self.model("q", loaded: false))
                == LocalModelText.RowState(text: "Not loaded", tone: .done))
        #expect(
            LocalModelText.modelState(Self.model("q", tools: .weak, loaded: true))
                == LocalModelText.RowState(text: "Weak at tools", tone: .waiting))
        #expect(
            LocalModelText.modelState(Self.model("q", tools: .noTools, loaded: true))
                == LocalModelText.RowState(text: "Can't use tools", tone: .failed))
        #expect(
            LocalModelText.modelState(Self.model("q", tools: .weak, running: false, loaded: true))
                == nil)
        #expect(LocalModelText.modelDetail(Self.model("q", context: 131_072)) == "128k context")
        #expect(LocalModelText.modelDetail(Self.model("q", context: nil)) == nil)
    }

    /// The ports Find tried, joined as a sentence.
    @Test func noneFoundNamesThePortsTried() {
        #expect(
            LocalModelText.noneFound(ports: [1234, 11434, 8080, 9931, 8000, 5001])
                == "None found on the usual ports: 1234, 11434, 8080, 9931, 8000 and 5001. For another port or a server under a path, use"
        )
        #expect(
            LocalModelText.noneFound(ports: [1234])
                == "None found on the usual ports: 1234. For another port or a server under a path, use"
        )
        #expect(
            LocalModelText.noneFound(ports: [])
                == "None found. For another port or a server under a path, use")
        #expect(LocalModelText.search(count: 36) == "Search 36 models")
        #expect(LocalModelText.search(count: 1) == "Search 1 model")
    }

    /// The model menu's line: where it runs, or why it may fail, or that it is off.
    @Test func theMenuLineSaysWhatMatters() {
        #expect(LocalModelText.menuDetail(Self.model("q")) == "LM Studio · 64k context")
        #expect(
            LocalModelText.menuDetail(Self.model("q", app: nil, context: nil)) == "localhost:1234")
        #expect(
            LocalModelText.menuDetail(Self.model("q", tools: .weak))
                == "Weak at tools: edits may fail")
        #expect(
            LocalModelText.menuDetail(Self.model("q", tools: .noTools))
                == "Can't use tools: no edits or commands")
        #expect(
            LocalModelText.menuDetail(Self.model("q", app: "Ollama", running: false))
                == "Ollama is not running")
        #expect(
            LocalModelText.menuDetail(Self.model("q", app: nil, running: false))
                == "Its server is not running")
    }

    @Test func foundModelsTagTheirToolUse() {
        let good = FoundModel(address: "a", model: "m", name: "m")
        #expect(LocalModelText.tag(good) == "Good at tools")
        #expect(LocalModelText.warning(good) == nil)
        let weak = FoundModel(
            address: "a", model: "m", name: "m", tools: .weak, weakReason: "Too small.")
        #expect(LocalModelText.tag(weak) == nil)
        #expect(LocalModelText.warning(weak) == "Too small.")
        let weakWithoutWords = FoundModel(address: "a", model: "m", name: "m", tools: .weak)
        #expect(
            LocalModelText.warning(weakWithoutWords)
                == "Likely too weak at tools: edits and commands may fail")
        let none = FoundModel(address: "a", model: "m", name: "m", tools: .noTools)
        #expect(
            LocalModelText.warning(none)
                == "Can't use tools, so an agent can't edit files or run commands")
        let unknown = FoundModel(address: "a", model: "m", name: "m", tools: .unknown)
        #expect(LocalModelText.tag(unknown) == nil)
        #expect(LocalModelText.warning(unknown) == nil)
        let added = FoundModel(address: "a", model: "m", name: "m", added: true)
        #expect(LocalModelText.tag(added) == "Added")
    }

    @Test func downloadedModelsSayWhereAndWhatToDo() {
        let model = DownloadedModel(
            name: "d", source: "Ollama models folder", path: "/p", hint: "start Ollama to use it",
            start: .ollama)
        #expect(LocalModelText.downloaded(model) == "Ollama models folder · start Ollama to use it")
    }

    @Test func addSaysHowMany() {
        #expect(LocalModelText.add(count: 0) == "Add models")
        #expect(LocalModelText.add(count: 1) == "Add 1 model")
        #expect(LocalModelText.add(count: 2) == "Add 2 models")
    }

    /// The line under Check: what answered at the address it gives, counting the models
    /// that cannot chat, and which engines chats on it run on.
    @Test func checkingSaysWhatAnswered() {
        let server = LocalServerInfo(
            address: "localhost:8080", app: nil, messages: false, responses: false, chat: true)
        let model = FoundModel(address: "localhost:8080", model: "m", name: "m")
        let other = OtherModel(address: "localhost:8080", model: "e", name: "e", kind: .embedding)
        let found = LocalCheck(ok: true, server: server, models: [model], others: [other])
        #expect(
            LocalModelText.checked(found, typed: "http://localhost:8080/v1")
                == LocalModelText.CheckLine(
                    text:
                        "A server answered at localhost:8080 with 2 models. Chats on it can run on Claude Code or Codex.",
                    ok: true))
        var claudeOnly = LocalCheck(
            ok: true,
            server: LocalServerInfo(
                address: "x", app: "Ollama", messages: true, responses: false, chat: false),
            models: [model])
        #expect(
            LocalModelText.checked(claudeOnly, typed: "x").text
                == "Ollama answered at x with 1 model. Chats on it run on Claude Code.")
        claudeOnly.server = LocalServerInfo(
            address: "x", app: nil, messages: false, responses: true, chat: false)
        #expect(
            LocalModelText.checked(claudeOnly, typed: "x").text
                == "A server answered at x with 1 model. Chats on it run on Codex.")
    }

    /// A server none of whose chat APIs answers is never called usable, even when the daemon
    /// says ok: it once read "It works with .".
    @Test func aServerWithoutAChatAPIIsNeverUsable() {
        let noAPI =
            "The server at x answered, but it has none of the chat APIs that Claude Code and Codex use, so chats can't run on it."
        let silent = LocalServerInfo(
            address: "x", app: "LM Studio", messages: false, responses: false, chat: false)
        let model = FoundModel(address: "x", model: "m", name: "m")
        #expect(
            LocalModelText.checked(
                LocalCheck(ok: true, server: silent, models: [model]), typed: "x")
                == LocalModelText.CheckLine(text: noAPI, ok: false))
        #expect(
            LocalModelText.checked(LocalCheck(ok: false, error: .noAPI), typed: "x")
                == LocalModelText.CheckLine(text: noAPI, ok: false))
        #expect(
            LocalModelText.checked(LocalCheck(ok: false, error: .unknown), typed: "x").text == noAPI
        )
        #expect(LocalModelText.checked(LocalCheck(ok: false), typed: "x").text == noAPI)
        // Ok without a server says nothing works either.
        #expect(
            LocalModelText.checked(LocalCheck(ok: true, models: [model]), typed: "x").ok == false)
    }

    @Test func aFailedCheckSaysWhy() {
        #expect(
            LocalModelText.checked(
                LocalCheck(ok: false, error: .unreachable), typed: "localhost:8081")
                == LocalModelText.CheckLine(
                    text:
                        "Nothing answered at localhost:8081. Start the app that serves your model, then Check again.",
                    ok: false))
        #expect(
            LocalModelText.checked(LocalCheck(ok: false, error: .noTools), typed: "localhost:5001")
                .text
                == "The server at localhost:5001 answered, but it can't run tools, so an agent can't edit files or run commands on it."
        )
        #expect(
            LocalModelText.checked(LocalCheck(ok: false, error: .noModels), typed: "a").text
                == "The server at a answered, but it has no models loaded. Load one, then Check again."
        )
        let others = LocalCheck(
            ok: false, error: .noModels,
            others: [OtherModel(address: "a", model: "w", name: "w", kind: .audio)])
        #expect(
            LocalModelText.checked(others, typed: "a").text
                == "The server at a answered, but none of its models can chat.")
    }

    @Test func theWeakBarNamesTheModel() {
        #expect(
            LocalModelText.weakBar(Self.model("qwen3-4b", tools: .weak))
                == "qwen3-4b is likely too weak at tool use: file edits and commands may fail. A model of about 20B or larger works better."
        )
        #expect(
            LocalModelText.weakBar(Self.model("tiny", tools: .noTools))
                == "tiny can't use tools: file edits and commands will fail. Choose a model that can."
        )
    }

    @Test func theDownCardNamesTheAppAndAddress() {
        let down = LocalServerDown(app: "LM Studio", address: "localhost:1234", start: .lmstudio)
        #expect(LocalModelText.downTitle(down) == "LM Studio is not running at localhost:1234")
        #expect(
            LocalModelText.downBody(down)
                == "Start LM Studio's server, then Retry. Your message is kept and nothing was lost."
        )
        let bare = LocalServerDown(app: nil, address: nil, start: nil)
        #expect(LocalModelText.downTitle(bare) == "The model's server is not running")
        #expect(
            LocalModelText.downBody(bare)
                == "Start the app that serves your model, then Retry. Your message is kept and nothing was lost."
        )
    }

    @Test func theChipCountsTodaysTokens() {
        #expect(LocalModelText.chip(tokens: 48_600) == "Local · 49k tokens today")
        #expect(LocalModelText.chip(tokens: 0) == "Local · 0 tokens today")
    }

    @Test func accountsNoteNamesTheEngine() {
        #expect(
            LocalModelText.accountsNote(engine: "claude")
                == "Chats on a local model run on Claude Code; to use Codex, change \"Tools for local models from\" in a model menu. No limits apply, so Usage shows token counts only."
        )
        #expect(
            LocalModelText.accountsNote(engine: "codex")
                == "Chats on a local model run on Codex; to use Claude Code, change \"Tools for local models from\" in a model menu. No limits apply, so Usage shows token counts only."
        )
    }

    @Test func aChatHeaderNamesTheModelAndEngine() {
        #expect(LocalModelText.header(Self.model("q"), engine: "claude") == "q · Claude Code")
    }
}
