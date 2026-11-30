import { useShell } from "../../shell/context.ts";
import { AddProjectForm } from "../../shell/frame/AddProjectForm.tsx";
import { SettingsRow, SettingsSection } from "../rows.tsx";
import "../parts3/parts3.css";

/**
 * A folder typed or chosen in the system's folder dialog, then Add, as the Mac's
 * AddProjectPage: a folder already added opens its project; a new one is added and its
 * Settings page opens.
 */
export function AddProjectPage() {
  const shell = useShell();
  return (
    <SettingsSection>
      <SettingsRow label="Folder">
        <AddProjectForm
          fieldClass="dks3-folder"
          onAdded={(name, existing) => {
            if (existing) shell.openProject(name);
            shell.openSettings({ project: name });
          }}
        />
      </SettingsRow>
    </SettingsSection>
  );
}
