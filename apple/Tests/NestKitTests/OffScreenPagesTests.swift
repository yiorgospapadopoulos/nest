import Testing

@testable import NestKit

@Suite struct OffScreenPagesTests {
    @Test func aMacWithLessMemoryKeepsFewerHiddenPages() {
        let gigabyte: UInt64 = 1 << 30
        #expect(
            [8, 24, 32, 36, 48, 128].map { OffScreenPages.kept(physicalMemory: $0 * gigabyte) }
                == [2, 2, 4, 4, 6, 6])
    }
}
