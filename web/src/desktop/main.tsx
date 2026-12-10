// Bundled, as the window's CSP allows no web fonts; the phone keeps the system font.
import "@fontsource-variable/inter";
// First and in this order, whatever the components import: where two rules weigh the same,
// the later one wins.
import "../styles/options.css";
import "../generated/tokens.css";
import "../styles/base.css";
import "../styles/chat.css";
import "../styles/content.css";
import "../styles/screens.css";
import "../styles/settings.css";
import "./shell/connection.css";
import "./sheets/sheets.css";
import "./chat/chat.css";
import "./desk.css";
import "./desktop.css";
import "./ui/ui.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { platformBridge } from "./bridge.ts";
import { DesktopRoot } from "./DesktopApp.tsx";

const rootElement = document.getElementById("root");
if (rootElement === null) {
  throw new Error("Missing #root element in desktop.html");
}

const root = createRoot(rootElement);
const view = new URLSearchParams(window.location.search).get("view");

if (view === "pill") {
  // The pill's page is pill.html; an older desktop app still opens it here.
  void import("./PillApp.tsx").then(({ PillRoot }) => {
    root.render(
      <StrictMode>
        <PillRoot bridge={platformBridge()} />
      </StrictMode>,
    );
  });
} else {
  root.render(
    <StrictMode>
      <DesktopRoot bridge={platformBridge()} />
    </StrictMode>,
  );
}
