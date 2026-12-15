//! The entry that opens Nest at login. The autostart plugin writes the running program into
//! it, which for an unpacked copy (a computer without libfuse2) is the one inside `AppDir`:
//! started without `AppRun`, WebKit does not find its own parts and Nest dies at once.

use std::path::{Path, PathBuf};

use crate::app_swap;
use crate::env::{home, Env};

/// Has the entry start Nest as the app menu does. Nothing changes without an entry, or when
/// it starts the right program already.
pub fn repair(env: Env, exe: &Path, app_name: &str) -> Result<(), String> {
    let Some(install) = app_swap::locate(env, exe) else {
        return Ok(());
    };
    // Where the plugin writes it, whatever XDG_CONFIG_HOME says.
    let entry: PathBuf = home(env)?
        .join(".config/autostart")
        .join(format!("{app_name}.desktop"));
    let Ok(text) = std::fs::read_to_string(&entry) else {
        return Ok(());
    };
    let wrong = format!("Exec={} ", exe.display());
    let right = format!("Exec={} ", install.program().display());
    let repaired = text.replace(&wrong, &right);
    if repaired == text {
        return Ok(());
    }
    std::fs::write(&entry, repaired)
        .map_err(|error| format!("Could not change {}: {error}", entry.display()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::env::fake;
    use crate::testing::TempDir;

    // Regression (B177.9, Ubuntu 26.04): with "Open the Nest window when I log in" on, an
    // unpacked Nest never opened at login.
    #[test]
    fn an_unpacked_copy_opens_through_its_apprun_at_login() {
        let dir = TempDir::new("login");
        let app_dir = dir.path().join("app/Nest.AppDir");
        std::fs::create_dir_all(&app_dir).unwrap();
        let exe = app_dir.join("usr/bin/nest-desktop");
        let env = fake(&[("HOME", dir.path().to_str().unwrap())]);
        let entry = dir.path().join(".config/autostart/Nest.desktop");

        repair(&env, &exe, "Nest").unwrap();
        assert!(!entry.exists());

        std::fs::create_dir_all(entry.parent().unwrap()).unwrap();
        let written = |program: &Path| {
            format!(
                "[Desktop Entry]\nExec={} --autostart\nTerminal=false",
                program.display()
            )
        };
        std::fs::write(&entry, written(&exe)).unwrap();
        repair(&env, &exe, "Nest").unwrap();
        let right = written(&app_dir.join("AppRun"));
        assert_eq!(std::fs::read_to_string(&entry).unwrap(), right);

        repair(&env, &exe, "Nest").unwrap();
        assert_eq!(std::fs::read_to_string(&entry).unwrap(), right);
    }
}
