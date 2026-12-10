import type { Nodes, Parent, Root, RootContent } from "mdast";
import { mayName } from "./places.ts";

// Text that may name something is marked on the element it becomes, never by an address: an
// agent can write any address, so only text marked here is read for links (`NamedText`).
export const NAMED_TEXT = "dataNestText";
// Code inside a link, which cannot hold another.
export const PLAIN_CODE = "dataNestPlain";

// Where a paragraph can stand, so raw HTML there becomes one.
const FLOW = new Set(["root", "blockquote", "listItem", "footnoteDefinition"]);

/**
 * How a chat reads Markdown, before it is drawn: a wrapped line goes on as a space, raw
 * HTML shows as the text it is (nothing an agent writes becomes a page element), and with
 * `files` what may name a file, a folder or a dev server is marked to be looked up.
 */
export function remarkChatText({ files }: { files: boolean }) {
  return (tree: Root) => {
    walk(tree, files);
  };
}

function walk(node: Parent, files: boolean): void {
  // A link cannot hold another.
  const linking = files && node.type !== "link" && node.type !== "linkReference";
  const out: RootContent[] = [];
  for (const child of node.children) {
    if (child.type === "text") out.push(...split(child.value.replace(/\r?\n/g, " "), linking));
    else if (child.type === "html") {
      const text = { type: "text" as const, value: child.value };
      out.push(FLOW.has(node.type) ? { type: "paragraph", children: [text] } : text);
    } else {
      if ("children" in child) walk(child, linking);
      else if (child.type === "inlineCode" && !linking) {
        child.data = { hProperties: { [PLAIN_CODE]: true } };
      }
      out.push(child);
    }
  }
  (node as { children: Nodes[] }).children = out;
}

function split(value: string, files: boolean): RootContent[] {
  const text: RootContent = { type: "text", value };
  if (!files || !mayName(value)) return [text];
  return [
    { type: "link", url: "", data: { hProperties: { [NAMED_TEXT]: true } }, children: [text] },
  ];
}
