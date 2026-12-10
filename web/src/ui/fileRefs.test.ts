// @vitest-environment node
import { describe, expect, it } from "vitest";
import cases from "./fileRefs.cases.json";
import { codeRef, fileRefsIn, lineRef, linkRef, type NamedPath } from "./fileRefs.ts";

// The list is the Mac twin's too (FileReferenceTests.swift).
type Named = [string, string | null, number | null];
const there = new Set(cases.there);
const named = (ref: NamedPath | null) => [ref?.path ?? null, ref?.line ?? null];

describe("file references", () => {
  it.each(cases.text as [string, string[]][])("in text: %s", (text, shown) => {
    const refs = fileRefsIn(text, (path) => there.has(path));
    expect(refs.map((ref) => text.slice(ref.start, ref.end))).toEqual(shown);
  });

  it("offers a folder's name alone only where a slash makes it one", () => {
    const asked: [string, boolean][] = [];
    fileRefsIn("the docs folder, README.md and docs/a", (path, bare) => {
      asked.push([path, bare]);
      return false;
    });
    expect(asked).not.toContainEqual(["docs", true]);
    expect(asked).toContainEqual(["README.md", true]);
    expect(asked).toContainEqual(["docs/a", false]);
  });

  it("tries only so many readings of a word made to have millions", () => {
    let asked = 0;
    const count = () => {
      asked += 1;
      return false;
    };
    fileRefsIn(`a/${",a".repeat(10_000)} and file:///a${",".repeat(60_000)}`, count);
    expect(asked).toBeLessThanOrEqual(5000);
    // Long runs of marks that once made a pattern walk them again from every one.
    fileRefsIn(`${"-".repeat(60_000)}a ${"-".repeat(60_000)}`, count);
  }, 2000);

  it("reads the line a path ends with", () => {
    const [ref] = fileRefsIn("see src/app.ts:42:7.", (path) => there.has(path));
    expect(ref).toMatchObject({ path: "src/app.ts", line: 42 });
  });

  it.each(cases.code as Named[])("in code: %s", (text, ...path) => {
    expect(named(codeRef(text))).toEqual(path);
  });

  it.each(cases.line as Named[])("a line of output: %s", (text, ...path) => {
    expect(named(lineRef(text))).toEqual(path);
  });

  it.each(cases.link as Named[])("a link: %s", (text, ...path) => {
    expect(named(linkRef(text))).toEqual(path);
  });

  it("asks little for a long sentence", () => {
    let asked = 0;
    fileRefsIn("word and/or word ".repeat(50), () => {
      asked += 1;
      return false;
    });
    expect(asked).toBeLessThan(50 * 25);
  });
});
