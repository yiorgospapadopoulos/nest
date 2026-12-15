#if DEBUG
    import Foundation
    import NestKit

    extension Snapshots {
        /// Settings a page at a time, in each state it has, by the section's name after
        /// "settings-": the page's name ("appearance", "instructions-and-tools"), or "project"
        /// for a project's tabs.
        static func renderSettingsPage(
            _ section: String, _ model: AppModel, _ shell: Shell, _ controller: AppController,
            _ folder: URL
        ) async throws {
            shell.close()
            func slug(_ title: String) -> String {
                title.lowercased().replacingOccurrences(of: " ", with: "-")
            }
            if section == "settings-project" {
                let sample = model.api as? SampleAPI
                sample?.setConfigured(true)
                try await model.app.loadRepos()
                for tab in ProjectSettingsTab.allCases {
                    try await pairSettings(
                        controller, .project("todo-ui"), "\(section)-\(slug(tab.rawValue))",
                        folder, height: 1_000
                    ) { shell.projectTab = tab }
                }
                shell.projectTab = .general
                if let repo = model.app.repo("todo-ui"), let trigger = repo.triggers.last {
                    try await pairView(
                        ProjectTriggersTab(repo: repo, editing: .init(trigger: trigger))
                            .environment(shell)
                            .frame(width: 800)
                            .padding(24),
                        "\(section)-trigger-form", folder)
                }
                sample?.setConfigured(false)
                try await model.app.loadRepos()
                return
            }
            let pages = SettingsPage.groups.flatMap(\.pages) + [.performance]
            guard let page = pages.first(where: { section == "settings-\(slug($0.title))" })
            else { return print("no section \(section)") }
            let sample = model.api as? SampleAPI
            if page == .accounts {
                sample?.setEveryEngine(true)
                await model.providers.load()
                await model.local.load()
            }
            if page == .about { await model.releaseNotes.load() }
            try await pairSettings(controller, page, section, folder, height: 1_200)
            switch page {
            case .accounts:
                sample?.setEveryEngine(false)
                await model.providers.load()
                await model.local.load()
            case .devices:
                try await model.devices.createPairingCode()
                try await pairSettings(controller, page, "\(section)-code", folder)
            case .about:
                shell.setupSheet = .releases
                try await pairSettings(controller, page, "\(section)-releases", folder)
                shell.setupSheet = nil
            case .tools:
                try await model.extensions.loadAvailable()
                for (sheet, name) in [
                    (ToolsSheet.connectors, "connectors"), (.plugins("claude"), "plugins"),
                    (.browse("claude"), "browse"), (.marketplaces("claude"), "marketplaces"),
                ] {
                    shell.toolsSheet = sheet
                    try await pairSettings(
                        controller, page, "\(section)-\(name)", folder, height: 1_000)
                }
                shell.toolsSheet = nil
            default: break
            }
        }
    }
#endif
