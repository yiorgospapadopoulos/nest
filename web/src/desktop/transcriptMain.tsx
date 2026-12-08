// A Mac pane's page (B124): one chat's transcript, with only what it needs (B177.0.2). The
// pane shows the system font, so no web font is bundled.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../generated/tokens.css";
import "../styles/base.css";
import "../styles/chat.css";
import { platformBridge } from "./bridge.ts";
import { transcriptTarget } from "./chat/transcriptTarget.ts";
import "./desktop.css";
import { PaneRoot } from "./PaneApp.tsx";
import "./ui/ui.css";

const rootElement = document.getElementById("root");
if (rootElement === null) {
  throw new Error("Missing #root element in transcript.html");
}

const target = transcriptTarget(new URLSearchParams(window.location.search));
createRoot(rootElement).render(
  <StrictMode>
    {target === null ? null : <PaneRoot bridge={platformBridge()} target={target} />}
  </StrictMode>,
);
