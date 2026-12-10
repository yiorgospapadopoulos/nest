import type { Plugin } from "vite";
import { cssOf, loadedWith, type Bundle, type Chunk } from "./chunks.ts";

// A Mac chat pane (transcript.html) and the pixie pill (pill.html) stay small (B177.8.17):
// the build fails when one grows past its budget or loads a part of the window again.

export interface Budget {
  // Minified bytes the page loads to start, before compression.
  js: number;
  css: number;
}

// About a quarter over the sizes of 2026-12-10. Raise one only for something the page needs.
export const BUDGETS: Record<string, Budget> = {
  transcript: { js: 990_000, css: 128_000 },
  pill: { js: 478_000, css: 54_000 },
};

// The window's own parts, by module path: neither page ever shows them.
const WINDOW_ONLY = [
  /\/node_modules\/@xterm\//,
  /\/(?:desktop|screens)\/chat\/Composer\.tsx$/,
  /\/desktop\/shell\/(?:DesktopShell|Workspace|Sidebar|TerminalPane)\.tsx$/,
  /\/(?:desktop|screens)\/settings\/Settings(?:View)?\.tsx$/,
];

/** What is wrong with the page `entry`, a line each; empty when it is within `budget`. */
export function overBudget(bundle: Bundle, entry: Chunk, budget: Budget): string[] {
  const chunks = loadedWith(bundle, entry.fileName);
  const problems: string[] = [];
  for (const module of chunks.flatMap((chunk) => chunk.moduleIds)) {
    if (WINDOW_ONLY.some((part) => part.test(module))) {
      problems.push(
        `${entry.name}.html loads ${module.replace(/^.*\/(?=src\/|node_modules\/)/, "")}`,
      );
    }
  }
  const bytes = (files: string[]) =>
    files.reduce((sum, file) => {
      const found = bundle[file];
      if (found === undefined) return sum;
      return sum + Buffer.byteLength(found.type === "chunk" ? found.code : found.source);
    }, 0);
  const sizes: Budget = {
    js: bytes(chunks.map((chunk) => chunk.fileName)),
    css: bytes(cssOf(chunks)),
  };
  for (const kind of ["js", "css"] as const) {
    if (sizes[kind] > budget[kind]) {
      problems.push(
        `${entry.name}.html loads ${kb(sizes[kind])} of ${kind.toUpperCase()}, over its ${kb(budget[kind])}`,
      );
    }
  }
  return problems;
}

function kb(bytes: number): string {
  return `${(bytes / 1000).toFixed(1)} kB`;
}

export function bundleBudget(): Plugin {
  return {
    name: "nest-bundle-budget",
    apply: "build",
    generateBundle: {
      order: "post",
      handler(_options, output) {
        const bundle = output as unknown as Bundle;
        const problems = Object.entries(BUDGETS).flatMap(([name, budget]) => {
          const entry = Object.values(bundle).find(
            (file): file is Chunk => file.type === "chunk" && file.isEntry && file.name === name,
          );
          return entry === undefined
            ? [`${name}.html is not in the build`]
            : overBudget(bundle, entry, budget);
        });
        if (problems.length > 0)
          this.error(`Bundle budget (build/budget.ts):\n${problems.join("\n")}`);
      },
    },
  };
}
