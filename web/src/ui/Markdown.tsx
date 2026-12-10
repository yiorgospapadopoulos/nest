import type { Element, ElementContent } from "hast";
import { memo, use, useEffect, useMemo, useState, type ReactNode } from "react";
import ReactMarkdown, { defaultUrlTransform, type Components, type Options } from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import { NAMED_TEXT, PLAIN_CODE, remarkChatText } from "./chatText.ts";
import { codeTokens } from "./codeColors.ts";
import { linkRef } from "./fileRefs.ts";
import { hasMath, useMath } from "./math.ts";
import { CopyTextContext, ReadFileContext, type ReadFile } from "./openFile.ts";
import { LinkedPath, NamedCode, NamedLines, NamedText, WebLink } from "./PlaceLink.tsx";
import { ChatLinksContext } from "./places.ts";
import { splitSettled } from "./settledBlocks.ts";

// Messages and plans as Markdown (B144): CommonMark with tables, task lists, strikethrough
// and math. It builds React elements only: raw HTML shows as text, and only web addresses
// and files and folders that are there become links (B177.8.11).

const SAFE_URL = /^https?:\/\//i;
// What a link may name besides the web: a `file://` address, and a file with its line, which
// the parser's own check would take for an unknown scheme. Neither becomes an address here.
const PATH_URL = /^(?:file:\/\/|[^/?#]+:\d)/i;
const keepPaths = (url: string) => (PATH_URL.test(url) ? url : defaultUrlTransform(url));
const MATH = { singleDollarTextMath: false };

type Plugins = NonNullable<Options["remarkPlugins"]>;

/** Code with its colours as spans of the same text, so it selects and copies as written. */
const CodeBlock = memo(function CodeBlock({
  text,
  language,
}: {
  text: string;
  language: string | null;
}) {
  const tokens = useMemo(() => codeTokens(language, text), [text, language]);
  // The part between two offsets, as a line that is a link is drawn on its own.
  const draw = (from: number, to: number) => {
    const out: ReactNode[] = [];
    let last = from;
    for (const token of tokens) {
      const start = Math.max(token.start, from);
      const end = Math.min(token.end, to);
      if (start >= end) continue;
      if (start > last) out.push(text.slice(last, start));
      out.push(
        <span key={start} className={`code-${token.kind}`}>
          {text.slice(start, end)}
        </span>,
      );
      last = end;
    }
    if (last < to) out.push(text.slice(last, to));
    return out;
  };
  return (
    <div className="md-code">
      <pre>
        <NamedLines text={text} draw={draw} />
      </pre>
      <CopyButton text={text} />
    </div>
  );
});

/** Copies a code block's text as written; says Copied for a moment. */
function CopyButton({ text }: { text: string }) {
  const copy = use(CopyTextContext);
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const timer = window.setTimeout(() => {
      setDone(false);
    }, 1200);
    return () => {
      window.clearTimeout(timer);
    };
  }, [done]);
  return (
    <button
      className="md-copy"
      aria-label="Copy code"
      onClick={() => {
        void copy(text).then(() => {
          setDone(true);
        });
      }}
    >
      {done ? "Copied" : "Copy"}
    </button>
  );
}

/** An image from the chat's folder, read through the daemon. */
function LocalImage({ path, alt, read }: { path: string; alt: string; read: ReadFile }) {
  const [url, setUrl] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    let made: string | null = null;
    void read(path).then((blob) => {
      if (!live) return;
      made = blob === null ? null : URL.createObjectURL(blob);
      setUrl(made);
    });
    return () => {
      live = false;
      if (made !== null) URL.revokeObjectURL(made);
    };
  }, [path, read]);
  if (url === undefined) return <span className="md-img wait" aria-hidden="true" />;
  if (url === null) return <>{alt === "" ? path : alt}</>;
  return <img className="md-img" src={url} alt={alt} />;
}

/**
 * A picture from the web loads only on a click (D173): its address is the agent's, and could
 * carry what it read to the site, so nothing is fetched until the user asks.
 */
function WebImage({ url, alt }: { url: string; alt: string }) {
  const [shown, setShown] = useState(false);
  if (shown) {
    return <img className="md-img" src={url} alt={alt} referrerPolicy="no-referrer" />;
  }
  return (
    <button
      className="md-imgask"
      title={url}
      onClick={() => {
        setShown(true);
      }}
    >
      Show picture from {new URL(url).host}
    </button>
  );
}

