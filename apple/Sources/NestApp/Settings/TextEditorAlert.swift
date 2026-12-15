import SwiftUI

extension View {
    /// Edits a short text in an alert, starting from its value.
    func textEditor(
        _ title: String, isPresented: Binding<Bool>, value: String?, message: String,
        placeholder: String, save: @escaping (String) -> Void
    ) -> some View {
        modifier(
            TextEditorAlert(
                title: title, isPresented: isPresented, value: value, message: message,
                placeholder: placeholder, save: save))
    }
}

private struct TextEditorAlert: ViewModifier {
    let title: String
    @Binding var isPresented: Bool
    let value: String?
    let message: String
    let placeholder: String
    let save: (String) -> Void
    @State private var text = ""

    func body(content: Content) -> some View {
        content
            .onChange(of: isPresented) { if isPresented { text = value ?? "" } }
            .alert(title, isPresented: $isPresented) {
                TextField(placeholder, text: $text)
                Button("Save") { save(text) }
                Button("Cancel", role: .cancel) {}
            } message: {
                Text(message)
            }
    }
}
