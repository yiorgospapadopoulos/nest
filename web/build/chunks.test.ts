// @vitest-environment node
import { describe, expect, it } from "vitest";
import { overBudget } from "./budget.ts";
import type { Bundle, Chunk } from "./chunks.ts";
import { lazyAssets } from "./lazyAssets.ts";

function chunk(name: string, parts: Partial<Chunk> & { css?: string[] } = {}): Chunk {
  const { css = [], ...rest } = parts;
  return {
    type: "chunk",
    fileName: `${name}.js`,
    name,
    code: "",
    isEntry: false,
    facadeModuleId: null,
    moduleIds: [],
    imports: [],
    dynamicImports: [],
    viteMetadata: { importedCss: new Set(css) },
    ...rest,
  };
}

function bundleOf(chunks: Chunk[], css: Record<string, string> = {}): Bundle {
  return {
    ...Object.fromEntries(chunks.map((c) => [c.fileName, c])),
    ...Object.fromEntries(
      Object.entries(css).map(([name, source]) => [name, { type: "asset" as const, source }]),
    ),
  };
}

describe("the bundle budget", () => {
  const entry = chunk("transcript", {
    isEntry: true,
    code: "12345",
    imports: ["shared.js"],
    dynamicImports: ["math.js"],
    css: ["pane.css"],
  });
  const shared = chunk("shared", { code: "12345", imports: ["transcript.js"], css: ["pane.css"] });
  // Loaded on demand, so it does not count.
  const math = chunk("math", { code: "1".repeat(500) });
  const bundle = bundleOf([entry, shared, math], { "pane.css": "123" });

  it("counts a page's own code and what it imports, once each", () => {
    expect(overBudget(bundle, entry, { js: 10, css: 3 })).toEqual([]);
    expect(overBudget(bundle, entry, { js: 9, css: 2 })).toEqual([
      "transcript.html loads 0.0 kB of JS, over its 0.0 kB",
      "transcript.html loads 0.0 kB of CSS, over its 0.0 kB",
    ]);
  });

  it("fails when the composer or the terminal comes back, through any import", () => {
    const heavy = chunk("shared", {
      moduleIds: [
        "/w/web/src/desktop/chat/Composer.tsx",
        "/w/web/node_modules/@xterm/xterm/lib/xterm.mjs",
        "/w/web/src/desktop/chat/ComposerHints.tsx",
      ],
    });
    expect(overBudget(bundleOf([entry, heavy]), entry, { js: 1000, css: 1000 })).toEqual([
      "transcript.html loads src/desktop/chat/Composer.tsx",
      "transcript.html loads node_modules/@xterm/xterm/lib/xterm.mjs",
    ]);
  });
});

describe("the screens the phone's page names for its offline cache", () => {
  it("has every screen with what it needs, but not what the page already loads", () => {
    const bundle = bundleOf([
      chunk("index", { imports: ["base.js"], dynamicImports: ["Chat.js"], css: ["base.css"] }),
      chunk("base"),
      chunk("Chat", {
        facadeModuleId: "/w/web/src/screens/chat/ChatView.tsx",
        imports: ["base.js", "rows.js"],
        dynamicImports: ["Pixie.js", "Pdf.js"],
        css: ["base.css", "chat.css"],
      }),
      chunk("rows"),
      chunk("Pixie", { facadeModuleId: "/w/web/src/screens/pixies/PixieView.tsx" }),
      chunk("Pdf", { facadeModuleId: "/w/web/src/ui/PdfPages.tsx" }),
    ]);
    expect(lazyAssets(bundle, "index.js", (module) => module.includes("/src/screens/"))).toEqual([
      "Chat.js",
      "Pixie.js",
      "chat.css",
      "rows.js",
    ]);
  });
});
