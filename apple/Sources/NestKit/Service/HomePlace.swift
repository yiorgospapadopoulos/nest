import Foundation

/// What Finder may show of a path a chat's text names (B177.8.11). The path is the agent's:
/// it counts only in the home folder, links resolved, and nothing is ever run, so an app,
/// which is a folder too, is shown in its folder instead of opened.
public enum HomePlace {
    public enum Showing: Equatable, Sendable {
        case folder(String)
        case inItsFolder(String)
    }

    /// Nil for what is not there or not in the home folder.
    public static func showing(_ path: String, reveal: Bool, home: URL) -> Showing? {
        guard path.hasPrefix("/"), !leadsToNetwork(path), let real = realPath(path),
            let inside = realPath(home.path), inside != "/",
            real == inside || real.hasPrefix(inside + "/")
        else {
            return nil
        }
        var isFolder: ObjCBool = false
        guard FileManager.default.fileExists(atPath: real, isDirectory: &isFolder) else {
            return nil
        }
        return reveal || !isFolder.boolValue || isBundle(real)
            ? .inItsFolder(real) : .folder(real)
    }

    /// Looking alone can mount another computer's disk under `/net`, by a name the text
    /// chose. So the path is walked one name at a time, following its links by hand, and none
    /// is looked at before it is known to be elsewhere.
    static func leadsToNetwork(_ path: String) -> Bool {
        func names(_ path: String) -> [String] {
            path.split(separator: "/").map(String.init).filter { $0 != "." }
        }
        var left = Array(names(path).reversed())
        var at: [String] = []
        var links = 0
        while let name = left.popLast() {
            if name == ".." {
                _ = at.popLast()
                continue
            }
            at.append(name)
            if isNetwork(at) { return true }
            let here = "/" + at.joined(separator: "/")
            guard let target = try? FileManager.default.destinationOfSymbolicLink(atPath: here)
            else { continue }
            links += 1
            // More than the system itself follows.
            guard links <= 40 else { return true }
            if target.hasPrefix("/") { at = [] } else { at.removeLast() }
            left += names(target).reversed()
        }
        return false
    }

    private static func isNetwork(_ names: [String]) -> Bool {
        var names = names.prefix(4).map { $0.lowercased() }
        if names.starts(with: ["system", "volumes", "data"]) {
            names.removeFirst(3)
        }
        // The dotted ones are other ways to write `/` itself.
        return ["net", "network", ".nofollow", ".resolve", ".vol"].contains(names.first)
    }

    private static func isBundle(_ folder: String) -> Bool {
        let url = URL(filePath: folder, directoryHint: .isDirectory)
        let values = try? url.resourceValues(forKeys: [.isPackageKey, .isApplicationKey])
        return values?.isPackage == true || values?.isApplication == true
            || url.pathExtension.lowercased() == "app"
            || FileManager.default.fileExists(atPath: folder + "/Contents")
    }

    static func realPath(_ path: String) -> String? {
        guard let resolved = realpath(path, nil) else { return nil }
        defer { free(resolved) }
        return String(cString: resolved)
    }
}
