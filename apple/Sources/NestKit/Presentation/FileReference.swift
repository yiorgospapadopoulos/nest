import Foundation

/// Finds what in a message could name a file or folder (B118, B177.8.11). The text is the
/// agent's and untrusted, and a guess from its look alone makes dead and wrong links, so
/// nothing here decides: each reading of a path, the longest first, is offered to `there`,
/// which knows what the daemon found, and the first that is there is the link. The web's twin
/// is `web/src/ui/fileRefs.ts`; both read the cases in `fileRefs.cases.json` beside it.
public enum FileReference {
    /// A path named in plain text, in Unicode scalar offsets into it.
    public struct Found: Sendable, Hashable {
        public let start: Int
        public let end: Int
        public let path: String
    }

    /// Whether a path is there. `bare`: a name with no folder, which can only name a file.
    public typealias There = (_ path: String, _ bare: Bool) -> Bool

    typealias Text = [Unicode.Scalar]

    /// In a sentence a name with no slash needs one of these: `a.b` is usually not a file.
    private static let common: Set<String> = [
        "bash", "bat", "c", "cc", "cfg", "cjs", "conf", "cpp", "cs", "css", "csv", "cts", "dart",
        "env", "ex", "exs", "fish", "go", "gradle", "graphql", "h", "hpp", "hs", "htm", "html",
        "ini", "java", "js", "json", "jsonc", "jsx", "kt", "kts", "lock", "lua", "markdown", "md",
        "mdx", "mjs", "mm", "mts", "nix", "pdf", "php", "plist", "png", "proto", "ps1", "py",
        "pyi", "rb", "rs", "rst", "sass", "scala", "scss", "sh", "sql", "svelte", "swift", "tf",
        "toml", "ts", "tsv", "tsx", "txt", "vue", "xml", "yaml", "yml", "zsh",
    ]
    /// Marks that end a word of text: quotes, and what stands in a pattern or a shell word.
    private static let endsWord = Set("\"`“”<>|*?:\\".unicodeScalars)
    /// Marks of a pattern or a shell word, not of a path a code span is.
    private static let notInPath = Set(":*?<>|\"".unicodeScalars)
    /// What ends a `file://` address in a sentence.
    private static let notInAddress = Set("\"`“”<>|".unicodeScalars)
    /// Punctuation that can stand around a path or be part of its name; both are tried.
    private static let cut = Set(",;()[]{}='‘’«»…!–—".unicodeScalars)
    /// What cannot stand right before a path (the rest of a URL, a glob) or right after one.
    private static let before = Set(":\\*".unicodeScalars)
    private static let after = Set("*\\<(".unicodeScalars)
    private static let inName = Set(".~/_-".unicodeScalars)
    /// How many more words a name with spaces may have, and how many before its first slash.
    private static let wordsOn = 8
    private static let wordsOnRelative = 4
    private static let wordsBack = 2
    private static let longest = 1024
    private static let longestName = 255
    /// Readings tried in one text. A long word full of commas has millions, which would hold
    /// up the app; past these its paths stay text.
    private static let mostReadings = 5000
    /// Marks dropped from the end of one address: the sentence's own are a few.
    private static let mostMarks = 32

    private struct Word {
        let range: Range<Int>
        let text: ArraySlice<Unicode.Scalar>
        /// One space, and nothing else, stands between it and the next word.
        var joined = false

        var hasSlash: Bool { text.contains("/") }
    }

    // MARK: Finding

    /// The files and folders plain text names, in order.
    public static func inText(_ text: String, there: There) -> [Found] {
        inText(Array(text.unicodeScalars), there: there)
    }

    static func inText(_ text: Text, there: There) -> [Found] {
        var found: [Found] = []
        let words = wordsIn(text)
        var budget = mostReadings
        var done = 0
        for (index, word) in words.enumerated() {
            let start = word.range.lowerBound
            let end = word.range.upperBound
            if start > 0, before.contains(text[start - 1]) { continue }
            let isAddress =
                string(word.text.drop { !isWordLetter($0) }).lowercased() == "file"
                && text[end...].starts(with: "://".unicodeScalars)
            while done < end {
                guard
                    let next = isAddress
                        ? addressAt(end - 4, in: text, &budget, there: there)
                        : reference(in: text, words, index, after: done, &budget, there: there)
                else { break }
                found.append(next)
                done = next.end
            }
        }
        return found
    }

    /// The path a whole code span could be, with an optional line, if it reads as one.
    public static func inCode(_ code: String) -> (path: String, bare: Bool)? {
        let text = trimmed(code)
        if addressPath(text) != nil {
            return inLink(text).map { ($0, false) }
        }
        let path = withoutLine(Array(text.unicodeScalars))
        let shown = string(path)
        let bare = !path.contains("/")
        guard isPath(path), !path.contains(where: notInPath.contains),
            !bare || isCommon(shown) || !path.contains(where: isSpace)
        else {
            return nil
        }
        return (shown, bare)
    }

