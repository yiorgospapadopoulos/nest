// Streaming text as Markdown blocks (B177.8.2): the ones a blank line closed, outside a
// code fence, never change again, so only the block still being written is parsed anew.

// Any indent, as in a list: taking a line for a fence only keeps more text open.
const FENCE = /^\s*(`{3,}|~{3,})/;

/** The closed blocks of `text`, and the one still open after them. */
export function splitSettled(text: string): { settled: string[]; open: string } {
  const settled: string[] = [];
  let fence: string | null = null;
  let start = 0;
  let at = 0;
  while (at < text.length) {
    const end = text.indexOf("\n", at);
    const line = text.slice(at, end === -1 ? text.length : end);
    const marker = FENCE.exec(line)?.[1];
    if (marker !== undefined) {
      if (fence === null) fence = marker;
      else if (marker.startsWith(fence[0] ?? "") && marker.length >= fence.length) fence = null;
    } else if (fence === null && line.trim() === "" && at > start && end !== -1) {
      settled.push(text.slice(start, at));
      start = end + 1;
    }
    if (end === -1) break;
    at = end + 1;
  }
  return { settled, open: text.slice(start) };
}
