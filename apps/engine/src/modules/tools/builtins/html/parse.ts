/**
 * The tokenizer and the forgiving tree everything else here reads.
 *
 * Extraction needs nesting. "Which container holds the article" is a question about the tree — the
 * winner is a `<div>` that *contains* the paragraphs, and no amount of regex knows what a tag
 * contains. Nested lists and tables need it too.
 *
 * It is **not** a conformant parser and does not try to be: the output is read by a language model,
 * and the failure mode of getting a malformed table slightly wrong is a slightly worse table.
 */

import { entryOf } from "@nouride/shared";
import { decodeEntities } from "@/modules/tools/builtins/html/entities.ts";

const VOID_ELEMENTS = new Set([
  "area", "base", "br", "col", "embed", "hr", "img", "input",
  "link", "meta", "param", "source", "track", "wbr",
]);

/**
 * Their content is text, never markup: a `<` inside them does not open a tag. Each with where it ends, in whatever case
 * that is written. Looked for in the page as it is: one put in lower case for each of them was read whole as often as
 * it had one, and was longer than the page after an `İ`, so what came behind it lost its beginning.
 */
const RAW_TEXT_ENDS = new Map(["script", "style", "textarea", "title"].map((name) => [name, new RegExp(`</${name}`, "gi")]));

/**
 * How many elements one may stand in. Past that it is put beside the last one and not into it, as browsers do further
 * down: all of a page is still read, and none can have the work of a level done thousands of times.
 */
const DEEPEST = 128;

export interface ElementNode {
  type: "element";
  name: string;
  attrs: Record<string, string>;
  children: Node[];
}

export interface TextNode {
  type: "text";
  value: string;
}

export type Node = ElementNode | TextNode;

/**
 * Parse into a tree, closing whatever the document left open.
 *
 * Real pages omit `</p>` and `</li>` constantly, and a stack that only pops on an explicit close tag
 * ends up with the rest of the document nested inside the first unclosed paragraph. So a close tag
 * with no matching open is dropped rather than unwinding the stack, and the tags that commonly
 * imply a close get one — see `IMPLIED_CLOSE`.
 */
export function parseHtml(html: string): ElementNode {
  const root: ElementNode = { type: "element", name: "#root", attrs: {}, children: [] };
  const stack: ElementNode[] = [root];
  let index = 0;

  const top = (): ElementNode => stack[stack.length - 1]!;

  while (index < html.length) {
    const lt = html.indexOf("<", index);
    if (lt === -1) {
      pushText(top(), html.slice(index));
      break;
    }
    if (lt > index) pushText(top(), html.slice(index, lt));

    // Comments, doctype and processing instructions carry nothing worth reading.
    if (html.startsWith("<!--", lt)) {
      const end = html.indexOf("-->", lt + 4);
      index = end === -1 ? html.length : end + 3;
      continue;
    }
    if (html.startsWith("<!", lt) || html.startsWith("<?", lt)) {
      const end = html.indexOf(">", lt);
      index = end === -1 ? html.length : end + 1;
      continue;
    }

    // One that begins no tag is a character like any other, as in `i < n`. Read as a tag it took all up to the next `>`.
    if (!BEGINS_A_TAG.test(html[lt + 1] ?? "")) {
      pushText(top(), "<");
      index = lt + 1;
      continue;
    }

    const gt = findTagEnd(html, lt);
    if (gt === -1) {
      // With a `>` after it, a quote was never closed, and the rest is kept as it came. With none, the page was cut in
      // the middle of a tag, which is no text of its own.
      if (html.includes(">", lt)) pushText(top(), html.slice(lt));
      break;
    }

    const rawTag = html.slice(lt + 1, gt);
    index = gt + 1;

    if (rawTag.startsWith("/")) {
      const name = rawTag.slice(1).trim().toLowerCase();
      // Only unwind as far as a matching open. An unmatched `</div>` — extremely common — would
      // otherwise pop a real ancestor and reparent the rest of the page.
      const at = stack.findLastIndex((node) => node.name === name);
      if (at > 0) stack.length = at;
      continue;
    }

    const { name, attrs, selfClosing } = parseTag(rawTag);
    if (!name) continue;

    for (const implied of entryOf(IMPLIED_CLOSE, name) ?? []) {
      if (top().name === implied) stack.pop();
    }

    const element: ElementNode = { type: "element", name, attrs, children: [] };
    const empty = selfClosing || VOID_ELEMENTS.has(name);
    const ends = RAW_TEXT_ENDS.get(name);
    if (!empty && !ends && stack.length > DEEPEST) stack.pop();
    top().children.push(element);

    if (empty) continue;

    if (ends) {
      // Everything up to the matching close is text by definition, so scanning for `<` here would
      // find operators in minified JavaScript and parse the rest of the file as tags.
      ends.lastIndex = index;
      const end = ends.exec(html)?.index ?? html.length;
      pushText(element, html.slice(index, end));
      index = end;
      continue;
    }

    stack.push(element);
  }

  return root;
}

