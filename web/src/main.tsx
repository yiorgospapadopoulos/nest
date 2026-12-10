// In this order: where two rules weigh the same, the later one wins.
import "./styles/options.css";
import "./generated/tokens.css";
import "./styles/base.css";
import "./styles/chat.css";
import "./styles/content.css";
import "./styles/screens.css";
import "./styles/settings.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { HttpApi } from "./api/client.ts";
import type { SocketLike } from "./api/events.ts";
import { App } from "./App.tsx";
import { preventZoom } from "./pwa/noZoom.ts";
import { registerServiceWorker } from "./pwa/register.ts";

const rootElement = document.getElementById("root");
if (rootElement === null) {
  throw new Error("Missing #root element in index.html");
}

createRoot(rootElement).render(
  <StrictMode>
    <App api={new HttpApi()} connect={(url) => new WebSocket(url) as unknown as SocketLike} />
  </StrictMode>,
);

preventZoom(document);
void registerServiceWorker(navigator, import.meta.env.PROD);
