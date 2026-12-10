import Foundation

/// Inline styles of a run of message text.
public struct TextStyle: OptionSet, Sendable, Hashable {
    public let rawValue: Int

    public init(rawValue: Int) {
        self.rawValue = rawValue
    }

    public static let bold = TextStyle(rawValue: 1 << 0)
    public static let italic = TextStyle(rawValue: 1 << 1)
    public static let code = TextStyle(rawValue: 1 << 2)
    public static let strikethrough = TextStyle(rawValue: 1 << 3)
}

/// A stretch of text with one style and, for links, where it points.
public struct TextRun: Sendable, Hashable {
    public var text: String
    public var style: TextStyle
    public var link: URL?
    /// The file or folder it names, which is there.
    public var place: Place?

    public init(_ text: String, style: TextStyle = [], link: URL? = nil, place: Place? = nil) {
        self.text = text
        self.style = style
        self.link = link
        self.place = place
    }
}

/// A table with its cells read into runs.
public struct RichTable: Sendable, Hashable {
    public let aligns: [MarkdownTable.Alignment]
    public let header: [[TextRun]]
    public let rows: [[[TextRun]]]

    public init(aligns: [MarkdownTable.Alignment], header: [[TextRun]], rows: [[[TextRun]]]) {
        self.aligns = aligns
        self.header = header
        self.rows = rows
    }
}

/// One paragraph of a message as the transcript lays it out.
public struct RichParagraph: Sendable, Hashable {
    public enum Role: Sendable, Hashable {
        case body
        case heading(level: Int)
        case listItem(marker: String, level: Int)
        /// A whole fenced block; its runs hold every line.
        case code(language: String?)
        /// A whole table; it has no runs of its own.
        case table(RichTable)
        /// A horizontal rule; its one run is what it copies as.
        case rule
    }

    /// The list item a block sits under, which sets its indent.
    public struct Under: Sendable, Hashable {
        public let level: Int
        public let marker: String

        public init(level: Int, marker: String) {
            self.level = level
            self.marker = marker
        }
    }

    /// The space above a paragraph.
    public enum Spacing: Sendable, Hashable {
        /// The first paragraph.
        case none
        /// Between items of one list.
        case tight
        /// Between blocks.
        case block
    }

    public let role: Role
    public let runs: [TextRun]
    public let spacing: Spacing
    public let under: Under?
    /// Part of a block quote; neighbouring quoted paragraphs share one box.
    public let quoted: Bool

    public init(
        role: Role, runs: [TextRun], spacing: Spacing, under: Under? = nil, quoted: Bool = false
    ) {
        self.role = role
        self.runs = runs
        self.spacing = spacing
        self.under = under
        self.quoted = quoted
    }

    /// What precedes the runs on screen: a list marker and a tab to the hanging indent.
    public var prefix: String {
        if case .listItem(let marker, _) = role {
            return marker + "\t"
        }
        return ""
    }
}

/// What a message's text may link besides the web links Markdown makes (B177.8.11): the files
/// and folders `place` knows are there, addresses in code and, where the daemon is on this
/// Mac, its dev servers written without `http://`.
public struct TextLinks {
    public let here: Bool
    public let place: (String) -> Place?

    public init(here: Bool, place: @escaping (String) -> Place?) {
        self.here = here
        self.place = place
    }

    /// Every path the message could mean, to ask the daemon about.
    public static func candidates(_ markdown: String) -> [String] {
        var paths: Set<String> = []
        _ = RichText.paragraphs(
            markdown,
            links: TextLinks(here: false) { path in
                paths.insert(path)
                return nil
            })
        return paths.sorted()
    }

    func there(_ path: String, _ bare: Bool) -> Bool {
        place(path).map { !(bare && $0.folder) } ?? false
    }
}

/// Turns an assistant message's markdown into styled paragraphs, so the app can lay a
/// whole message out as one selectable text.
public enum RichText {
    /// A longer code block is mostly a list no one clicks through line by line.
    private static let mostLines = 400

    public static func paragraphs(_ markdown: String, links: TextLinks? = nil) -> [RichParagraph] {
        var paragraphs: [RichParagraph] = []
        add(MarkdownBlock.parse(markdown), links, under: nil, quoted: false, to: &paragraphs)
        return paragraphs
    }

    private static func add(
        _ blocks: [MarkdownBlock], _ links: TextLinks?, under: RichParagraph.Under?, quoted: Bool,
        to paragraphs: inout [RichParagraph]
    ) {
        for block in blocks {
            let role: RichParagraph.Role
            let runs: [TextRun]
            switch block {
            case .paragraph(let text):
                (role, runs) = (.body, self.runs(text, links: links))
            case .heading(let level, let text):
                (role, runs) = (.heading(level: level), self.runs(text, links: links))
            case .listItem(let marker, let level, let text):
                let depth = level + (under.map { $0.level + 1 } ?? 0)
                let inner = RichParagraph.Role.listItem(marker: marker, level: depth)
                (role, runs) = (inner, self.runs(text, links: links))
            case .code(let language, let text):
                (role, runs) = (.code(language: language), codeRuns(text, links))
            case .table(let table):
                (role, runs) = (.table(self.table(table, links)), [])
            case .rule:
                (role, runs) = (.rule, [TextRun("---")])
            case .quote(let inner):
                add(inner, links, under: under, quoted: true, to: &paragraphs)
                continue
            case .underItem(let level, let marker, let inner):
                let depth = level + (under.map { $0.level + 1 } ?? 0)
                add(
                    inner, links, under: .init(level: depth, marker: marker), quoted: quoted,
                    to: &paragraphs)
                continue
            }
            let spacing: RichParagraph.Spacing =
                switch (paragraphs.last?.role, role) {
                case (nil, _): .none
                case (.listItem?, .listItem): .tight
                default: .block
                }
            paragraphs.append(
                RichParagraph(
                    role: role, runs: runs, spacing: spacing, under: under, quoted: quoted))
        }
    }

