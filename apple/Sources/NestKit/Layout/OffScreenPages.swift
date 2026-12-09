/// How many chat pages stay loaded while no view shows them. Each is a process of about
/// 100 MB, so a Mac with less memory keeps fewer.
public enum OffScreenPages {
    private static let gigabyte: UInt64 = 1 << 30

    public static func kept(physicalMemory: UInt64) -> Int {
        switch physicalMemory {
        case ...(24 * gigabyte): 2
        case ..<(48 * gigabyte): 4
        default: 6
        }
    }
}
