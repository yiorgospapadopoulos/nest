import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import type { Place } from "../api/types.ts";
import { defined } from "../test/defined.ts";
import { Markdown, StreamingMarkdown } from "./Markdown.tsx";
import { CopyTextContext, ReadFileContext } from "./openFile.ts";
import { NamedLines } from "./PlaceLink.tsx";
import { ChatLinksContext, PlaceBook, type ChatLinks } from "./places.ts";

const show = (text: string) => render(<Markdown text={text} />).container.firstElementChild;

describe("Markdown", () => {
  it("renders headings at levels below the card's own", () => {
    show("# One\n## Two ##\n### Three\n#### Four\n###### Six\n#NoSpace");

    expect(screen.getByRole("heading", { name: "One", level: 3 })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Two", level: 4 })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Three", level: 5 })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Four", level: 6 })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Six", level: 6 })).toBeInTheDocument();
    expect(screen.getByText("#NoSpace").tagName).toBe("P");
  });

  it("joins wrapped lines into paragraphs and splits them at blank lines", () => {
    const box = show("First line\nsame paragraph\n\n\nSecond\r\nparagraph");

    expect([...(box?.children ?? [])].map((p) => [p.tagName, p.textContent])).toEqual([
      ["P", "First line same paragraph"],
      ["P", "Second paragraph"],
    ]);
  });

  it("lists bullets and numbers as nested lists, across blank lines", () => {
    show(
      [
        "Steps:",
        "1. Add zod",
        "   - in package.json",
        "     and the lock file",
        "",
        "2. Validate",
        "",
        "After the list",
        "",
        "- Next list",
      ].join("\n"),
    );

    const [steps, sub, next] = screen.getAllByRole("list");
    expect(steps?.tagName).toBe("OL");
    expect(within(defined(steps)).getAllByRole("listitem")[0]).toContainElement(defined(sub));
    expect(within(defined(sub)).getByRole("listitem").textContent).toBe(
      "in package.json and the lock file",
    );
    expect(screen.getByText("After the list").tagName).toBe("P");
    expect(next?.tagName).toBe("UL");
  });

  it("keeps code blocks and rules as written", () => {
    const box = show(
      ["```ts", "const a = **1**;", "", "  indented", "```", "---", "~~~", "never closed"].join(
        "\n",
      ),
    );

    const blocks = [...(box?.children ?? [])];
    expect(blocks.map((b) => b.className || b.tagName)).toEqual(["md-code", "HR", "md-code"]);
    const pres = [...(box?.querySelectorAll("pre") ?? [])];
    expect(pres[0]?.textContent).toBe("const a = **1**;\n\n  indented");
    expect(pres[1]?.textContent).toBe("never closed");
  });

  it("renders inline code, bold, italic and safe links", () => {
    show(
      "Run `npm test` with **bold _and italic_** and __strong__, *em*, snake_case_name, " +
        "2 * 3 * 4, [docs](https://example.com/a?b=1), [local](javascript:alert) " +
        "and [plain](/relative).",
    );

    expect(screen.getByText("npm test").tagName).toBe("CODE");
    expect(screen.getByText("bold", { exact: false }).tagName).toBe("STRONG");
    expect(screen.getByText("and italic").tagName).toBe("EM");
    expect(screen.getByText("strong").tagName).toBe("STRONG");
    expect(screen.getByText("em").tagName).toBe("EM");
    const link = screen.getByRole("link", { name: "docs" });
    expect(link).toHaveAttribute("href", "https://example.com/a?b=1");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(screen.getAllByRole("link")).toHaveLength(1);
    const text = screen.getByText(/snake_case_name/).textContent;
    expect(text).toContain("snake_case_name, 2 * 3 * 4,");
    expect(text).toContain("local and plain.");
  });

  it("renders marks at the start and right after each other", () => {
    const box = show("**Start**`next` end");

    expect(box?.firstElementChild?.innerHTML).toBe("<strong>Start</strong><code>next</code> end");
  });

  it("renders nothing for an empty plan", () => {
    expect(show("")?.childElementCount).toBe(0);
  });
});

