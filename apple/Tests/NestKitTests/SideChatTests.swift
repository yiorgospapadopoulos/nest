import Foundation
import Testing

@testable import NestKit

/// The Mac's side chat button (B177.8.5): the dot shows only for an unread answer while the
/// side chat is closed, and goes when the daemon has no side chat for the chat.
@Suite @MainActor struct SideChatTests {
    private func updated(unread: Bool) -> Event {
        Fixture.decode(
            Event.self,
            json: #"""
                {"id": null, "ts": "2026-12-08T10:00:01Z", "type": "side_chat.updated",
                 "session_id": "s1",
                 "payload": {"side_chat": {"session_id": "s1", "state": "idle", "messages": [],
                  "streaming_text": "", "error": null, "unread": \#(unread)}}}
                """#)
    }

    @Test func theDotShowsForAnUnreadAnswerOnlyWhileClosed() {
        let store = SideChatStore(api: FakeAPI())
        store.apply(updated(unread: true))
        #expect(store.hasUnread("s1"))

        store.setOpen("s1", true)
        #expect(!store.hasUnread("s1"))

        store.apply(updated(unread: false))
        store.setOpen("s1", false)
        #expect(!store.hasUnread("s1"))
    }

    @Test func noSideChatOnTheDaemonDropsTheDot() async {
        let api = FakeAPI()
        let store = SideChatStore(api: api)
        store.apply(updated(unread: true))
        await store.load("s1")
        #expect(!store.hasUnread("s1"))

        store.apply(updated(unread: true))
        store.apply(
            Fixture.decode(
                Event.self,
                json:
                    #"{"id":null,"ts":"2026-12-08T10:00:02Z","type":"side_chat.closed","session_id":"s1","payload":{"session_id":"s1"}}"#
            ))
        #expect(!store.hasUnread("s1"))
    }

    @Test func aReconnectReadsTheSideChatsAgain() async {
        let api = FakeAPI()
        let store = SideChatStore(api: api)
        await store.load("s1")
        api.set { $0.sideChats["s1"] = SideChatView(sessionID: "s1", unread: true) }
        await store.reconnected()
        #expect(store.hasUnread("s1"))
    }

    @Test func theSideChatPageHasItsOwnAddressAndCloseMessage() {
        let base = URL(string: "http://127.0.0.1:8765")!
        let url = WebPaneBridge.address(base: base, target: .sideChat("s1"))
        #expect(url?.query == "side=s1")
        #expect(WebPaneBridge.parse(["kind": "closeSideChat"]) == .closeSideChat)
    }
}
