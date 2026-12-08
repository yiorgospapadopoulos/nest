import Foundation
import Testing

@testable import NestKit

/// B177.8.1: chats started by a chat nest under it instead of repeating in the list.
@Suite struct SpawnedChatsTests {
    private func chat(
        _ id: String, by parent: String? = nil, state: SessionState = .idle,
        pinned: Bool = false, archived: Bool = false, created: Double = 0
    ) -> Session {
        var session = Fixture.session(id, state: state, pinned: pinned, archived: archived)
        session.startedBySession = parent
        session.createdAt = Date(timeIntervalSince1970: created)
        return session
    }

    @Test func aStartedChatLeavesTheListOnlyWhileItsParentShowsIt() {
        let sessions = [
            chat("lead"), chat("kid", by: "lead"),
            chat("archived-lead", archived: true), chat("kid-of-archived", by: "archived-lead"),
            chat("closed-lead", state: .closed), chat("kid-of-closed", by: "closed-lead"),
            chat("kid-of-absent", by: "elsewhere"),
            chat("pinned-kid", by: "lead", pinned: true),
            chat("archived-kid", by: "lead", archived: true),
        ]
        #expect(
            SpawnedChats.topLevel(sessions).map(\.id) == [
                "lead", "archived-lead", "kid-of-archived", "closed-lead", "kid-of-closed",
                "kid-of-absent", "pinned-kid", "archived-kid",
            ])
        let listed = SidebarGroup.list(sessions: sessions, chats: []).flatMap(\.entries)
        #expect(!listed.map(\.id).contains("kid"))
    }

    @Test func aParentListsItsStartedChatsOldestFirstWithoutArchivedOnes() {
        let sessions = [
            chat("b", by: "lead", created: 20), chat("a", by: "lead", created: 10),
            chat("gone", by: "lead", archived: true), chat("other", by: "someone"),
        ]
        #expect(SpawnedChats.children(of: "lead", in: sessions).map(\.id) == ["a", "b"])
        #expect(SpawnedChats.hosts(chat("lead")))
        #expect(!SpawnedChats.hosts(chat("lead", state: .closed)))
        #expect(!SpawnedChats.hosts(chat("lead", archived: true)))
    }

    @Test func theParentIsReadFromTheDaemon() {
        #expect(Fixture.session().startedBySession == nil)
        let json = Fixture.json(chat("kid", by: "lead"))
        #expect(json.contains(#""started_by_session":"lead""#))
        #expect(Fixture.decode(Session.self, json: json).startedBySession == "lead")
    }
}