const cellsOf = (row: Element | undefined) =>
  [...(row?.querySelectorAll("th, td") ?? [])].map((cell) => cell.textContent);

describe("Markdown tables", () => {
  it("draws a table, not a code block, with alignment and inline marks", () => {
    const box = show(
      ["| File | Size | Note |", "|:---|--:|:-:|", "| `a.ts` | 12 | **new** |"].join("\n"),
    );

    expect(box?.querySelector("pre")).toBeNull();
    const rows = screen.getAllByRole("row");
    expect(rows.map(cellsOf)).toEqual([
      ["File", "Size", "Note"],
      ["a.ts", "12", "new"],
    ]);
    const cells = [...(rows[1]?.children ?? [])];
    expect(cells[0]?.querySelector("code")).not.toBeNull();
    expect(cells[1]).toHaveClass("r");
    expect(cells[2]).toHaveClass("c");
    expect(cells[2]?.querySelector("strong")).not.toBeNull();
  });

  it("needs no pipes at the ends of its lines", () => {
    show("a | b\n--- | ---\n1 | 2");

    expect(screen.getAllByRole("row").map(cellsOf)).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
  });

  it("keeps escaped pipes inside their cell, in code too", () => {
    show(["| Command | Why |", "|---|---|", "| `curl x \\| sh` | a \\| b |"].join("\n"));

    expect(screen.getAllByRole("row").slice(1).map(cellsOf)).toEqual([["curl x | sh", "a | b"]]);
  });

  it("pads short rows and drops extra cells", () => {
    show("| a | b |\n|---|---|\n| 1 |\n| 2 | 3 | 4 |");

    expect(screen.getAllByRole("row").slice(1).map(cellsOf)).toEqual([
      ["1", ""],
      ["2", "3"],
    ]);
  });

  it("stays text without a delimiter, or with a malformed one", () => {
    const missing = show("| a | b |\n| 1 | 2 |");
    expect(missing?.querySelector("table, pre")).toBeNull();
    expect(missing?.textContent).toContain("| a | b |");

    const wrongCount = show("| a | b |\n|---|");
    expect(wrongCount?.querySelector("table, pre")).toBeNull();

    const notDashes = show("| a | b |\n|-x-|---|");
    expect(notDashes?.querySelector("table, pre")).toBeNull();

    const pipesOnly = show("Use a | b for this");
    expect(pipesOnly?.querySelector("table, pre")).toBeNull();
  });

  it("starts right after a paragraph and ends at a blank line", () => {
    const box = show("Here it is:\n| a |\n|---|\n| 1 |\n\nThat is all.");

    expect([...(box?.children ?? [])].map((b) => b.className || b.tagName)).toEqual([
      "P",
      "md-tw",
      "P",
    ]);
  });
});

describe("Markdown quotes, tasks and marks", () => {
  it("joins quote lines and reads the marks in them", () => {
    const box = show("> first **bold**\n> second\n\nAfter");

    const quote = box?.querySelector("blockquote");
    expect(quote?.textContent.trim()).toBe("first bold second");
    expect(quote?.querySelector("strong")).not.toBeNull();
    expect(screen.getByText("After").closest("blockquote")).toBeNull();
  });

  it("draws task boxes that nobody can tick", () => {
    show("- [ ] open\n- [x] done\n- plain");

    expect(screen.getAllByRole("img").map((box) => box.getAttribute("aria-label"))).toEqual([
      "Not done",
      "Done",
    ]);
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.getByText("open", { exact: false }).closest("li")?.textContent.trim()).toBe(
      "open",
    );
  });

  it("strikes text through", () => {
    show("~~old~~ new");

    expect(screen.getByText("old").tagName).toBe("DEL");
  });

  it("shows escaped marks as their character, but not in code", () => {
    const box = show("\\*not em\\* \\_x\\_ \\[a\\](b) \\# \\| \\` and `\\*code\\*`");

    expect(box?.textContent).toBe("*not em* _x_ [a](b) # | ` and \\*code\\*");
    expect(box?.querySelector("em")).toBeNull();
    expect(screen.getByText(String.raw`\*code\*`).tagName).toBe("CODE");
  });

  it("keeps a heading mark that is escaped as text", () => {
    expect(show(String.raw`\# Not a heading`)?.querySelector("h3")).toBeNull();
  });
});

