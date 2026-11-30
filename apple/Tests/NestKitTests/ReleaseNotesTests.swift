import Foundation
import Testing

@testable import NestKit

/// B175: the notes of the version Nest was updated to, shown once after the update, and
/// every version's notes in Settings > Features.
@MainActor
@Suite struct ReleaseNotesTests {
    static let newest = Release(
        version: "0.3.0", date: "2026-11-29",
        changes: ["Pin a chat to the top.", "The Board groups by project."], isNew: true)
    static let older = Release(version: "0.2.1", date: "2026-11-24", changes: ["Faster lists."])

    let api = FakeAPI()
    let store: ReleaseNotesStore

    init() {
        store = ReleaseNotesStore(api: api)
    }

    private func answer(afterUpdate: String?, newest isNew: Bool = true) {
        var newest = Self.newest
        newest.isNew = isNew
        api.set {
            $0.releaseNotes = ReleaseNotes(
                releases: [newest, Self.older], afterUpdate: afterUpdate)
        }
    }

    @Test func decodesTheDaemonsAnswer() {
        let notes = Fixture.decode(
            ReleaseNotes.self,
            json: """
                {"releases": [
                  {"version": "0.3.0", "date": "2026-11-29",
                   "changes": ["Pin a chat to the top.", "The Board groups by project."],
                   "new": true},
                  {"version": "0.2.1", "date": "2026-11-24", "changes": ["Faster lists."],
                   "new": false}],
                 "after_update": "0.3.0"}
                """)
        #expect(notes == ReleaseNotes(releases: [Self.newest, Self.older], afterUpdate: "0.3.0"))
        let none = Fixture.decode(
            ReleaseNotes.self, json: #"{"releases": [], "after_update": null}"#)
        #expect(none == ReleaseNotes(releases: []))
    }

    @Test func theNoteShowsOnlyWhenTheDaemonNamesAVersion() async {
        answer(afterUpdate: nil)
        await store.load()
        #expect(store.notes?.releases.count == 2)
        #expect(store.note == nil)

        answer(afterUpdate: "0.3.0")
        await store.load()
        #expect(store.note == Self.newest)
        #expect(store.hasEarlier)

        // A version the list does not have shows nothing.
        answer(afterUpdate: "0.9.0")
        await store.load()
        #expect(store.note == nil)
    }

    @Test func closingHidesTheNoteAtOnceAndReportsIt() async throws {
        answer(afterUpdate: "0.3.0")
        await store.load()
        // The daemon's answer is still the old one: the note stays away all the same.
        api.fail("markReleaseNotesSeen")
        store.closeNote()
        #expect(store.note == nil)
        await api.untilCalls { $0.contains("markReleaseNotesSeen 0.3.0 note") }
        try await Task.sleep(for: .milliseconds(20))
        #expect(store.note == nil)
    }

    @Test func aDaemonWithoutNotesShowsNothing() async {
        api.fail("releaseNotes", with: APIError.server(status: 404, detail: "Not Found"))
        await store.load()
        #expect(store.notes == nil)
        #expect(store.note == nil)
        await store.listShown()
        #expect(!api.calls.contains { $0.hasPrefix("markReleaseNotesSeen") })
    }

    @Test func theListKeepsTheFreshVersionNewAndReportsItOnce() async {
        answer(afterUpdate: nil)
        await store.load()
        // The daemon answers the report with the version no longer new.
        answer(afterUpdate: nil, newest: false)
        await store.listShown()
        let shown = store.notes!.releases
        #expect(!shown[0].isNew)
        #expect(store.isNew(shown[0]))
        #expect(!store.isNew(shown[1]))

        // Gone and shown again, as after Settings closed and opened, it is not new any more.
        store.listHidden()
        #expect(!store.isNew(store.notes!.releases[0]))
        await store.listShown()
        #expect(!store.isNew(store.notes!.releases[0]))
        #expect(
            api.calls.filter { $0.hasPrefix("markReleaseNotesSeen") } == [
                "markReleaseNotesSeen 0.3.0 list"
            ])
    }

    @Test func theDayReadsDayThenMonthWithTheYearOnlyWhenNotThisOne() {
        var calendar = Calendar(identifier: .gregorian)
        // Far west of UTC, where a day read as a UTC instant would move back by one.
        calendar.timeZone = TimeZone(identifier: "Pacific/Honolulu")!
        let now = calendar.date(from: DateComponents(year: 2026, month: 11, day: 30))!
        let text = { ReleaseDay.text($0, now: now, month: $1, calendar: calendar) }
        #expect(text("2026-11-29", .long) == "29 November")
        #expect(text("2026-11-01", .short) == "1 Nov")
        #expect(text("2025-12-31", .short) == "31 Dec 2025")
        #expect(text("2025-12-31", .long) == "31 December 2025")
    }

    @Test func settingsSearchFindsTheReleaseNotes() {
        let listed = SettingsPage.listed(projects: [], query: "release notes")
        #expect(listed.pages == [.features])
    }
}
