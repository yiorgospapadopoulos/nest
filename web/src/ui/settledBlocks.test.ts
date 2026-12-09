// @vitest-environment node
import { describe, expect, it } from "vitest";
import { splitSettled } from "./settledBlocks.ts";

describe("streaming Markdown blocks (B177.8.2)", () => {
  it("closes a block at a blank line and keeps the last one open", () => {
    expect(splitSettled("One\nline\n\nTwo\n\nThr")).toEqual({
      settled: ["One\nline\n", "Two\n"],
      open: "Thr",
    });
    expect(splitSettled("Only")).toEqual({ settled: [], open: "Only" });
  });

  it("never closes a block inside a code fence, even one not closed yet", () => {
    const code = "```py\nx = 1\n\ny = 2\n```\n";
    expect(splitSettled(`${code}\nAfter`)).toEqual({ settled: [code], open: "After" });
    expect(splitSettled("Text\n\n~~~\na\n\nb")).toEqual({
      settled: ["Text\n"],
      open: "~~~\na\n\nb",
    });
    // A list's fence, indented, counts too.
    expect(splitSettled("- item\n    ```\n    a\n\n    b").settled).toEqual([]);
  });

  it("puts every character back in order", () => {
    const text = "# Title\n\n\nPara one.\n\n```\ncode\n\nmore\n```\n\n| a |\n|---|\n| 1 |\n\nend";
    const { settled, open } = splitSettled(text);
    expect([...settled, open].join("\n").replace(/\n+/g, "\n")).toBe(text.replace(/\n+/g, "\n"));
    expect(open).toBe("end");
  });
});
