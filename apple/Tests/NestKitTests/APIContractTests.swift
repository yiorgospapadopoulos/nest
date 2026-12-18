import Foundation
import Testing

@testable import NestKit

/// B178: the request bodies the Mac app sends, as JSON files the daemon's tests check
/// against its OpenAPI contract (`daemon/tests/test_api_contract.py`). The response
/// fixtures are checked there too, so a field renamed on either side fails a test.
@Suite struct APIContractTests {
    private static func encoded(_ value: some Encodable) throws -> NSObject {
        let data = try NestJSON.encoder.encode(value)
        return try JSONSerialization.jsonObject(with: data) as! NSObject
    }

    private static func fixture(_ name: String) throws -> NSObject {
        try JSONSerialization.jsonObject(with: Fixture.data("requests/\(name)")) as! NSObject
    }

    static let names = [
        "create_session", "update_session", "message", "approve", "resolve_approval_plan",
        "resolve_approval_answers",
    ]

    private static func request(_ name: String) -> any Encodable {
        switch name {
        case "create_session":
            CreateSessionRequest(
                repo: "todo-ui", prompt: "Add a dark mode", mode: .worktree, model: "opus",
                effort: .high, permissionMode: .acceptEdits, attachmentIDs: ["att-1"],
                branch: "dark-mode", provider: "codex", sandbox: true)
        case "update_session": UpdateSessionRequest(effort: .low, title: "Dark mode", pinned: true)
        case "message": MessageRequest(text: "Go on", attachmentIDs: [], interrupt: true)
        case "approve":
            ApproveRequest(
                commitMessage: "Add a dark mode", files: ["src/theme.ts"], push: false,
                openPR: false, expectedHead: "2222222222222222222222222222222222222222",
                expectedFingerprint: "fp-1")
        case "resolve_approval_plan": ResolveApprovalRequest.approvePlan()
        default: ResolveApprovalRequest.answer(["Which queue?": ["Redis"]])
        }
    }

    @Test(arguments: names)
    func theRequestEncodesAsItsFixture(_ name: String) throws {
        #expect(try Self.encoded(Self.request(name)) == Self.fixture(name))
    }
}
