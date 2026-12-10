import Testing

@testable import NestKit

@Suite struct RowBatchTests {
    private let rows = Array(0..<95)

    @Test func showsAFirstBatchThenOneMoreEachTimeUntilAllShow() {
        var batch = RowBatch()
        #expect(batch.shown(of: rows, in: "a").count == 40)
        batch.grow(in: "a")
        #expect(Array(batch.shown(of: rows, in: "a")) == Array(0..<80))
        batch.grow(in: "a")
        #expect(batch.shown(of: rows, in: "a").count == 95)
    }

    @Test func startsOverWhenResetOrForAnotherList() {
        var batch = RowBatch()
        batch.grow(in: "a")
        #expect(batch.shown(of: rows, in: "b").count == 40)
        batch.grow(in: "b")
        #expect(batch.shown(of: rows, in: "b").count == 80)
        #expect(batch.shown(of: rows, in: "a").count == 40)
        batch.reset()
        #expect(batch.shown(of: rows, in: "b").count == 40)
    }
}
