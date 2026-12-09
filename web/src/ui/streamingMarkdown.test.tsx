import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const parsed = vi.hoisted(() => [] as string[]);
vi.mock("react-markdown", async (original) => {
  const actual = await original<typeof import("react-markdown")>();
  const Counting = (props: Parameters<typeof actual.default>[0]) => {
    parsed.push(String(props.children));
    return actual.default(props);
  };
  return { ...actual, default: Counting };
});

const { StreamingMarkdown } = await import("./Markdown.tsx");

describe("a reply as it streams (B177.8.2)", () => {
  it("parses only the block still being written as tokens come", () => {
    const { rerender } = render(<StreamingMarkdown text={"First **para**.\n\nSecond"} />);
    expect(screen.getByText("para").tagName).toBe("STRONG");
    parsed.length = 0;

    rerender(<StreamingMarkdown text={"First **para**.\n\nSecond one"} />);
    rerender(<StreamingMarkdown text={"First **para**.\n\nSecond one *more*"} />);

    expect(parsed).toEqual(["Second one", "Second one *more*"]);
    expect(screen.getByText("more").tagName).toBe("EM");
    expect(document.querySelectorAll(".md")).toHaveLength(1);
  });
});