/**
 * Opening one of these closes the other.
 *
 * Not the full HTML5 table, just the omissions that actually occur: paragraphs and list items are
 * routinely left open, and table cells nearly always are.
 */
const IMPLIED_CLOSE: Record<string, string[]> = {
  p: ["p"],
  li: ["li"],
  dt: ["dt", "dd"],
  dd: ["dt", "dd"],
  tr: ["td", "th", "tr"],
  td: ["td", "th"],
  th: ["td", "th"],
  option: ["option"],
};

const BEGINS_A_TAG = /[a-zA-Z/]/;

/** The `>` that ends this tag, skipping any inside a quoted attribute value. */
function findTagEnd(html: string, start: number): number {
  let quote: string | null = null;
  for (let i = start + 1; i < html.length; i += 1) {
    const ch = html[i]!;
    if (quote) {
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === ">") return i;
  }
  return -1;
}

function parseTag(raw: string): { name: string; attrs: Record<string, string>; selfClosing: boolean } {
  const selfClosing = raw.trimEnd().endsWith("/");
  const body = selfClosing ? raw.trimEnd().slice(0, -1) : raw;

  const match = /^([a-zA-Z][a-zA-Z0-9:-]*)/.exec(body);
  if (!match) return { name: "", attrs: {}, selfClosing };

  const name = match[1]!.toLowerCase();
  const attrs: Record<string, string> = {};

  const attrPattern = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
  attrPattern.lastIndex = match[0].length;
  for (let m = attrPattern.exec(body); m; m = attrPattern.exec(body)) {
    attrs[m[1]!.toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? "");
  }

  return { name, attrs, selfClosing };
}

function pushText(parent: ElementNode, raw: string): void {
  if (!raw) return;
  parent.children.push({ type: "text", value: raw });
}

// ── walking it ───────────────────────────────────────────────────────────────

export function findFirst(node: ElementNode, name: string): ElementNode | null {
  for (const child of node.children) {
    if (child.type !== "element") continue;
    if (child.name === name) return child;
    const found = findFirst(child, name);
    if (found) return found;
  }
  return null;
}

export function collect(node: ElementNode, ...names: string[]): ElementNode[] {
  const wanted = new Set(names);
  const found: ElementNode[] = [];
  const walk = (current: ElementNode): void => {
    for (const child of current.children) {
      if (child.type !== "element") continue;
      if (wanted.has(child.name)) found.push(child);
      walk(child);
    }
  };
  walk(node);
  return found;
}

export function rawText(node: Node): string {
  if (node.type === "text") return node.value;
  return node.children.map(rawText).join("");
}

/**
 * Runs of whitespace are formatting in HTML, never content — outside `<pre>`.
 *
 * Used by both readers of the tree: the serializer collapses every text node it renders, and the
 * metadata reader collapses attribute values, where a `content="…"` written across three indented
 * source lines is one sentence.
 */
export function collapse(text: string): string {
  return text.replace(/\s+/g, " ");
}
