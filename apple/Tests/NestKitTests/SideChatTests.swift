import Foundation
import Testing

@testable import NestKit

/// Ephemeral side chats on Mac (B177.8): decoding, live event updates, bring-back, discard.
@Suite struct SideChatTests {
    @Test func decodesSideChatEvents() {
        let updatedJSON = #"""
            {
              "id": null,
              "ts": "2026-12-08T10:00:00Z",
              "type": "side_chat.updated",
              "session_id": "s1",
              "payload": {
                "side_chat": {
                  "session_id": "s1",
                  "state": "idle",
                  "messages": [
                    {
                      "id": "u1",
                      "role": "user",
                      "text": "Quick check?",
                      "created_at": "2026-12-08T10:00:00Z",
                      "brought_back": false
                    },
                    {
                      "id": "a1",
                      "role": "assistant",
                      "text": "Looks clean.",
                      "created_at": "2026-12-08T10:00:01Z",
                      "brought_back": true
                    }
                  ],
                  "streaming_text": "",
                  "error": null
                }
              }
            }
            """#
        let updated = Fixture.decode(Event.self, json: updatedJSON)
        guard case .sideChatUpdated(let view) = updated.body else {
            Issue.record("expected sideChatUpdated")
            return
        }
        #expect(view.sessionID == "s1")
        #expect(view.state == .idle)
        #expect(view.messages.count == 2)
        #expect(view.messages[1].broughtBack)

        let delta = Fixture.decode(
            Event.self,
            json:
                #"{"id":null,"ts":"2026-12-08T10:00:00Z","type":"side_chat.delta","session_id":"s1","payload":{"text":"Hello"}}"#
        )
        #expect(delta.body == .sideChatDelta("Hello"))

        let closed = Fixture.decode(
            Event.self,
            json:
                #"{"id":null,"ts":"2026-12-08T10:00:00Z","type":"side_chat.closed","session_id":"s1","payload":{"session_id":"s1"}}"#
        )
        #expect(closed.body == .sideChatClosed)
    }

    @Test @MainActor func storeTracksSendStreamBringBackAndClose() async throws {
        let api = FakeAPI()
        api.set { $0.sessions = [Fixture.session("s1")] }
        let store = SideChatStore(api: api)

        let sent = try await store.send("s1", text: "What branch is this?")
        #expect(sent.state == .running)
        #expect(store.isActive("s1"))

        store.apply(
            Fixture.decode(
                Event.self,
                json:
                    #"{"id":null,"ts":"2026-12-08T10:00:00Z","type":"side_chat.delta","session_id":"s1","payload":{"text":"Branch "}}"#
            ))
        store.apply(
            Fixture.decode(
                Event.self,
                json:
                    #"{"id":null,"ts":"2026-12-08T10:00:00Z","type":"side_chat.delta","session_id":"s1","payload":{"text":"main."}}"#
            ))
        #expect(store.view(of: "s1")?.streamingText == "Branch main.")

        let updatedEvent = Fixture.decode(
            Event.self,
            json: #"""
                {
                  "id": null,
                  "ts": "2026-12-08T10:00:01Z",
                  "type": "side_chat.updated",
                  "session_id": "s1",
                  "payload": {
                    "side_chat": {
                      "session_id": "s1",
                      "state": "idle",
                      "messages": [
                        {"id": "u1", "role": "user", "text": "What branch is this?", "created_at": "2026-12-08T10:00:00Z", "brought_back": false},
                        {"id": "a1", "role": "assistant", "text": "Branch main.", "created_at": "2026-12-08T10:00:01Z", "brought_back": false}
                      ],
                      "streaming_text": "",
                      "error": null
                    }
                  }
                }
                """#)
        store.apply(updatedEvent)
        #expect(store.view(of: "s1")?.state == .idle)
        #expect(store.view(of: "s1")?.messages.count == 2)

        _ = try await store.bringBack("s1", messageID: "a1", close: true)
        #expect(store.view(of: "s1") == nil)
        #expect(!store.isActive("s1"))

        store.apply(updatedEvent)
        store.apply(
            Fixture.decode(
                Event.self,
                json:
                    #"{"id":1,"ts":"2026-12-08T10:00:02Z","type":"session.deleted","session_id":"s1","payload":{"session_id":"s1"}}"#
            ))
        #expect(store.view(of: "s1") == nil)
    }
}
