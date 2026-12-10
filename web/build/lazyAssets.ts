import type { HtmlTagDescriptor, Plugin } from "vite";
import { chunkOf, cssOf, loadedWith, type Bundle } from "./chunks.ts";

// The phone app's screens load on demand (src/screens/lazy.tsx), but its service worker
// keeps only the assets its page names. So the page names them too, as prefetches: the app
// then opens every screen offline, and after an update its open page still finds its own.

/** The assets of the screens `entry` loads on demand, without those it loads itself. */
export function lazyAssets(
  bundle: Bundle,
  entry: string,
  isScreen: (module: string) => boolean,
): string[] {
  const own = loadedWith(bundle, entry);
  const screens = new Set<string>();
  // A screen can load another one, such as a chat a pixie's page.
  const visit = (file: string) => {
    for (const chunk of loadedWith(bundle, file)) {
      for (const next of chunk.dynamicImports) {
        const module = chunkOf(bundle, next)?.facadeModuleId ?? "";
        if (screens.has(next) || !isScreen(module)) continue;
        screens.add(next);
        visit(next);
      }
    }
  };
  visit(entry);
  const chunks = [...screens].flatMap((file) => loadedWith(bundle, file));
  const loaded = new Set([...own.map((c) => c.fileName), ...cssOf(own)]);
  const files = new Set([...chunks.map((c) => c.fileName), ...cssOf(chunks)]);
  return [...files].filter((file) => !loaded.has(file)).sort();
}

export function prefetchScreens(): Plugin {
  return {
    name: "nest-prefetch-screens",
    apply: "build",
    transformIndexHtml: {
      order: "post",
      handler(_html, { bundle, chunk, path }) {
        if (path !== "/index.html" || bundle === undefined || chunk === undefined) return;
        const files = lazyAssets(bundle, chunk.fileName, (module) =>
          module.includes("/src/screens/"),
        );
        return files.map((file): HtmlTagDescriptor => ({
          tag: "link",
          attrs: { rel: "prefetch", href: `/${file}` },
          injectTo: "head",
        }));
      },
    },
  };
}