    /// The path a line of a code block is, when it is nothing else. It needs a slash: a lone
    /// name there is usually one of another folder's.
    public static func inLine(_ line: String) -> String? {
        inCode(line).flatMap { $0.bare ? nil : $0.path }
    }

    /// The path a markdown link with no scheme, or a `file://` one, points at.
    public static func inLink(_ url: String) -> String? {
        let given = trimmed(url)
        let target = addressPath(given) ?? given
        let shown = target.unicodeScalars.prefix { $0 != "#" }
        let bare = string(withoutLine(Array(shown)))
        guard !bare.isEmpty, !hasScheme(bare), let path = bare.removingPercentEncoding,
            isPath(Array(path.unicodeScalars))
        else {
            return nil
        }
        return path
    }

    private static func wordsIn(_ text: Text) -> [Word] {
        var words: [Word] = []
        var at = 0
        while at < text.count {
            let start = at
            while at < text.count, !isSpace(text[at]), !endsWord.contains(text[at]) {
                at += 1
            }
            guard at > start else {
                at += 1
                continue
            }
            if let last = words.last, start == last.range.upperBound + 1, text[start - 1] == " " {
                words[words.count - 1].joined = true
            }
            words.append(Word(range: start..<at, text: text[start..<at]))
        }
        return words
    }

    /// Where a path can start in a word: at its first letter, or after a mark in it.
    private static func starts(of word: Word) -> [Int] {
        word.range.filter { at in
            (at == word.range.lowerBound || cut.contains(word.text[at - 1]))
                && !cut.contains(word.text[at])
        }
    }

    /// Where a path can end in a word, the furthest first: its end, or before a mark in it.
    private static func ends(of word: Word, in text: Text) -> [Int] {
        var ends: [Int] = []
        var trailing = true
        for at in word.range.reversed().map({ $0 + 1 }) {
            let mark = at == word.range.upperBound ? nil : text[at]
            if let mark, mark != ".", !cut.contains(mark) { trailing = false }
            let closes = mark.map { cut.contains($0) || ($0 == "." && trailing) } ?? true
            if closes, at == text.count || !after.contains(text[at]) { ends.append(at) }
        }
        return ends
    }

    /// The word from `index` on that makes it a path: one with a slash, else a file's name.
    private static func pathWord(_ words: [Word], _ index: Int) -> Int? {
        for at in index...(index + wordsBack) where at < words.count {
            let bare = words[at].text.drop {
                !isLetter($0) && !isNumber($0) && !inName.contains($0)
            }
            if bare.contains("/") {
                return at == index || !isRooted(bare) ? at : nil
            }
            guard bare.count <= longestName else { return nil }
            let name = bare.reversed().drop { !isLetter($0) && !isNumber($0) }.reversed()
            if isCommon(string(name)) { return at }
            if !words[at].joined { return nil }
        }
        return nil
    }

    /// The first path that starts in a word, at `done` or later.
    private static func reference(
        in text: Text, _ words: [Word], _ index: Int, after done: Int, _ budget: inout Int,
        there: There
    ) -> Found? {
        let word = words[index]
        guard let from = pathWord(words, index) else { return nil }
        let rooted = isRooted(text[word.range.lowerBound...])
        let ahead = !words[from].hasSlash ? 0 : rooted ? wordsOn : wordsOnRelative
        var to = from
        while to < from + ahead, words[to].joined { to += 1 }
        let ends = words[from...to].reversed().flatMap { self.ends(of: $0, in: text) }
        for start in starts(of: word) where start >= done {
            for end in ends {
                guard budget > 0 else { return nil }
                budget -= 1
                guard end > start, end - start <= longest else { continue }
                let path = Array(text[start..<end])
                let shown = string(path)
                let bare = !path.contains("/")
                guard isPath(path), !bare || isCommon(shown),
                    !endsInStops(path, next: end < text.count ? text[end] : nil),
                    there(shown, bare)
                else { continue }
                return Found(start: start, end: lineEnd(text, from: end), path: shown)
            }
        }
        return nil
    }

    /// Whether a full stop after a folder, or an ellipsis, reads as a part of the path.
    private static func endsInStops(_ path: Text, next: Unicode.Scalar?) -> Bool {
        path.suffix(2).elementsEqual("/.".unicodeScalars)
            || (path.suffix(3).elementsEqual("/..".unicodeScalars) && next == ".")
    }

    /// A `file://` address at `start`, up to the next space.
    private static func addressAt(
        _ start: Int, in text: Text, _ budget: inout Int, there: There
    ) -> Found? {
        let shown = text[start...].prefix(4 * longest).prefix {
            !isSpace($0) && !notInAddress.contains($0)
        }
        var end = shown.endIndex
        let shortest = max(start + "file:///".count, end - mostMarks)
        while end > shortest, budget > 0 {
            budget -= 1
            if let path = inLink(string(text[start..<end])), there(path, false) {
                return Found(start: start, end: end, path: path)
            }
            guard text[end - 1] == "." || cut.contains(text[end - 1]) else { return nil }
            end -= 1
        }
        return nil
    }

    // MARK: Reading

