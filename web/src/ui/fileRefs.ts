// Finds what in a message could name a file or folder (B118, B177.8.11). The text is the
// agent's and untrusted, and a guess from its look alone makes dead and wrong links, so
// nothing here decides: each reading of a path, the longest first, is offered to `there`,
// which knows what the daemon found, and the first that is there is the link. The Mac's twin
// is `apple/Sources/NestKit/Presentation/FileReference.swift`; both read the cases in
// `fileRefs.cases.json`.

export interface NamedPath {
  path: string;
  // The line it ends with: 42 for `a.ts:42`, `a.ts:42:7` or `a.ts:42-50`.
  line: number | null;
}

export interface FileRef extends NamedPath {
  start: number;
  end: number;
}

/** Whether a path is there. `bare`: a name with no folder, which can only name a file. */
export type There = (path: string, bare: boolean) => boolean;

// In a sentence a name with no slash needs one of these: `a.b` is usually not a file.
const COMMON = new Set(
  (
    "bash bat c cc cfg cjs conf cpp cs css csv cts dart env ex exs fish go gradle graphql " +
    "h hpp hs htm html ini java js json jsonc jsx kt kts lock lua markdown md mdx mjs mm mts nix " +
    "pdf php plist png proto ps1 py pyi rb rs rst sass scala scss sh sql svelte swift tf toml ts " +
    "tsv tsx txt vue xml yaml yml zsh"
  ).split(" "),
);
const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const LINE_SUFFIX = /:(\d+)(?:[:-]\d+)?$/;
const LINE_HERE = /:(\d+)(?:[:-]\d+)?/y;
const LETTER = /\p{L}/u;
const ROOTED = /^(?:~?\/|\.\.?\/)/;
const HIDDEN = /^\.\p{L}[\p{L}\p{N}_.-]*$/u;
const FILE_URL = /^file:\/\/(?:localhost)?(\/.*)$/i;
// Control characters, here to be refused.
const CONTROL = new RegExp(`[${String.fromCharCode(0)}-${String.fromCharCode(31)}]`);
// Marks that end a word of text: quotes, and what stands in a pattern or a shell word.
const WORD = /[^\s"`“”<>|*?:\\]+/g;
// Punctuation that can stand around a path or be part of its name; both are tried.
const CUT = new Set(",;()[]{}='‘’«»…!–—");
// What cannot stand right before a path (the rest of a URL, a glob) or right after one.
const BEFORE = new Set(":\\*");
const AFTER = new Set("*\\<(");
// How many more words a name with spaces may have, and how many before its first slash.
const WORDS_ON = 8;
const WORDS_ON_RELATIVE = 4;
const WORDS_BACK = 2;
const LONGEST = 1024;
const LONGEST_NAME = 255;
// Readings tried in one text. A long word full of commas has millions, which would hold up
// the page; past these its paths stay text.
const MOST_READINGS = 5000;
// Marks dropped from the end of one address: the sentence's own are a few.
const MOST_MARKS = 32;

interface Word {
  start: number;
  end: number;
  text: string;
  // One space, and nothing else, stands between it and the next word.
  joined: boolean;
}

function extensionOf(path: string): string | null {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  return dot <= 0 ? null : name.slice(dot + 1).toLowerCase();
}

const isCommon = (name: string) => COMMON.has(extensionOf(name) ?? "") || HIDDEN.test(name);

function isPath(path: string): boolean {
  return (
    path.length <= LONGEST && LETTER.test(path) && !path.startsWith("//") && !CONTROL.test(path)
  );
}

function wordsIn(text: string): Word[] {
  const words = [...text.matchAll(WORD)].map((found) => ({
    start: found.index,
    end: found.index + found[0].length,
    text: found[0],
    joined: false,
  }));
  words.forEach((word, index) => {
    const next = words[index + 1];
    word.joined = next?.start === word.end + 1 && text.charAt(word.end) === " ";
  });
  return words;
}

/** Where a path can start in a word: at its first letter, or after a mark in it. */
function startsOf(word: Word): number[] {
  const starts: number[] = [];
  for (let at = 0; at < word.text.length; at += 1) {
    const opens = at === 0 || CUT.has(word.text.charAt(at - 1));
    if (opens && !CUT.has(word.text.charAt(at))) starts.push(word.start + at);
  }
  return starts;
}

/** Where a path can end in a word, the furthest first: its end, or before a mark in it. */
function endsOf(text: string, word: Word): number[] {
  const ends: number[] = [];
  let trailing = true;
  for (let at = word.end; at > word.start; at -= 1) {
    const mark = at === word.end ? "" : text.charAt(at);
    if (mark !== "" && mark !== "." && !CUT.has(mark)) trailing = false;
    const closes = at === word.end || CUT.has(mark) || (mark === "." && trailing);
    if (closes && !AFTER.has(text.charAt(at))) ends.push(at);
  }
  return ends;
}

function lineAt(text: string, at: number): { end: number; line: number | null } {
  LINE_HERE.lastIndex = at;
  const found = LINE_HERE.exec(text);
  return found === null
    ? { end: at, line: null }
    : { end: at + found[0].length, line: Number(found[1]) };
}

/** The word from `index` on that makes it a path: one with a slash, else a file's name. */
function pathWord(words: Word[], index: number): number | null {
  for (let at = index; at <= index + WORDS_BACK; at += 1) {
    const word = words[at];
    if (word === undefined) return null;
    const bare = word.text.replace(/^[^\p{L}\p{N}.~/_-]+/u, "");
    if (bare.includes("/")) return at === index || !ROOTED.test(bare) ? at : null;
    if (bare.length > LONGEST_NAME) return null;
    if (isCommon(bare.replace(/[^\p{L}\p{N}]+$/u, ""))) return at;
    if (!word.joined) return null;
  }
  return null;
}

/** How many more readings a text gets. */
interface Budget {
  left: number;
}

/** A `file://` address at `start`, up to the next space. */
function fileUrlAt(text: string, start: number, budget: Budget, there: There): FileRef | null {
  const shown = /^[^\s"`“”<>|]+/.exec(text.slice(start, start + 4 * LONGEST))?.[0] ?? "";
  const shortest = Math.max("file:///".length, shown.length - MOST_MARKS);
  for (let end = shown.length; end > shortest; end -= 1) {
    if (budget.left <= 0) return null;
    budget.left -= 1;
    const last = shown.charAt(end - 1);
    const named = linkRef(shown.slice(0, end));
    if (named !== null && there(named.path, false)) {
      return { start, end: start + end, ...named };
    }
    if (last !== "." && !CUT.has(last)) return null;
  }
  return null;
}

/** Whether a full stop after a folder, or an ellipsis, reads as a part of the path. */
function endsInStops(text: string, path: string, end: number): boolean {
  return path.endsWith("/.") || (path.endsWith("/..") && text.charAt(end) === ".");
}

/** The first path that starts in a word, at `after` or later. */
function refFrom(
  text: string,
  words: Word[],
  index: number,
  after: number,
  budget: Budget,
  there: There,
): FileRef | null {
  const word = words[index];
  const from = pathWord(words, index);
  if (word === undefined || from === null) return null;
  const slashed = words[from]?.text.includes("/") === true;
  const ahead = !slashed ? 0 : ROOTED.test(text.slice(word.start)) ? WORDS_ON : WORDS_ON_RELATIVE;
  let to = from;
  while (to < from + ahead && words[to]?.joined === true) to += 1;
  const ends = words
    .slice(from, to + 1)
    .reverse()
    .flatMap((until) => endsOf(text, until));
  for (const start of startsOf(word)) {
    if (start < after) continue;
    for (const end of ends) {
      if (budget.left <= 0) return null;
      budget.left -= 1;
      if (end <= start || end - start > LONGEST) continue;
      const path = text.slice(start, end);
      const bare = !path.includes("/");
      if (!isPath(path) || (bare && !isCommon(path)) || endsInStops(text, path, end)) continue;
      if (there(path, bare)) return { start, path, ...lineAt(text, end) };
    }
  }
  return null;
}

/** The files and folders plain text names, in order. */
export function fileRefsIn(text: string, there: There): FileRef[] {
  const refs: FileRef[] = [];
  const words = wordsIn(text);
  const budget: Budget = { left: MOST_READINGS };
  let done = 0;
  words.forEach((word, index) => {
    if (BEFORE.has(text.charAt(word.start - 1))) return;
    const url = /^\W*file$/i.test(word.text) && text.startsWith("://", word.end);
    while (done < word.end) {
      const ref = url
        ? fileUrlAt(text, word.end - "file".length, budget, there)
        : refFrom(text, words, index, done, budget, there);
      if (ref === null) return;
      refs.push(ref);
      done = ref.end;
    }
  });
  return refs;
}

/** The path a whole code span could be, with an optional line, if it reads as one. */
export function codeRef(code: string): (NamedPath & { bare: boolean }) | null {
  const text = code.trim();
  if (FILE_URL.test(text)) {
    const named = linkRef(text);
    return named === null ? null : { ...named, bare: false };
  }
  const path = text.replace(LINE_SUFFIX, "");
  const bare = !path.includes("/");
  if (!isPath(path) || /[:*?<>|"]/.test(path) || (bare && /\s/.test(path) && !isCommon(path))) {
    return null;
  }
  const line = LINE_SUFFIX.exec(text)?.[1];
  return { path, line: line === undefined ? null : Number(line), bare };
}

/**
 * The path a line of a code block or of a command's output is, when it is nothing else. It
 * needs a slash: a lone name there is usually one of another folder's.
 */
export function lineRef(line: string): NamedPath | null {
  const ref = codeRef(line);
  return ref === null || ref.bare ? null : { path: ref.path, line: ref.line };
}

/** The path a markdown link with no scheme, or a `file://` one, points at. */
export function linkRef(url: string): NamedPath | null {
  const given = url.trim();
  const target = FILE_URL.exec(given)?.[1] ?? given;
  const hash = target.indexOf("#");
  const shown = hash === -1 ? target : target.slice(0, hash);
  const bare = shown.replace(LINE_SUFFIX, "");
  if (bare === "" || SCHEME.test(bare)) return null;
  let path: string;
  try {
    path = decodeURIComponent(bare);
  } catch {
    return null;
  }
  if (!isPath(path)) return null;
  const line =
    LINE_SUFFIX.exec(shown)?.[1] ?? /^#L(\d+)/.exec(hash === -1 ? "" : target.slice(hash))?.[1];
  return { path, line: line === undefined ? null : Number(line) };
}
