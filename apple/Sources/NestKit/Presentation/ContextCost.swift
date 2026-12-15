import Foundation

/// What a part of the agents' reading takes of every new chat (B177.8.9).
public struct ContextCost: Sendable, Equatable {
    /// About how many characters of text make a token.
    private static let characters = 4

    public let tokens: Int

    /// Nil while there is nothing to read.
    public init?(characters: Int) {
        tokens = (characters + Self.characters / 2) / Self.characters
        if tokens == 0 { return nil }
    }

    /// "950 tokens", "3.6k tokens"
    public var text: String {
        guard tokens >= 1000 else { return "\(tokens) tokens" }
        let tenths = (tokens + 50) / 100
        return "\(tenths / 10).\(tenths % 10)k tokens"
    }
}
