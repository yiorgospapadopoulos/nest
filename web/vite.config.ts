import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import { bundleBudget } from "./build/budget.ts";
import { prefetchScreens } from "./build/lazyAssets.ts";
import { pwa } from "./build/pwa.ts";

const tokens = fileURLToPath(new URL("./src/generated/tokens.css", import.meta.url));
const icons = fileURLToPath(new URL("./build/icons", import.meta.url));

export default defineConfig({
  plugins: [react(), pwa(tokens, icons), prefetchScreens(), bundleBudget()],
  build: {
    rolldownOptions: {
      input: {
        index: fileURLToPath(new URL("./index.html", import.meta.url)),
        // The desktop app's window (B117), bundled into the Tauri app.
        desktop: fileURLToPath(new URL("./desktop.html", import.meta.url)),
        // A Mac pane's one transcript (B124), apart so it loads none of the window (B177.0.2).
        transcript: fileURLToPath(new URL("./transcript.html", import.meta.url)),
        // The pixie pill's window in the Linux app, apart as well (B177.8.17).
        pill: fileURLToPath(new URL("./pill.html", import.meta.url)),
        sw: fileURLToPath(new URL("./src/pwa/sw.ts", import.meta.url)),
      },
      output: {
        // The service worker keeps a fixed name at the root, so its scope is the whole app.
        entryFileNames: (chunk) => (chunk.name === "sw" ? "sw.js" : "assets/[name]-[hash].js"),
      },
    },
  },
  test: {
    environment: "jsdom",
    // Each file in its own VM context on a worker's one jsdom set-up: building jsdom per
    // file was a third of the run (B177.0.1). Storage, the document and globals start clean
    // in every file, as before.
    pool: "vmThreads",
    setupFiles: ["./src/test/setup.ts"],
    coverage: {
      provider: "v8",
      reporter: ["text"],
      include: ["src/**/*.{ts,tsx}", "build/**/*.ts"],
      exclude: ["src/main.tsx", "**/*.test.{ts,tsx}", "src/**/*.d.ts", "src/generated/**"],
    },
  },
});
