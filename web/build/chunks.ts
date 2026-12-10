// What a page loads, read from the build's chunks.

/** The parts of a built chunk these need (rolldown's OutputChunk). */
export interface Chunk {
  type: "chunk";
  fileName: string;
  code: string;
  name: string;
  isEntry: boolean;
  facadeModuleId: string | null;
  moduleIds: string[];
  imports: string[];
  dynamicImports: string[];
  viteMetadata?: { importedCss: Set<string> };
}

export type Bundle = Record<string, Chunk | { type: "asset"; source: string | Uint8Array }>;

export function chunkOf(bundle: Bundle, file: string): Chunk | null {
  const found = bundle[file];
  return found?.type === "chunk" ? found : null;
}

/** `file` and every chunk it imports statically, so loads with it. */
export function loadedWith(bundle: Bundle, file: string): Chunk[] {
  const seen = new Set<string>();
  const chunks: Chunk[] = [];
  const visit = (name: string) => {
    if (seen.has(name)) return;
    seen.add(name);
    const chunk = chunkOf(bundle, name);
    if (chunk === null) return;
    chunks.push(chunk);
    chunk.imports.forEach(visit);
  };
  visit(file);
  return chunks;
}

export function cssOf(chunks: Chunk[]): string[] {
  return [...new Set(chunks.flatMap((chunk) => [...(chunk.viteMetadata?.importedCss ?? [])]))];
}
