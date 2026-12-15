import { ConfigModalsProvider } from "../config/ConfigModals.tsx";
import { ConfigurationView } from "../config/ConfigurationView.tsx";

/** Settings > Instructions and tools (B97), with its editor and forms over it. */
export function ToolsPage() {
  return (
    <ConfigModalsProvider>
      <ConfigurationView />
    </ConfigModalsProvider>
  );
}
