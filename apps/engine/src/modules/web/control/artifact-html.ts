/**
 * An artifact's HTML read with where each piece of it is in the file, so an edit is spliced into the agent's own text
 * rather than the page written out again: its formatting, its comments and every byte not edited stay as they were.
 *
 * Not a whole HTML parser: a scanner of tags, text, comments and the elements whose content is not markup (`script`,
 * `style`, `textarea`, `title`, ...), and a tree of elements good enough for a page an agent wrote, with the end tags
 * HTML lets a page leave out (`li`, `p`, `td`, ...) closed where a browser closes them. Where it and a browser could
 * read a page differently, the element is not editable: its words have an entity this does not know, it is inside an
 * element whose content is not markup, or in the page's `head`.
 *
 * An element's **words** are its own text, by slot: the text before its first child element, between each two, and
 * after the last, as the edit script reads them in the browser. `<p>a <b>b</b> c</p>` is `["a ", " c"]` for the `p`
 * and `["b"]` for the `b`; a change to the words never changes a tag.
 */

import { entryOf } from "@nouride/shared";

export interface Attr {
  name: string;
  value: string | null;
  /** Where the whole attribute is, name to value's end. */
  start: number;
  end: number;
}

export interface Tag {
  kind: "open";
  name: string;
  start: number;
  end: number;
  attrs: Attr[];
  selfClosing: boolean;
}

export interface TextToken {
  kind: "text";
  start: number;
  end: number;
}

export type Token = Tag | TextToken | { kind: "close"; name: string; start: number; end: number } | { kind: "comment" | "doctype" | "raw"; start: number; end: number };

/** An element as the scanner built it: its start tag, and its children in order, text by its token. */
export interface Element {
  tag: Tag;
  /** The end of its end tag, or where it was closed without one. */
  end: number;
  children: (Element | TextToken)[];
  /** No edit is safe in it: see the module's doc. */
  unsafe: boolean;
  /** Nothing inside it is safe to edit either: the page's `head`, a `template`, a `select`, ... */
  blocks: boolean;
  parent: Element | null;
}

const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);
/** Elements whose content is text, not markup, up to their own end tag. */
const RAW = new Set(["script", "style", "xmp", "iframe", "noembed", "noframes", "noscript", "textarea", "title"]);
/** Elements whose own words are not edited: the document's frame. */
const NO_EDIT = new Set(["html", "head", "body"]);
/** Elements nothing in may be edited: their content is not what the page shows, or not markup. */
const BLOCKS = new Set(["head", "template", "select", "datalist", "svg:style", "math"]);
/** An open `p` is closed by any of these opening. */
const CLOSES_P = new Set(["address", "article", "aside", "blockquote", "details", "div", "dl", "fieldset", "figcaption", "figure", "footer", "form", "h1", "h2", "h3", "h4", "h5", "h6", "header", "hgroup", "hr", "main", "menu", "nav", "ol", "p", "pre", "section", "table", "ul"]);
/** Opening the key closes an open element of these, up to the boundary: `<li>a<li>b`. */
const SIBLINGS: Record<string, { closes: string[]; until: string[] }> = {
  li: { closes: ["li"], until: ["ul", "ol", "menu"] },
  dt: { closes: ["dt", "dd"], until: ["dl"] },
  dd: { closes: ["dt", "dd"], until: ["dl"] },
  td: { closes: ["td", "th"], until: ["tr", "table"] },
  th: { closes: ["td", "th"], until: ["tr", "table"] },
  tr: { closes: ["tr", "td", "th"], until: ["table", "thead", "tbody", "tfoot"] },
  thead: { closes: ["thead", "tbody", "tfoot", "tr", "td", "th"], until: ["table"] },
  tbody: { closes: ["thead", "tbody", "tfoot", "tr", "td", "th"], until: ["table"] },
  tfoot: { closes: ["thead", "tbody", "tfoot", "tr", "td", "th"], until: ["table"] },
};

function attrsOf(html: string, from: number, to: number): Attr[] {
  const attrs: Attr[] = [];
  const re = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
  re.lastIndex = from;
  for (let m = re.exec(html); m && m.index < to; m = re.exec(html)) {
    if (m.index + m[0].length > to) break;
    attrs.push({ name: m[1]!.toLowerCase(), value: m[2] ?? m[3] ?? m[4] ?? null, start: m.index, end: m.index + m[0].length });
  }
  return attrs;
}

