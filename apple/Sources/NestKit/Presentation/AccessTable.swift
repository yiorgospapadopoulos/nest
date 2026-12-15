/// What an outside client may do at each level of access, in the order of its menu.
public enum AccessTable {
    public static let rows: [(name: String, values: [String])] = [
        ("Chats", OutsideAccess.choices.map { _ in "reads" }),
        ("Messages", OutsideAccess.choices.map { $0 == .read ? "no" : "sends" }),
        ("New chats", OutsideAccess.choices.map { $0 == .full ? "starts" : "no" }),
        ("Pixies", OutsideAccess.choices.map { $0 == .full ? "calls" : "no" }),
    ]
}