    private static func table(_ table: MarkdownTable, _ links: TextLinks?) -> RichTable {
        RichTable(
            aligns: table.aligns, header: table.header.map { runs($0, links: links) },
            rows: table.rows.map { $0.map { runs($0, links: links) } })
    }

    /// Inline markdown as runs. Foundation's parser also links bare web addresses; text
    /// it cannot read is shown as written, and links of other schemes as plain text. What
    /// names a file carries its place: never as a link, so `SafeLink` stays the only way to one.
    static func runs(
        _ text: String, links: TextLinks? = nil,
        parse: (String) throws -> AttributedString = parseInline
    ) -> [TextRun] {
        let attributed = (try? parse(text)) ?? AttributedString(text)
        return attributed.runs.flatMap { run -> [TextRun] in
            let intent = run.inlinePresentationIntent ?? []
            var style: TextStyle = []
            if intent.contains(.stronglyEmphasized) { style.insert(.bold) }
            if intent.contains(.emphasized) { style.insert(.italic) }
            if intent.contains(.code) { style.insert(.code) }
            if intent.contains(.strikethrough) { style.insert(.strikethrough) }
            let shown = String(attributed[run.range].characters)
            if let link = run.link {
                // Only links the app may open stay links (`SafeLink`).
                if SafeLink.allows(link) { return [TextRun(shown, style: style, link: link)] }
                let path = links == nil ? nil : FileReference.inLink(link.relativeString)
                return [TextRun(shown, style: style, place: path.flatMap { links?.place($0) })]
            }
            guard let links else { return [TextRun(shown, style: style)] }
            guard style.contains(.code) else { return plainRuns(shown, style: style, links) }
            if let address = WebAddress.whole(shown, here: links.here) {
                return [TextRun(shown, style: style, link: address)]
            }
            let named = FileReference.inCode(shown).flatMap {
                links.there($0.path, $0.bare) ? links.place($0.path) : nil
            }
            return [TextRun(shown, style: style, place: named)]
        }
    }

    /// Text with no marks of its own, split where it names something.
    private static func plainRuns(
        _ text: String, style: TextStyle, _ links: TextLinks
    ) -> [TextRun] {
        let scalars = Array(text.unicodeScalars)
        var found = FileReference.inText(scalars, there: links.there).map {
            (range: $0.start..<$0.end, link: URL?.none, place: links.place($0.path))
        }
        if links.here {
            found += WebAddress.local(in: scalars).map { ($0.range, $0.url, nil) }
            found.sort { $0.range.lowerBound < $1.range.lowerBound }
        }
        var runs: [TextRun] = []
        var last = 0
        func add(_ range: Range<Int>, link: URL? = nil, place: Place? = nil) {
            guard !range.isEmpty else { return }
            runs.append(
                TextRun(
                    FileReference.string(scalars[range]), style: style, link: link, place: place))
        }
        for part in found where part.range.lowerBound >= last {
            add(last..<part.range.lowerBound)
            add(part.range, link: part.link, place: part.place)
            last = part.range.upperBound
        }
        add(last..<scalars.count)
        return runs.isEmpty ? [TextRun(text, style: style)] : runs
    }

    /// A code block: a line that is a path or a web address and nothing else is a link.
    private static func codeRuns(_ text: String, _ links: TextLinks?) -> [TextRun] {
        guard let links else { return [TextRun(text, style: .code)] }
        var runs: [TextRun] = []
        var plain = ""
        func flush() {
            if !plain.isEmpty { runs.append(TextRun(plain, style: .code)) }
            plain = ""
        }
        let lines = text.split(separator: "\n", omittingEmptySubsequences: false)
        for (index, line) in lines.enumerated() {
            if index > 0 { plain += "\n" }
            let shown = FileReference.trimmed(line)
            let link = index < mostLines ? WebAddress.whole(shown, here: links.here) : nil
            let path = index < mostLines && link == nil ? FileReference.inLine(shown) : nil
            let place = path.flatMap { links.place($0) }
            guard link != nil || place != nil, let range = line.range(of: shown) else {
                plain += line
                continue
            }
            plain += line[..<range.lowerBound]
            flush()
            runs.append(TextRun(shown, style: .code, link: link, place: place))
            plain += line[range.upperBound...]
        }
        flush()
        return runs.isEmpty ? [TextRun(text, style: .code)] : runs
    }

    private static func parseInline(_ text: String) throws -> AttributedString {
        try AttributedString(
            markdown: text,
            options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace))
    }
}