/** Where a tag that opens at `at` ends: the `>` outside its attributes' quotes, or the file's end. */
function tagEnd(html: string, at: number): number {
  let quote: string | null = null;
  for (let i = at; i < html.length; i += 1) {
    const ch = html[i]!;
    if (quote) {
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      // A quote opens only as an attribute's value does, after `=`.
      if (/=\s*$/.test(html.slice(Math.max(at, i - 8), i))) quote = ch;
    } else if (ch === ">") return i + 1;
  }
  return html.length;
}

/** The page as tokens, each with where it is. */
export function tokens(html: string): Token[] {
  const out: Token[] = [];
  let at = 0;
  // Where the text not yet given a token starts: a `<` that opens no tag is text, and the run goes on past it.
  let from = 0;
  const text = (end: number) => end > from && out.push({ kind: "text", start: from, end });
  while (at < html.length) {
    const lt = html.indexOf("<", at);
    if (lt < 0) break;
    const next = html.slice(lt, lt + 9);
    let end: number;
    if (next.startsWith("<!--")) {
      const close = html.indexOf("-->", lt + 4);
      end = close < 0 ? html.length : close + 3;
      text(lt);
      out.push({ kind: "comment", start: lt, end });
    } else if (/^<!\[CDATA\[/.test(next)) {
      const close = html.indexOf("]]>", lt);
      end = close < 0 ? html.length : close + 3;
      text(lt);
      out.push({ kind: "comment", start: lt, end });
    } else if (/^<[!?]/.test(next)) {
      end = tagEnd(html, lt);
      text(lt);
      out.push({ kind: /^<!doctype/i.test(next) ? "doctype" : "comment", start: lt, end });
    } else if (/^<\/[A-Za-z]/.test(next)) {
      end = tagEnd(html, lt);
      text(lt);
      out.push({ kind: "close", name: /^<\/([^\s/>]+)/.exec(html.slice(lt, end))![1]!.toLowerCase(), start: lt, end });
    } else if (/^<[A-Za-z]/.test(next)) {
      end = tagEnd(html, lt);
      text(lt);
      const name = /^<([^\s/>]+)/.exec(html.slice(lt, end))![1]!.toLowerCase();
      const inner = lt + 1 + name.length;
      const selfClosing = html[end - 2] === "/" && html[end - 1] === ">";
      out.push({ kind: "open", name, start: lt, end, attrs: attrsOf(html, inner, end - 1), selfClosing });
      if (RAW.has(name) && !selfClosing) {
        const close = new RegExp(`</${name}[\\s/>]`, "ig");
        close.lastIndex = end;
        const found = close.exec(html);
        const stop = found ? found.index : html.length;
        if (stop > end) out.push({ kind: "raw", start: end, end: stop });
        at = from = stop;
        continue;
      }
      if (name === "plaintext") {
        if (html.length > end) out.push({ kind: "raw", start: end, end: html.length });
        at = from = html.length;
        continue;
      }
    } else {
      at = lt + 1;
      continue;
    }
    at = from = end;
  }
  text(html.length);
  return out;
}

/** The elements of a page, as a tree under one root that stands for the document. */
export function tree(html: string, list = tokens(html)): Element {
  const root: Element = { tag: { kind: "open", name: "#document", start: 0, end: 0, attrs: [], selfClosing: false }, end: html.length, children: [], unsafe: false, blocks: false, parent: null };
  const stack: Element[] = [root];
  // Where on the stack the open elements of each name stand, the innermost last. The stack is not gone through for a tag:
  // a page of a few hundred thousand elements in each other took minutes, and is read on the way to every edit.
  const open = new Map<string, number[]>();
  const innermost = (names: readonly string[]) => names.reduce((at, name) => Math.max(at, open.get(name)?.at(-1) ?? 0), 0);
  let svg = 0;
  const top = () => stack.at(-1)!;
  const closeTo = (index: number, at: number) => {
    while (stack.length - 1 >= index && stack.length > 1) {
      const done = stack.pop()!;
      done.end = at;
      open.get(done.tag.name)?.pop();
      if (done.tag.name === "svg") svg = Math.max(0, svg - 1);
    }
  };
  for (const token of list) {
    if (token.kind === "text") {
      top().children.push(token);
      continue;
    }
    if (token.kind === "close") {
      const index = innermost([token.name]);
      if (index > 0) closeTo(index, token.end);
      continue;
    }
    if (token.kind !== "open") continue;
    const name = token.name;
    if (CLOSES_P.has(name) && svg === 0) {
      const p = innermost(["p"]);
      if (p > innermost(["button"])) closeTo(p, token.start);
    }
    const rule = entryOf(SIBLINGS, name);
    if (rule) {
      const nearest = innermost(rule.closes);
      if (nearest > innermost(rule.until)) closeTo(nearest, token.start);
    }
    const parent = top();
    const inSvg = svg > 0 || name === "svg";
    const own = inSvg && name === "style" ? "svg:style" : name;
    const blocks = parent.blocks || BLOCKS.has(own);
    const el: Element = { tag: token, end: token.end, children: [], parent, blocks, unsafe: blocks || NO_EDIT.has(own) || RAW.has(name) };
    parent.children.push(el);
    if (VOID.has(name) || token.selfClosing || RAW.has(name) || name === "plaintext") {
      // Its content, for a raw one, is the `raw` token that follows: nothing in it is the page's words.
      if (RAW.has(name) || name === "plaintext") el.unsafe = true;
      continue;
    }
    if (name === "svg") svg += 1;
    const same = open.get(name);
    if (same) same.push(stack.length);
    else open.set(name, [stack.length]);
    stack.push(el);
  }
  closeTo(1, html.length);
  return root;
}

/** Every element under `root`, in the page's order. */
export function elements(root: Element): Element[] {
  const out: Element[] = [];
  // By a list of what is left, for a page may be deeper than a function may call itself.
  const left = root.children.toReversed();
  for (let next = left.pop(); next; next = left.pop()) {
    if (!("tag" in next)) continue;
    out.push(next);
    for (let i = next.children.length - 1; i >= 0; i -= 1) left.push(next.children[i]!);
  }
  return out;
}

const NAMED: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", copy: "©", reg: "®", trade: "™",
  mdash: "—", ndash: "–", hellip: "…", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”",
  laquo: "«", raquo: "»", middot: "·", bull: "•", times: "×", divide: "÷", euro: "€",
  pound: "£", yen: "¥", cent: "¢", deg: "°", plusmn: "±", larr: "←", rarr: "→",
  uarr: "↑", darr: "↓", harr: "↔", check: "✓", hearts: "♥", star: "☆", para: "¶",
  sect: "§", shy: "­", ensp: " ", emsp: " ", thinsp: " ", zwj: "‍", zwnj: "‌",
};

/** Text as written in the file, as the browser reads it; null where it holds an entity this does not know. */
function decoded(raw: string): string | null {
  let unknown = false;
  const text = raw.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z][a-z0-9]*);?/gi, (whole, body: string) => {
    if (body[0] === "#") {
      const code = body[1] === "x" || body[1] === "X" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      if (!whole.endsWith(";") || !Number.isFinite(code) || code <= 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) {
        unknown = true;
        return whole;
      }
      return String.fromCodePoint(code);
    }
    const known = entryOf(NAMED, body);
    if (known === undefined || !whole.endsWith(";")) {
      unknown = true;
      return whole;
    }
    return known;
  });
  return unknown ? null : text;
}