    static func string(_ text: some Sequence<Unicode.Scalar>) -> String {
        var view = String.UnicodeScalarView()
        view.append(contentsOf: text)
        return String(view)
    }

    static func isSpace(_ scalar: Unicode.Scalar) -> Bool {
        (scalar.properties.isWhitespace && scalar != "\u{85}") || scalar == "\u{FEFF}"
    }

    /// Without the spaces around it, as the web counts them.
    static func trimmed(_ text: some StringProtocol) -> String {
        let scalars = Array(text.unicodeScalars)
        guard let first = scalars.firstIndex(where: { !isSpace($0) }),
            let last = scalars.lastIndex(where: { !isSpace($0) })
        else { return "" }
        return string(scalars[first...last])
    }

    private static func isDigit(_ scalar: Unicode.Scalar) -> Bool {
        ("0"..."9").contains(scalar)
    }

    private static func isLetter(_ scalar: Unicode.Scalar) -> Bool {
        switch scalar.properties.generalCategory {
        case .uppercaseLetter, .lowercaseLetter, .titlecaseLetter, .modifierLetter, .otherLetter:
            true
        default: false
        }
    }

    private static func isNumber(_ scalar: Unicode.Scalar) -> Bool {
        switch scalar.properties.generalCategory {
        case .decimalNumber, .letterNumber, .otherNumber: true
        default: false
        }
    }

    private static func isWordLetter(_ scalar: Unicode.Scalar) -> Bool {
        scalar.isASCII && (isLetter(scalar) || isDigit(scalar) || scalar == "_")
    }

    private static func isRooted(_ text: ArraySlice<Unicode.Scalar>) -> Bool {
        ["/", "~/", "./", "../"].contains { text.starts(with: $0.unicodeScalars) }
    }

    private static func isPath(_ path: Text) -> Bool {
        path.count <= longest && path.contains(where: isLetter)
            && !path.starts(with: "//".unicodeScalars) && !path.contains { $0.value < 32 }
    }

    /// A name with an extension people write alone, or a hidden file's.
    private static func isCommon(_ path: String) -> Bool {
        let name = path.unicodeScalars.split(separator: "/", omittingEmptySubsequences: false).last
        if let name, let dot = name.lastIndex(of: "."), dot > name.startIndex,
            common.contains(String(name[name.index(after: dot)...]).lowercased())
        {
            return true
        }
        let hidden = Array(path.unicodeScalars)
        return hidden.count > 1 && hidden[0] == "." && isLetter(hidden[1])
            && hidden.allSatisfy {
                isLetter($0) || isNumber($0) || "_.-".unicodeScalars.contains($0)
            }
    }

    /// Where the `:line`, `:line:column` or `:line-line` at `at` ends; `at` without one.
    private static func lineEnd(_ text: Text, from at: Int) -> Int {
        func digits(from start: Int) -> Int {
            text[start...].prefix(while: isDigit).endIndex
        }
        guard at < text.count, text[at] == ":" else { return at }
        let line = digits(from: at + 1)
        guard line > at + 1 else { return at }
        guard line < text.count, text[line] == ":" || text[line] == "-" else { return line }
        let second = digits(from: line + 1)
        return second == line + 1 ? line : second
    }

    /// The text without a `:line`, `:line:column` or `:line-line` at its end.
    private static func withoutLine(_ text: Text) -> Text {
        let mark = text.indices.first { text[$0] == ":" && lineEnd(text, from: $0) == text.count }
        return mark.map { Array(text[..<$0]) } ?? text
    }

    /// The path of a `file://` address on this computer, still encoded.
    private static func addressPath(_ text: String) -> String? {
        let scheme = "file://"
        guard text.lowercased().hasPrefix(scheme), !text.contains(where: \.isNewline) else {
            return nil
        }
        var path = text.dropFirst(scheme.count)
        if path.lowercased().hasPrefix("localhost/") {
            path = path.dropFirst("localhost".count)
        }
        return path.hasPrefix("/") ? String(path) : nil
    }

    private static func hasScheme(_ text: String) -> Bool {
        guard let colon = text.firstIndex(of: ":"), let first = text.first, first.isASCII,
            first.isLetter
        else {
            return false
        }
        return text[..<colon].allSatisfy {
            $0.isASCII && ($0.isLetter || $0.isNumber || "+.-".contains($0))
        }
    }

    // MARK: Opening

    /// The real path of the regular file `path` names inside the folder `root`, with `..` and
    /// links resolved so that neither can lead out of it; nil for anything else.
    public static func resolve(_ path: String, in root: String) -> String? {
        guard root.hasPrefix("/"), let folder = HomePlace.realPath(root), folder != "/" else {
            return nil
        }
        let given = path.hasPrefix("/") ? path : root + "/" + path
        guard let file = HomePlace.realPath(given), file.hasPrefix(folder + "/"),
            let attributes = try? FileManager.default.attributesOfItem(atPath: file),
            attributes[.type] as? FileAttributeType == .typeRegular
        else {
            return nil
        }
        return file
    }
}
