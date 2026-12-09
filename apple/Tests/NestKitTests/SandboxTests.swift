import Foundation
import Testing

@testable import NestKit

/// The sandbox switch (B177.2): what a pixie's switch sends and what older daemons leave out.
@Suite struct SandboxTests {
    @Test func aPixiesSwitchSendsDefaultAsAWordAndOnOrOffAsABool() {
        #expect(Fixture.json(UpdatePixieRequest(sandbox: .standard)) == #"{"sandbox":"default"}"#)
        #expect(Fixture.json(UpdatePixieRequest(sandbox: .on)) == #"{"sandbox":true}"#)
        #expect(Fixture.json(UpdatePixieRequest(sandbox: .off)) == #"{"sandbox":false}"#)
        #expect(PixieSandbox.standard.label(under: .alone) == "Default (On)")
        #expect(PixieSandbox.standard.label(under: .off) == "Default (Off)")
    }

    @Test func olderDaemonsReadAsChatsWorkingAloneAndPixiesAsDefault() throws {
        let defaults = try NestJSON.decoder.decode(
            AgentDefaults.self,
            from: Data(#"{"provider":"claude","model":null,"effort":null,"mode":"in_place"}"#.utf8))
        #expect(defaults.sandbox == .alone)
        let pixie = Fixture.decode(Pixie.self, "pixie")
        #expect(PixieSandbox(pixie.sandbox) == .standard)
        #expect(pixie.applying(UpdatePixieRequest(sandbox: .off)).sandbox == false)
    }

    @Test func aNetworkRequestNamesTheSiteNotTheTool() throws {
        let request = try NestJSON.decoder.decode(
            PermissionRequest.self,
            from: Data(#"{"tool":"SandboxNetworkAccess","input":{"host":"example.com"}}"#.utf8))
        #expect(request.call == "network access to example.com")
    }
}