/** Words as text in the file: `&`, `<` and `>` escaped; NUL and control characters but `\n` and `\t` dropped. */
export function escaped(words: string): string {
  // eslint-disable-next-line no-control-regex
  return words.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** An element's words by slot (see the module's doc), as a browser reads them; null where they cannot be read safely. */
export function wordsOf(html: string, el: Element): string[] | null {
  const words = [""];
  let first = true;
  for (const child of el.children) {
    if ("tag" in child) {
      words.push("");
      first = false;
      continue;
    }
    let text = decoded(html.slice(child.start, child.end));
    if (text === null) return null;
    // A browser drops the newline that starts a `pre` or a `listing`.
    if (first && (el.tag.name === "pre" || el.tag.name === "listing") && child.start === el.tag.end) text = text.replace(/^\r?\n/, "");
    first = false;
    words[words.length - 1] += text;
  }
  return words;
}

/** Whether `el` is a text element: words of its own, and nothing about it that makes an edit unsafe. */
export function isTextElement(html: string, el: Element): boolean {
  if (el.unsafe) return false;
  const words = wordsOf(html, el);
  return words !== null && words.some((part) => part.trim() !== "");
}

/** An attribute's value, by name. */
export function attr(tag: Tag, name: string): string | null {
  return tag.attrs.find((one) => one.name === name)?.value ?? null;
}