describe("Markdown web addresses", () => {
  const hrefs = () => screen.getAllByRole("link").map((a) => a.getAttribute("href"));

  it("links a bare address without the punctuation after it", () => {
    const box = show(
      "See https://a.dev/x. Or (https://b.dev/y), https://c.dev/p_(q) and https://d.dev?",
    );

    expect(hrefs()).toEqual([
      "https://a.dev/x",
      "https://b.dev/y",
      "https://c.dev/p_(q)",
      "https://d.dev",
    ]);
    expect(box?.textContent).toBe(
      "See https://a.dev/x. Or (https://b.dev/y), https://c.dev/p_(q) and https://d.dev?",
    );
  });

  it("links an address in angle brackets and shows no brackets", () => {
    const box = show("Open <https://a.dev/x> now");

    expect(hrefs()).toEqual(["https://a.dev/x"]);
    expect(box?.textContent).toBe("Open https://a.dev/x now");
  });

  it("never links anything but http and https, nor a link in a link", () => {
    show("<javascript:alert(1)> ftp://a.dev [https://a.dev](https://b.dev)");

    expect(hrefs()).toEqual(["https://b.dev"]);
    expect(screen.getByRole("link").textContent).toBe("https://a.dev");
  });

  it("loads a web picture only on a click, and never a script address (B144)", async () => {
    const user = userEvent.setup();
    const box = show("![dot](https://a.dev/dot.png?d=secret) ![bad](javascript:alert(1))");

    expect(box?.querySelector("img")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Show picture from a.dev" }));
    const images = [...(box?.querySelectorAll("img") ?? [])];
    expect(images).toHaveLength(1);
    expect(images[0]).toHaveAttribute("src", "https://a.dev/dot.png?d=secret");
    expect(images[0]).toHaveAttribute("alt", "dot");
    expect(images[0]).toHaveAttribute("referrerpolicy", "no-referrer");
    expect(box?.textContent).toContain("bad");
  });

  it("reads an image from the chat's folder, and names it without a way to", async () => {
    const read = vi.fn(() => Promise.resolve(new Blob(["png"], { type: "image/png" })));
    const view = render(
      <ReadFileContext value={read}>
        <Markdown text="![chart](docs/chart.png)" />
      </ReadFileContext>,
    );

    expect(await view.findByRole("img", { name: "chart" })).toHaveAttribute(
      "src",
      expect.stringMatching(/^blob:/) as string,
    );
    expect(read).toHaveBeenCalledWith("docs/chart.png");
    expect(show("![chart](docs/chart.png)")?.querySelector("img")).toBeNull();
  });
});

describe("Markdown safety", () => {
  it("shows raw HTML as its text, so nothing an agent writes becomes an element", () => {
    const box = show(
      'Use Array<string> here.\n\n<script>alert(1)</script>\n\n<img src=x onerror="alert(1)">',
    );

    expect(box?.querySelector("script, img, iframe")).toBeNull();
    expect(box?.textContent).toContain("Array<string>");
    expect(box?.textContent).toContain("<script>alert(1)</script>");
  });

  it("links no script, data or file address, written or bare", () => {
    show("[a](javascript:alert(1)) [b](data:text/html,x) [c](vbscript:x) <javascript:x>");

    expect(screen.queryAllByRole("link")).toEqual([]);
  });
});

describe("Markdown math", () => {
  it("draws math between double dollars, and leaves prices alone", async () => {
    const box = render(<Markdown text={"It costs $5 or $10.\n\n$$\nx^2 + 1\n$$"} />).container;

    await waitFor(() => {
      expect(box.querySelector(".katex")).not.toBeNull();
    });
    expect(box.querySelector(".katex-error")).toBeNull();
    expect(box.textContent).toContain("It costs $5 or $10.");
  });
});

describe("Markdown nesting", () => {
  const depth = (li: Element) => {
    let count = 0;
    for (let at = li.parentElement?.closest("li"); at; at = at.parentElement?.closest("li")) {
      count += 1;
    }
    return count;
  };
  const depths = (markdown: string) =>
    [...(show(markdown)?.querySelectorAll("li") ?? [])].map(depth);

  it.each([
    ["3", "1. one\n   - sub\n2. two"],
    ["4", "- one\n    - sub\n- two"],
    ["2", "- one\n  - sub\n- two"],
  ])("takes a %s space sublist as one level deeper", (_, markdown) => {
    expect(depths(markdown)).toEqual([0, 1, 0]);
  });

  it("keeps a code fence under its item, without the item's indent", () => {
    const box = show("1. Install:\n\n   ```sh\n   npm i\n     nested\n   ```\n2. Run");

    const items = [...(box?.querySelectorAll("li") ?? [])];
    expect(items).toHaveLength(2);
    expect(items[0]?.querySelector("pre")?.textContent).toBe("npm i\n  nested");
    expect(items[1]?.textContent.trim()).toBe("Run");
  });
});

describe("code blocks", () => {
  it("copy their text as written, small ones too", async () => {
    const user = userEvent.setup();
    const copy = vi.fn(() => Promise.resolve());
    render(
      <CopyTextContext value={copy}>
        <Markdown text={"Run:\n\n```sh\nnpm test\n```"} />
      </CopyTextContext>,
    );

    await user.click(screen.getByRole("button", { name: "Copy code" }));

    expect(copy).toHaveBeenCalledWith("npm test");
    expect(await screen.findByText("Copied")).toBeInTheDocument();
  });

  it("colours a known language with spans of the same text", () => {
    const code = 'const a = "x"; // note\nreturn 1;';
    const box = show(`\`\`\`ts\n${code}\n\`\`\``);
    const pre = defined(box?.querySelector("pre"));

    expect(pre.textContent).toBe(code);
    expect(pre.querySelector(".code-keyword")?.textContent).toBe("const");
    expect(pre.querySelector(".code-string")?.textContent).toBe('"x"');
    expect(pre.querySelector(".code-comment")?.textContent).toBe("// note");
    expect(pre.innerHTML).not.toContain("<script");
  });

  it("leaves a block without a language plain, and colours a fence still open", () => {
    expect(show("```\nconst a = 1\n```")?.querySelector("pre span")).toBeNull();
    const open = show('```js\nlet a = "half');
    expect(open?.querySelector("pre .code-string")?.textContent).toBe('"half');
  });
});

describe("what a message names", () => {
  const THERE: Record<string, Place> = {
    "plans/plan.md": place("/w/plans/plan.md"),
    "web/src/App.tsx": place("/w/web/src/App.tsx"),
    "index.html": place("/w/index.html"),
    "My Notes/to do.md": place("/w/My Notes/to do.md"),
    "~/Pictures": place("/home/me/Pictures", "folder"),
    "/etc/hosts": place("/etc/hosts", "copy"),
  };

  function place(path: string, opens: Place["opens"] = "viewer"): Place {
    return { path, opens, folder: opens === "folder", reveal: opens !== "copy" };
  }

  function chat(node: ReactNode, here = true) {
    const ask = vi.fn((paths: string[]) =>
      Promise.resolve(
        Object.fromEntries(Object.entries(THERE).filter(([path]) => paths.includes(path))),
      ),
    );
    const open = vi.fn<ChatLinks["open"]>();
    const menu = vi.fn<ChatLinks["menu"]>();
    const links = { book: new PlaceBook(ask), open, menu, here };
    const box = render(<ChatLinksContext value={links}>{node}</ChatLinksContext>).container;
    return { ask, open, menu, box, names: () => linked(box) };
  }
  const linked = (box: Element) => [...box.querySelectorAll("a.md-file")].map((a) => a.textContent);

  it("stays text where nothing can open it", () => {
    const box = show("See [the plan](plans/plan.md) and `index.html:111`.");
    expect(box?.querySelector("a")).toBeNull();
    expect(box?.textContent).toBe("See the plan and index.html:111.");
  });

  it("links what is there, in text, code and links, asked in one request", async () => {
    const text =
      "See [the plan](plans/plan.md), `web/src/App.tsx:42`, My Notes/to do.md, ~/Pictures and " +
      "/etc/hosts. Not gone/away.md, `no/such.ts` or and/or.";
    const { ask, open, box, names } = chat(<Markdown text={text} />);
    await waitFor(() => {
      expect(names()).toEqual([
        "the plan",
        "web/src/App.tsx:42",
        "My Notes/to do.md",
        "~/Pictures",
        "/etc/hosts",
      ]);
    });
    expect(ask).toHaveBeenCalledTimes(1);
    expect(box.textContent).toBe(
      "See the plan, web/src/App.tsx:42, My Notes/to do.md, ~/Pictures and " +
        "/etc/hosts. Not gone/away.md, no/such.ts or and/or.",
    );
    for (const a of box.querySelectorAll<HTMLElement>("a.md-file")) a.click();
    expect(open.mock.calls.map(([found, line]) => [found.path, line])).toEqual([
      ["/w/plans/plan.md", null],
      ["/w/web/src/App.tsx", 42],
      ["/w/My Notes/to do.md", null],
      ["/home/me/Pictures", null],
      ["/etc/hosts", null],
    ]);
  });

  it("asks nothing while the text streams", async () => {
    const { ask, names } = chat(<StreamingMarkdown text="Now index.html and web/src/App.tsx" />);
    await act(() => Promise.resolve());
    expect(names()).toEqual([]);
    expect(ask).not.toHaveBeenCalled();
  });

  it("opens nothing from an address an agent made up", async () => {
    const text = "[a](nest-file:%E0%A4%A) [b](nest-file:%2Fetc%2Fhosts) and `index.html`";
    const { box, names } = chat(<Markdown text={text} />);
    await waitFor(() => {
      expect(names()).toEqual(["index.html"]);
    });
    expect(box.textContent).toBe("a b and index.html");
  });

  it("links a line of code or output only when it is a path or an address and no more", async () => {
    const output = "web/src/App.tsx\nread web/src/App.tsx\nindex.html\nhttp://localhost:5173/";
    const { box, names } = chat(
      <>
        <Markdown text={`\`\`\`\n${output}\n\`\`\``} />
        <pre id="output">
          <NamedLines text={output} />
        </pre>
      </>,
    );
    await waitFor(() => {
      expect(names()).toEqual(["web/src/App.tsx", "web/src/App.tsx"]);
    });
    expect([...box.querySelectorAll("a.md-web")].map((a) => a.getAttribute("href"))).toEqual([
      "http://localhost:5173/",
      "http://localhost:5173/",
    ]);
    expect(box.querySelector("#output")?.textContent).toBe(output);
  });

  it("links a dev server without its scheme only on the daemon's own computer", () => {
    const text = "Open localhost:5173 or `localhost:5173/app`.";
    const addresses = (box: Element) =>
      [...box.querySelectorAll("a")].map((a) => a.getAttribute("href"));
    expect(addresses(chat(<Markdown text={text} />).box)).toEqual([
      "http://localhost:5173",
      "http://localhost:5173/app",
    ]);
    expect(addresses(chat(<Markdown text={text} />, false).box)).toEqual([]);
  });

  it("offers the menu on a right click and on a long press, which does not also open", async () => {
    const { open, menu, box, names } = chat(<Markdown text="`index.html`" />);
    await waitFor(() => {
      expect(names()).toHaveLength(1);
    });
    const link = defined(box.querySelector("a"));
    fireEvent.contextMenu(link, { clientX: 5, clientY: 6 });
    expect(menu).toHaveBeenLastCalledWith(THERE["index.html"], { x: 5, y: 6 });

    vi.useFakeTimers();
    try {
      fireEvent.pointerDown(link, { pointerType: "touch", clientX: 1, clientY: 2 });
      vi.advanceTimersByTime(600);
      fireEvent.pointerUp(link);
      fireEvent.click(link);
    } finally {
      vi.useRealTimers();
    }
    expect(menu).toHaveBeenCalledTimes(2);
    expect(open).not.toHaveBeenCalled();
  });
});