function textOf(node: ElementContent): string {
  if (node.type === "text") return node.value;
  return node.type === "element" ? node.children.map(textOf).join("") : "";
}

function language(code: Element): string | null {
  const names = code.properties.className;
  const found = Array.isArray(names)
    ? names.find((name) => typeof name === "string" && name.startsWith("language-"))
    : undefined;
  return typeof found === "string" ? found.slice("language-".length) : null;
}

function alignOf(node: Element | undefined): string | undefined {
  const align = node?.properties.align;
  return align === "right" ? "r" : align === "center" ? "c" : undefined;
}

function components(read: ReadFile | null): Components {
  return {
    // Inside a card that already sits under page and section headings.
    h1: ({ children }) => <h3>{children}</h3>,
    h2: ({ children }) => <h4>{children}</h4>,
    h3: ({ children }) => <h5>{children}</h5>,
    h4: ({ children }) => <h6>{children}</h6>,
    h5: ({ children }) => <h6>{children}</h6>,
    h6: ({ children }) => <h6>{children}</h6>,
    a: ({ node, href = "", children }) => {
      const text = node?.children[0];
      if (node?.properties[NAMED_TEXT] === true && text?.type === "text") {
        return <NamedText text={text.value} />;
      }
      if (SAFE_URL.test(href)) return <WebLink url={href} children={children} />;
      // Its words alone unless it names something that is there.
      return <LinkedPath href={href} children={children} />;
    },
    img: ({ src, alt = "" }) => {
      const url = typeof src === "string" ? src : "";
      if (SAFE_URL.test(url) && URL.canParse(url)) return <WebImage url={url} alt={alt} />;
      const named = linkRef(url);
      if (named !== null && read !== null) {
        return <LocalImage path={named.path} alt={alt} read={read} />;
      }
      return alt === "" ? url : alt;
    },
    code: ({ node, children }) => {
      const shown = <code>{children}</code>;
      return typeof children !== "string" || node?.properties[PLAIN_CODE] === true ? (
        shown
      ) : (
        <NamedCode text={children} children={shown} />
      );
    },
    pre: ({ node }) => {
      const code = node?.children[0];
      if (code?.type !== "element") return null;
      const text = textOf(code).replace(/\n$/, "");
      return <CodeBlock text={text} language={language(code)} />;
    },
    table: ({ children }) => (
      <div className="md-tw">
        <table>{children}</table>
      </div>
    ),
    th: ({ node, children }) => (
      <th scope="col" className={alignOf(node)}>
        {children}
      </th>
    ),
    td: ({ node, children }) => <td className={alignOf(node)}>{children}</td>,
    input: ({ checked }) => (
      <span
        className={checked === true ? "md-box on" : "md-box"}
        role="img"
        aria-label={checked === true ? "Done" : "Not done"}
      />
    ),
  };
}

/** One piece of Markdown's elements, without the wrapper around them. */
const Blocks = memo(function Blocks({ text }: { text: string }) {
  const linking = use(ChatLinksContext) !== null;
  const read = use(ReadFileContext);
  const katex = useMath(hasMath(text));
  const shown = useMemo(() => components(read), [read]);
  const remark = useMemo<Plugins>(
    () => [remarkGfm, [remarkMath, MATH], [remarkChatText, { files: linking }]],
    [linking],
  );
  return (
    <ReactMarkdown
      remarkPlugins={remark}
      rehypePlugins={katex === null ? [] : [katex]}
      components={shown}
      urlTransform={keepPaths}
    >
      {text}
    </ReactMarkdown>
  );
});

export const Markdown = memo(function Markdown({ text }: { text: string }) {
  return (
    <div className="md">
      <Blocks text={text} />
    </div>
  );
});

/**
 * Text still streaming in (B177.8.2): each block a blank line closed is parsed once, and
 * only the one being written is parsed again as tokens come. Nothing in it is looked up, so
 * the paths it names become links only when it is whole (B177.8.11).
 */
export const StreamingMarkdown = memo(function StreamingMarkdown({ text }: { text: string }) {
  const { settled, open } = splitSettled(text);
  return (
    <ChatLinksContext value={null}>
      <div className="md">
        {settled.map((block, index) => (
          <Blocks key={index} text={block} />
        ))}
        <Blocks key={settled.length} text={open} />
      </div>
    </ChatLinksContext>
  );
});
