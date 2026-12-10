import Foundation
import Testing

@testable import NestKit

/// What a chat's sidebar row says it runs on.
@MainActor @Suite struct RowEngineTests {
    let api = FakeAPI()

    private func loaded() async -> ProvidersStore {
        api.set {
            $0.localList = LocalModelList(models: [
                Fixture.decode(
                    LocalModel.self,
                    json: LocalModelDecodingTests.modelJSON.replacingOccurrences(
                        of: #""name": "qwen3-coder-30b""#, with: #""name": "Qwen3 Coder 30B""#))
            ])
        }
        let store = ProvidersStore(api: api)
        await store.local.load()
        return store
    }

    private func chat(_ provider: String, _ model: String?) -> Session {
        var session = Fixture.sessions[0]
        session.provider = provider
        session.model = model
        return session
    }

    private let claude = ModelCatalog(
        models: [
            ModelInfo(
                value: "opus", displayName: "Opus 5.5", description: "", effortLevels: [],
                supportsEffort: false)
        ], defaultModel: "opus")

    @Test func shortensALocalModelToFiveLetters() async {
        #expect(
            ["Qwen3 Coder", "Llama", "Phi", "Qwen 3"].map(RowEngine.shortened)
                == ["Qwen3..", "Llama", "Phi", "Qwen.."])
        let engine = await loaded().rowEngine(of: chat("codex", "local:lm_1"), claude: claude)
        #expect(engine.provider == "codex")
        #expect(engine.label == "Qwen3 Coder 30B")
        #expect(engine.short == "Qwen3..")
    }

    @Test func aRemovedLocalModelReadsLocalNeverItsID() async {
        let engine = await loaded().rowEngine(of: chat("claude", "local:gone"), claude: claude)
        #expect(engine.label == "Local")
        #expect(engine.short == "Local")
    }

    @Test func namesTheEngineAndTheModel() async {
        let store = await loaded()
        let label = { store.rowEngine(of: $0, claude: claude).label }
        #expect(label(chat("claude", "opus")) == "Claude Code, Opus 5.5")
        #expect(label(chat("claude", nil)) == "Claude Code, Opus 5.5")
        // Its list is not loaded: the model as it is, and no engine is started to name it.
        #expect(label(chat("codex", "gpt-5.5")) == "Codex, gpt-5.5")
        #expect(label(chat("codex", nil)) == "Codex")
        #expect(store.rowEngine(of: chat("claude", "opus"), claude: claude).short == nil)
    }
}
