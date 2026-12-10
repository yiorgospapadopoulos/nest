import Testing

@testable import NestKit

/// The glow is on the screen of the window a chat uses, also after it moves (B150).
@Suite struct GlowWindowsTests {
    typealias Frame = ComputerTarget.WindowFrame

    static let built = Frame(x: 100, y: 80, width: 600, height: 400)
    static let external = Frame(x: 100, y: -900, width: 600, height: 400)

    private func find(
        _ target: ComputerTarget, in windows: [ListedWindow], with glow: inout GlowWindows
    ) -> Frame? {
        glow.frame(
            of: target, all: { windows },
            current: { number in windows.first { $0.number == number }?.frame })
    }

    @Test func aWindowIsFollowedWhenItMovesWithoutANewLook() {
        var glow = GlowWindows()
        let notes = ComputerTarget(key: "mac:com.apple.Notes", name: "Notes", frame: Self.built)
        let other = ListedWindow(number: 1, bundle: "com.apple.Notes", frame: Self.external)
        var looked = ListedWindow(number: 2, bundle: "com.apple.Notes", frame: Self.built)
        #expect(find(notes, in: [other, looked], with: &glow) == Self.built)

        looked.frame = Frame(x: 0, y: -1080, width: 1920, height: 1080)
        #expect(find(notes, in: [other, looked], with: &glow) == looked.frame)
    }

    @Test func aLookAtAnotherWindowMovesTheGlowThere() {
        var glow = GlowWindows()
        let windows = [
            ListedWindow(number: 1, bundle: "com.apple.Notes", frame: Self.built),
            ListedWindow(number: 2, bundle: "com.apple.Notes", frame: Self.external),
        ]
        var notes = ComputerTarget(key: "mac:com.apple.Notes", name: "Notes", frame: Self.built)
        #expect(find(notes, in: windows, with: &glow) == Self.built)
        notes.frame = Self.external
        #expect(find(notes, in: windows, with: &glow) == Self.external)
    }

    @Test func beforeTheFirstLookItIsTheAppsFrontWindow() {
        var glow = GlowWindows()
        let windows = [
            ListedWindow(number: 1, bundle: "com.apple.Safari", frame: Self.built),
            ListedWindow(
                number: 2, bundle: "com.apple.Notes", frame: Self.built, visible: false),
            ListedWindow(number: 3, bundle: "com.apple.Notes", frame: Self.external),
        ]
        let notes = ComputerTarget(key: "mac:com.apple.Notes", name: "Notes")
        #expect(find(notes, in: windows, with: &glow) == Self.external)
    }

    /// A full screen app also has bars of its own above its window, off every screen.
    @Test func aFullScreenAppsBarsAreNotItsWindow() {
        var glow = GlowWindows()
        let full = Frame(x: -85, y: -1080, width: 1920, height: 1080)
        let windows = [
            ListedWindow(
                number: 1, bundle: "com.apple.Notes",
                frame: Frame(x: -85, y: -1124, width: 1920, height: 44)),
            ListedWindow(number: 2, bundle: "com.apple.Notes", frame: full),
        ]
        let notes = ComputerTarget(key: "mac:com.apple.Notes", name: "Notes")
        #expect(find(notes, in: windows, with: &glow) == full)
    }

    /// The user's own Chrome is never taken for the shared one.
    @Test func theSharedBrowserIsFoundOnlyByItsFrame() {
        var glow = GlowWindows()
        let mine = ListedWindow(number: 1, bundle: "com.google.Chrome", frame: Self.built)
        let shared = ListedWindow(number: 2, bundle: "com.google.Chrome", frame: Self.external)
        var browser = ComputerTarget(key: "browser", name: "Nest browser")
        #expect(find(browser, in: [mine, shared], with: &glow) == nil)
        browser.frame = Self.external
        #expect(find(browser, in: [mine, shared], with: &glow) == Self.external)
    }

    @Test func anEmulatorIsFoundByItsTitleAndAPhoneHasNoWindow() {
        var glow = GlowWindows()
        let windows = [
            ListedWindow(
                number: 1, owner: "qemu-system-aarch64",
                title: "Android Emulator - Pixel_8:5554", frame: Self.built),
            ListedWindow(
                number: 2, owner: "qemu-system-aarch64",
                title: "Android Emulator - Tablet:5556", frame: Self.external),
        ]
        let running = ComputerTarget(key: "android:emulator-5556", name: "Tablet")
        let named = ComputerTarget(key: "android:avd:Pixel_8", name: "Pixel_8")
        let phone = ComputerTarget(key: "android:R5CT1234", name: "Phone")
        #expect(find(running, in: windows, with: &glow) == Self.external)
        #expect(find(named, in: windows, with: &glow) == Self.built)
        #expect(find(phone, in: windows, with: &glow) == nil)
    }
}
