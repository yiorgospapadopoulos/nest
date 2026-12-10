// The pixie pill's page (B177.8.17): its window opens this rather than the main window's
// page, so it loads no screens, settings or terminal.
import "@fontsource-variable/inter";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../generated/tokens.css";
import "../styles/base.css";
import { platformBridge } from "./bridge.ts";
import "./desk.css";
import { PillRoot } from "./PillApp.tsx";

const rootElement = document.getElementById("root");
if (rootElement === null) {
  throw new Error("Missing #root element in pill.html");
}

createRoot(rootElement).render(
  <StrictMode>
    <PillRoot bridge={platformBridge()} />
  </StrictMode>,
);
