// Web addresses the Markdown parser leaves as text (B177.8.11): those in code, and a dev
// server's without `http://`, which only lead somewhere on the daemon's own computer.

export interface WebRef {
  start: number;
  end: number;
  url: string;
}

const LOCAL = /(?:localhost|127\.0\.0\.1):\d{2,5}(?![\w:])(?:\/[^\s"'`<>|]*)?/g;
const WHOLE_LOCAL = new RegExp(`^${LOCAL.source}$`);
// Punctuation after an address, not a part of it.
const AFTER = new Set(".,;:!?)]}");
const WEB = /^https?:\/\/[^\s"`<>|]+$/i;

/** The address a whole code span or line is, if it is one and nothing else. */
export function webAddress(text: string, here: boolean): string | null {
  const address = text.trim();
  if (WEB.test(address)) return URL.canParse(address) ? address : null;
  return here && WHOLE_LOCAL.test(address) ? `http://${address}` : null;
}

/** The dev servers plain text names. */
export function localAddressesIn(text: string): WebRef[] {
  return [...text.matchAll(LOCAL)].flatMap((found) => {
    const before = text.charAt(found.index - 1);
    if (/[\w./:@-]/.test(before)) return [];
    let end = found[0].length;
    while (AFTER.has(found[0].charAt(end - 1))) end -= 1;
    const shown = found[0].slice(0, end);
    return [{ start: found.index, end: found.index + shown.length, url: `http://${shown}` }];
  });
}
