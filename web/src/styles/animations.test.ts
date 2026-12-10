// @vitest-environment node
/// <reference types="node" />
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// An animation that never ends and changes anything but transform or opacity makes the
// browser paint on every frame for as long as a chat runs (B177.8.15).
const css = readdirSync("src", { recursive: true, encoding: "utf8" })
  .filter((name) => name.endsWith(".css"))
  .map((name) => readFileSync(`src/${name}`, "utf8").replace(/\/\*[\s\S]*?\*\//g, ""))
  .join("\n");

const keyframes = new Map(
  [...css.matchAll(/@keyframes ([\w-]+) \{\n([\s\S]*?)\n\}/g)].map((m) => [m[1] ?? "", m[2] ?? ""]),
);

const endless = [...css.matchAll(/[;{]\s*animation:([^;]+);/g)]
  .flatMap((m) => (m[1] ?? "").split(","))
  .filter((part) => /\binfinite\b/.test(part))
  .flatMap((part) => part.split(/\s+/).filter((word) => keyframes.has(word)));

describe("animations that never end", () => {
  it("are found", () => {
    expect(new Set(endless).size).toBeGreaterThan(10);
  });

  it.each([...new Set(endless)])("%s changes only transform and opacity", (name) => {
    const changed = [...(keyframes.get(name) ?? "").matchAll(/^\s+([\w-]+):/gm)].map((m) => m[1]);
    expect(
      changed.filter(
        (property) =>
          !["transform", "opacity", "animation-timing-function"].includes(property ?? ""),
      ),
    ).toEqual([]);
  });
});
