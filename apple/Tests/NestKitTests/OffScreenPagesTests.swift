import Testing

@testable import NestKit

@Suite struct OffScreenPagesTests {
    private static let gigabyte: UInt64 = 1 << 30

    /// B177.8.16: going back and forth between two projects of four panes, one with its side
    /// chat open, loads no page again, on the smallest Mac too.
    @Test func aWholeHiddenProjectStays() {
        let hidden = ["side", "1", "2", "3", "4"]
        for memory: UInt64 in [8, 16, 24, 36, 48, 128] {
            let pages = OffScreenPages(physicalMemory: memory * Self.gigabyte)
            #expect(pages.evicted(hidden).isEmpty)
        }
    }

    @Test func thePagesHiddenLongestGoFirst() {
        let pages = OffScreenPages(physicalMemory: 8 * Self.gigabyte)
        #expect(pages.evicted(["newest", "b", "c", "d", "e", "f", "oldest"]) == ["f", "oldest"])
    }

    /// Short of memory, the hidden pages go and none piles up until macOS has room again.
    @Test func memoryPressureFreesThem() {
        var pages = OffScreenPages(physicalMemory: 128 * Self.gigabyte)
        let hidden = ["newest", "b", "c", "oldest"]
        pages.pressure = .warning
        #expect(pages.evicted(hidden) == ["c", "oldest"])
        pages.pressure = .critical
        #expect(pages.evicted(hidden) == hidden)
        pages.pressure = .normal
        #expect(pages.evicted(hidden).isEmpty)
    }
}
