import Foundation
import Testing

@testable import NestKit

@Suite("File references")
struct FileReferenceTests {
    /// The web's twin reads the same file, so the two cannot drift apart.
    private struct Cases: Decodable {
        struct Text: Decodable {
            let text: String
            let shown: [String]

            init(from decoder: any Decoder) throws {
                var parts = try decoder.unkeyedContainer()
                text = try parts.decode(String.self)
                shown = try parts.decode([String].self)
            }
        }
        struct Whole: Decodable {
            let text: String
            let path: String?

            init(from decoder: any Decoder) throws {
                var parts = try decoder.unkeyedContainer()
                text = try parts.decode(String.self)
                path = try parts.decodeIfPresent(String.self)
            }
        }

        let there: Set<String>
        let text: [Text]
        let code: [Whole]
        let line: [Whole]
        let link: [Whole]
    }

    private let cases: Cases

    init() throws {
        let file = URL(filePath: #filePath).deletingLastPathComponent()
            .appending(path: "../../../web/src/ui/fileRefs.cases.json")
        cases = try JSONDecoder().decode(Cases.self, from: Data(contentsOf: file))
    }

    @Test("the list shared with the web: what is there and named is found, and nothing else")
    func shared() {
        for item in cases.text {
            let scalars = Array(item.text.unicodeScalars)
            let found = FileReference.inText(item.text) { path, bare in
                cases.there.contains(path) && !(bare && path == "src")
            }
            #expect(
                found.map { FileReference.string(scalars[$0.start..<$0.end]) } == item.shown,
                "\(item.text)")
        }
        for item in cases.code {
            #expect(FileReference.inCode(item.text)?.path == item.path, "\(item.text)")
        }
        for item in cases.line {
            #expect(FileReference.inLine(item.text) == item.path, "\(item.text)")
        }
        for item in cases.link {
            #expect(FileReference.inLink(item.text) == item.path, "\(item.text)")
        }
    }

    @Test("only so many readings of a word made to have millions are tried")
    func hostile() {
        var asked = 0
        let text =
            "a/" + String(repeating: ",a", count: 10_000) + " and file:///a"
            + String(repeating: ",", count: 60_000)
        let found = FileReference.inText(text) { _, _ in
            asked += 1
            return false
        }
        #expect(found.isEmpty)
        #expect(asked <= 5000)
    }

    @Test("a message links only places that are there, web addresses in code and dev servers")
    func runs() {
        let text = """
            See [the plan](plans/plan.md), `web/App.tsx:42`, ~/notes, gone/b.md and and/or, or \
            `https://a.b/c` on localhost:5173/x.

            ```
            web/App.tsx
            read web/App.tsx
            ```
            """
        let there = ["plans/plan.md", "web/App.tsx", "~/notes"]
        #expect(Set(TextLinks.candidates(text)).isSuperset(of: there + ["gone/b.md", "and/or"]))
        let links = TextLinks(here: true) {
            there.contains($0)
                ? Place(path: $0, opens: .viewer, folder: $0 == "~/notes", reveal: true) : nil
        }
        let runs = RichText.paragraphs(text, links: links).map(\.runs)
        #expect(
            runs.flatMap { $0 }.compactMap(\.place?.path)
                == ["plans/plan.md", "web/App.tsx", "~/notes", "web/App.tsx"])
        #expect(
            runs.flatMap { $0 }.compactMap { $0.link?.absoluteString }
                == ["https://a.b/c", "http://localhost:5173/x"])
        #expect(
            runs[0].map(\.text).joined()
                == "See the plan, web/App.tsx:42, ~/notes, gone/b.md and and/or, or https://a.b/c on localhost:5173/x."
        )
        #expect(runs[1].map(\.text).joined() == "web/App.tsx\nread web/App.tsx")

        let away = RichText.paragraphs(text, links: TextLinks(here: false) { _ in nil })
        #expect(
            away.flatMap(\.runs).compactMap { $0.link?.absoluteString } == ["https://a.b/c"])
    }

    @Suite("opening")
    struct Opening {
        private func tree() throws -> (top: URL, folder: String) {
            let manager = FileManager.default
            let top = manager.temporaryDirectory.appending(path: UUID().uuidString)
            let project = top.appending(path: "project")
            let outside = top.appending(path: "outside")
            try manager.createDirectory(
                at: project.appending(path: "docs"), withIntermediateDirectories: true)
            try manager.createDirectory(at: outside, withIntermediateDirectories: true)
            try Data().write(to: project.appending(path: "docs/plan.md"))
            try Data().write(to: project.appending(path: "run.command"))
            try Data().write(to: outside.appending(path: "key.md"))
            try manager.createSymbolicLink(
                at: project.appending(path: "key.md"),
                withDestinationURL: outside.appending(path: "key.md"))
            try manager.createSymbolicLink(
                at: project.appending(path: "away"), withDestinationURL: outside)
            try manager.createSymbolicLink(
                at: project.appending(path: "near.md"),
                withDestinationURL: project.appending(path: "docs/plan.md"))
            return (top, project.path)
        }

        @Test("a regular file inside the chat's folder resolves to its real path")
        func allowed() throws {
            let (top, folder) = try tree()
            defer { try? FileManager.default.removeItem(at: top) }
            let plan = try #require(FileReference.resolve("docs/plan.md", in: folder))
            #expect(plan.hasSuffix("/project/docs/plan.md"))
            #expect(FileReference.resolve("./docs/../docs/plan.md", in: folder) == plan)
            #expect(FileReference.resolve(plan, in: folder) == plan)
            #expect(FileReference.resolve(folder + "/docs/plan.md", in: folder) == plan)
            #expect(FileReference.resolve("near.md", in: folder) == plan)
        }

        @Test("escapes, links out, folders and missing files are refused")
        func refused() throws {
            let (top, folder) = try tree()
            defer { try? FileManager.default.removeItem(at: top) }
            for path in [
                "../outside/key.md", "docs/../../outside/key.md", "key.md", "away/key.md",
                top.path + "/outside/key.md", "/etc/passwd", "docs", ".", "missing.md",
            ] {
                #expect(FileReference.resolve(path, in: folder) == nil, "\(path)")
            }
            #expect(FileReference.resolve("docs/plan.md", in: "project") == nil)
            #expect(FileReference.resolve("docs/plan.md", in: folder + "/gone") == nil)
            #expect(FileReference.resolve("/etc/passwd", in: "/") == nil)
        }
    }
}
