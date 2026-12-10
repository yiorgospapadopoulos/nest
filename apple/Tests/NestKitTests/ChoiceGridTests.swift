import Testing

@testable import NestKit

/// The arrow keys in the composer's options panel (B177.8.12).
@Suite struct ChoiceGridTests {
    private let grid = ChoiceGrid(
        rows: [["model"], [], ["low", "medium", "high"], ["ask"]], picked: ["medium"])

    @Test func upAndDownGoByRowOntoThePickedChoice() {
        #expect(grid.moving(.down, from: nil) == "model")
        #expect(grid.moving(.down, from: "model") == "medium")
        #expect(grid.moving(.down, from: "low") == "ask")
        #expect(grid.moving(.up, from: "ask") == "medium")
    }

    @Test func theEndsHold() {
        #expect(grid.moving(.up, from: "model") == "model")
        #expect(grid.moving(.down, from: "ask") == "ask")
        #expect(grid.moving(.right, from: "high") == "high")
        #expect(grid.moving(.left, from: "low") == "low")
        #expect(grid.moving(.right, from: "low") == "medium")
    }
}
