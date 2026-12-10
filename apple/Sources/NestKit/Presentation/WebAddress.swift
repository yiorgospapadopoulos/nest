import Foundation

/// Web addresses the Markdown parser leaves as text (B177.8.11): those in code, and a dev
/// server's without `http://`, which only lead somewhere on the daemon's own computer. The
/// web's twin is `web/src/ui/webAddress.ts`.
enum WebAddress {
    private static let notInAddress = Set("\"'`<>|".unicodeScalars)
    private static let after = Set(".,;:!?)]}".unicodeScalars)
    private static let before = Set("./:@-_".unicodeScalars)

    /// The address a whole code span or line is, if it is one and nothing else.
    static func whole(_ text: String, here: Bool) -> URL? {
        let address = Array(FileReference.trimmed(text).unicodeScalars)
        let shown = FileReference.string(address)
        let lowered = shown.lowercased()
        if lowered.hasPrefix("http://") || lowered.hasPrefix("https://") {
            let isWhole = !address.contains {
                FileReference.isSpace($0) || "\"`<>|".unicodeScalars.contains($0)
            }
            return isWhole ? SafeLink.url(shown).flatMap { $0.host == nil ? nil : $0 } : nil
        }
        guard here, end(of: address, from: 0) == address.count else { return nil }
        return URL(string: "http://" + shown)
    }

    /// The dev servers plain text names, in Unicode scalar offsets into it.
    static func local(in text: [Unicode.Scalar]) -> [(range: Range<Int>, url: URL)] {
        var found: [(range: Range<Int>, url: URL)] = []
        var at = 0
        while at < text.count {
            guard var stop = end(of: text, from: at) else {
                at += 1
                continue
            }
            let next = stop
            while stop > at, after.contains(text[stop - 1]) { stop -= 1 }
            let isInWord = at > 0 && (before.contains(text[at - 1]) || isLetter(text[at - 1]))
            let shown = FileReference.string(text[at..<stop])
            if !isInWord, let url = URL(string: "http://" + shown) {
                found.append((at..<stop, url))
            }
            at = next
        }
        return found
    }

    /// Where `localhost:5173/path` at `start` ends.
    private static func end(of text: [Unicode.Scalar], from start: Int) -> Int? {
        let rest = text[start...]
        guard
            let host = ["localhost:", "127.0.0.1:"].first(where: {
                rest.starts(with: $0.unicodeScalars)
            })
        else { return nil }
        let port = rest.dropFirst(host.count).prefix { ("0"..."9").contains($0) }
        let end = port.endIndex
        guard (2...5).contains(port.count) else { return nil }
        guard end < text.count else { return end }
        guard text[end] != ":", text[end] != "_", !isLetter(text[end]) else { return nil }
        guard text[end] == "/" else { return end }
        return text[end...].prefix {
            !FileReference.isSpace($0) && !notInAddress.contains($0)
        }.endIndex
    }

    private static func isLetter(_ scalar: Unicode.Scalar) -> Bool {
        scalar.isASCII && scalar.properties.isAlphabetic || ("0"..."9").contains(scalar)
    }
}
