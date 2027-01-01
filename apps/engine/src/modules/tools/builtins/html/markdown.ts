/**
 * The serializer: a page as headings, lists, links, code and tables, and nothing else.
 *
 * The flattener this replaced threw away the structure that says what things are. Flattened, a
 * heading and a caption are the same string; a code block is prose with odd spacing; a table is
 * words in a row with nothing saying which column they came from. The model then has to infer all of
 * it from wording, and where it infers wrong there is nothing in the text to correct it. Markdown is
 * the cheapest possible fix: `## Rate limits` costs three characters more than `Rate limits` and
 * removes the guess.
 *
 * Structure is kept only where it changes meaning. Bold and italic survive because emphasis
 * sometimes is the point; colour, alignment and font size do not, because they never reach a model
 * as anything but noise it has to skip.
 */

import { joinLines } from "@nouride/shared";
import { decodeEntities } from "@/commons/entities.ts";
import { contentChildren, isNoise } from "@/modules/tools/builtins/html/extract.ts";
import { documentTitle } from "@/modules/tools/builtins/html/metadata.ts";
import { collapse, findFirst, rawText, type ElementNode, type Node } from "@/modules/tools/builtins/html/parse.ts";
import { absolutize, imageSource, isTrackingPixel, unwrapImageProxy } from "@/modules/tools/builtins/html/urls.ts";

interface Context {
  /** Set inside `<pre>`, where whitespace is content rather than formatting. */
  pre: boolean;
  /**
   * The URL the page came from, when the caller knows it.
   *
   * Carried all the way down because the links and images in the body are the half of the document
   * a reader navigates by, and half the pages on the web write them relative. `[the docs](/limits)`
   * is a source the agent cannot open and cannot ask about — see `urls.ts`.
   */
  baseUrl?: string;
  /** How many quotes and lists this stands in. */
  within: number;
  /**
   * The words alone: none of the marks below are written. They cannot be taken off afterwards, since a page's own words
   * hold the same characters: `ANTHROPIC_API_KEY` came back without its underscores, and `size > 5` without its sign.
   */
  plain: boolean;
}

/**
 * How deep a quote or a list still marks its lines. Each puts its mark before every line in it, those of the ones inside
 * it too, so a few hundred in each other made a page many times as long as it came.
 */
const DEEPEST_MARK = 16;

/** The longest cell repeated in each place it is merged over; a longer one stands once, its other places empty. */
const LONGEST_REPEATED = 100;
/** The widest one cell is taken to be, and the most places a table's merged cells add before it is left as written. */
const WIDEST_SPAN = 100;
const MOST_SPANNED = 10_000;

/** The chosen content container as Markdown, or as its words alone (`plain`), with the blank lines normalised. */
export function renderMarkdown(content: ElementNode, baseUrl?: string, plain = false): string {
  return tidy(render(content, { pre: false, baseUrl, within: 0, plain }));
}

/**
 * The heading the document should open with.
 *
 * `<h1>` first: a page's `<title>` usually carries the site name too ("Rate limits — Example
 * Docs"), and the heading is the part that says what this page is. The `<title>` is not lost by
 * preferring the `<h1>` — it is in the frontmatter, under its own name.
 */
export function pageHeading(root: ElementNode, plain = false): string {
  const heading = findFirst(root, "h1");
  if (heading) {
    const written = tidy(render(heading, { pre: false, within: 0, plain }));
    const text = plain ? written : written.replace(/^#+\s*/, "").trim();
    if (text) return text;
  }
  return documentTitle(root);
}

function render(node: Node, ctx: Context): string {
  if (node.type === "text") {
    const decoded = decodeEntities(node.value);
    return ctx.pre ? decoded : collapse(decoded);
  }
  if (isNoise(node)) return "";

  const inner = (next: Partial<Context> = {}): string =>
    contentChildren(node).map((child) => render(child, { ...ctx, ...next })).join("");
  /** Words between two marks, or alone. */
  const marked = (mark: string): string => {
    const text = inner().trim();
    return text && !ctx.plain ? `${mark}${text}${mark}` : text;
  };

  switch (node.name) {
    case "h1": case "h2": case "h3": case "h4": case "h5": case "h6": {
      const text = inner().trim();
      return text ? `\n\n${ctx.plain ? "" : `${"#".repeat(Number(node.name[1]))} `}${text}\n\n` : "";
    }

    case "p": case "div": case "section": case "article": case "main":
    case "dl": case "dt": case "dd": case "figure": case "figcaption": {
      // Inside `<pre>` a block is one line of the code, as highlighters draw them (Expressive Code's `div.ec-line`,
      // Prism's `div.token-line`): ended by one newline, its indentation and an empty line's emptiness kept. As a
      // paragraph it put a blank line under every line of the block and took the indentation off.
      if (ctx.pre) {
        const line = inner();
        return line.endsWith("\n") ? line : `${line}\n`;
      }
      const text = inner().trim();
      return text ? `\n\n${text}\n\n` : "";
    }
    case "blockquote": {
      const text = inner({ within: ctx.within + 1 }).trim();
      if (!text) return "";
      const mark = ctx.within < DEEPEST_MARK && !ctx.plain ? "> " : "";
      return `\n\n${text.split("\n").map((line) => `${mark}${line}`).join("\n")}\n\n`;
    }

    case "br":
      return "\n";
    case "hr":
      return "\n\n---\n\n";

    case "strong": case "b":
      return marked("**");
    case "em": case "i":
      return marked("*");
    case "del": case "s":
      return marked("~~");

    case "code": {
      if (ctx.pre) return inner();
      const text = inner().trim();
      if (!text || ctx.plain) return text;
      // A backtick inside the span needs a longer fence than the content's longest run.
      const longest = Math.max(0, ...[...text.matchAll(/`+/g)].map((m) => m[0].length));
      const fence = "`".repeat(longest + 1);
      return `${fence}${text}${fence}`;
    }

    case "pre": {
      const text = inner({ pre: true }).replace(/^\n+/, "").trimEnd();
      if (!text) return "";
      return ctx.plain ? `\n\n${text}\n\n` : `\n\n\`\`\`${languageOf(node)}\n${text}\n\`\`\`\n\n`;
    }

    case "ul": case "ol":
      return `\n\n${renderList(node, ctx)}\n\n`;

    case "a": {
      if (isPermalink(node)) return "";
      const text = ctx.plain ? joinLines(inner()) : linkText(inner());
      const href = node.attrs.href?.trim() ?? "";
      if (!text || ctx.plain) return text;
      // In-page and script hrefs carry nothing the model can act on, so the link text is kept and
      // the target dropped rather than emitting `[text](#)`.
      if (!href || href.startsWith("#") || href.toLowerCase().startsWith("javascript:")) return text;
      return `[${text}](${absolutize(href, ctx.baseUrl) ?? href})`;
    }

    case "img": {
      // A 1×1 gif has nothing to show and no alt text worth keeping; it is analytics, and rendering
      // it put a bare `![](…/pixel.gif)` in the middle of the prose.
      if (isTrackingPixel(node.attrs)) return "";
      const alt = (node.attrs.alt ?? "").trim();
      if (ctx.plain) return alt;
      // Not `attrs.src`: a lazy-loading page keeps the real URL somewhere else, and reading only
      // `src` there reports a page full of diagrams as a page with no images at all.
      const source = imageSource(node.attrs);
      const usable = source ? unwrapImageProxy(absolutize(source, ctx.baseUrl) ?? source) : "";
      if (!alt && !usable) return "";
      // With no base URL a relative src stays as the page wrote it, which is what links have always
      // done. A `data:` URI is the one thing dropped outright — see `imageSource`.
      return usable ? `![${alt}](${usable})` : `![${alt}]`;
    }

    case "table":
      return `\n\n${renderTable(node, ctx)}\n\n`;

    default:
      return inner();
  }
}

/**
 * Link text, flattened to the one line the syntax allows.
 *
 * A card on a blog index is `<a>` around a `<div>` and an `<h2>`, and rendered literally that is
 * `[![alt](img)\n\n## Title](url)` — which is not a link at all. Markdown closes `[` on the same
 * block, so everything between it and the `](url)` two paragraphs later reads as bracket characters,
 * and the URL the reader wanted is not attached to anything. Same reasoning as `renderTable`
 * flattening a cell: the structure cannot be expressed here, and the target is the part worth
 * keeping.
 */
function linkText(text: string): string {
  return joinLines(text.replace(/^#{1,6}\s+/gm, ""));
}

/**
 * The `#` that docs sites hang off every heading.
 *
 * `<h2 id="setup">Setup<a href="#setup" class="anchor">#</a></h2>` is the near-universal pattern,
 * and rendering it produced `## Setup#` on every heading of every generated site.
 *
 * **Judged by the glyph, deliberately not by the class.** The first version of this also treated
 * `class="anchor"` and `aria-label="Permalink"` as proof, which looked more thorough and was wrong:
 * MDN wraps the *entire heading text* in `<a href="#status" class="anchor-link">Status</a>`, so the
 * class test deleted every heading on the page. Caught against a real page, not by a fixture —
 * fixtures are written by whoever holds the assumption.
 *
 * The glyph test needs no such backstop. A generator that uses an icon instead of a character emits
 * an anchor with no text at all, which the caller already renders as nothing.
 */
function isPermalink(anchor: ElementNode): boolean {
  if (!(anchor.attrs.href?.trim() ?? "").startsWith("#")) return false;
  return /^[#¶§¤†‡🔗∞]$/u.test(rawText(anchor).trim());
}

/** `class="language-ts"` / `class="lang-ts"`, or `data-language="ts"`, on the `<pre>` or its `<code>`. */
function languageOf(pre: ElementNode): string {
  const code = pre.children.find(
    (child): child is ElementNode => child.type === "element" && child.name === "code",
  );
  // The attribute first: it is unambiguous where it exists, while a class list is a guess among
  // whatever else the highlighter put there.
  const declared = (
    pre.attrs["data-language"] ??
    pre.attrs["data-lang"] ??
    code?.attrs["data-language"] ??
    code?.attrs["data-lang"] ??
    ""
  ).trim().toLowerCase();
  if (/^[a-z0-9+#-]{1,20}$/.test(declared)) return declared;

  const classes = `${pre.attrs.class ?? ""} ${code?.attrs.class ?? ""}`.toLowerCase();
  const match = /(?:language|lang|highlight)[-_]([a-z0-9+#]+)/.exec(classes);
  return match?.[1] ?? "";
}

/**
 * A list, with every level indented exactly once.
 *
 * A nested list is rendered flat and then indented by its *parent*, as one of that item's
 * continuation lines. The alternative — each level indenting itself by its own depth — is the same
 * indentation applied twice, and produces four spaces per level where markdown wants two. Depth is
 * therefore not what the indentation is made of: it is however many times the recursion has been through here, up to
 * `DEEPEST_MARK`.
 */
function renderList(list: ElementNode, ctx: Context): string {
  const ordered = list.name === "ol";
  const start = Number.parseInt(list.attrs.start ?? "1", 10) || 1;
  const lines: string[] = [];
  const indent = ctx.within < DEEPEST_MARK ? "  " : "";
  const inside = { ...ctx, within: ctx.within + 1 };
  let index = start;

  for (const child of list.children) {
    if (child.type !== "element" || child.name !== "li" || isNoise(child)) continue;

    const text = child.children.map((node) => render(node, inside)).join("").trim();
    if (!text) continue;

    const marker = ordered ? `${index}.` : "-";
    index += 1;

    // Continuation lines sit under the marker, so a nested list stays nested and a paragraph inside
    // an item does not read as a sibling of the list.
    const [first = "", ...rest] = text.split("\n");
    lines.push(`${marker} ${first}`);
    for (const line of rest) lines.push(line.trim() ? `${indent}${line}` : "");
  }

  return lines.join("\n");
}

/**
 * A GFM pipe table, when the shape allows one.
 *
 * Cells are flattened to a single line: a table cell containing paragraphs cannot be expressed in
 * pipe syntax at all, and the alternative — giving up and emitting the text run together — loses
 * which column each value came from, which is the only thing a table is for.
 *
 * One that holds another table lays the page out and is not data: its cells are read one after the other, each as the
 * blocks in it. Every row is therefore written once. Taken for its own, the rows of a table inside it came again in the
 * cell they stand in, so what stood in ten tables was said a thousand times.
 *
 * What is in none of its rows, a caption or a cell the page wrote without one, stands above it.
 */
function renderTable(table: ElementNode, ctx: Context): string {
  const rows: ElementNode[][] = [];
  const above: string[] = [];
  const walk = (node: ElementNode): void => {
    for (const child of contentChildren(node)) {
      if (child.type === "element" && child.name === "tr") rows.push(child.children.filter(isCell));
      else if (child.type === "element" && findFirst(child, "tr")) walk(child);
      else above.push(render(child, ctx));
    }
  };
  walk(table);

  const filled = rows.filter((row) => row.length > 0);
  const laysOut = filled.some((row) => row.some((cell) => findFirst(cell, "table")));
  const own = laysOut ? filled.flat().map((cell) => render(cell, ctx).trim()).filter(Boolean).join("\n\n") : (ctx.plain ? wordTable : pipeTable)(gridOf(rows, ctx));
  return [above.join("").trim(), own].filter(Boolean).join("\n\n");
}

function isCell(node: Node): node is ElementNode {
  return node.type === "element" && (node.name === "td" || node.name === "th");
}

/**
 * Each row's words by the column they stand in. A cell takes the first free place in its row and a merged one the
 * places it covers: read cell after cell, the row under a merged one moved left, and a price was read as a region.
 * A row with nothing in it is left out.
 */
function gridOf(rows: ElementNode[][], ctx: Context): string[][] {
  const words = rows.map((row) => row.map((cell) => joinLines(render(cell, ctx)).replace(/\|/g, ctx.plain ? "|" : "\\|")));
  const grid: string[][] = rows.map(() => []);
  let spare = MOST_SPANNED;
  for (const [y, row] of rows.entries()) {
    let x = 0;
    for (const [at, cell] of row.entries()) {
      while (grid[y]![x] !== undefined) x += 1;
      const across = Math.min(spanOf(cell.attrs.colspan) || 1, WIDEST_SPAN);
      // 0 is HTML's "to the end"; no span reaches past the rows there are.
      const down = Math.min(spanOf(cell.attrs.rowspan) || rows.length, rows.length - y);
      spare -= across * down - 1;
      // Spans that multiply into more than any real table holds: left as written rather than built.
      if (spare < 0) return words.filter((line) => line.length > 0);
      const text = words[y]![at]!;
      const again = text.length > LONGEST_REPEATED ? "" : text;
      for (let dy = 0; dy < down; dy++) {
        for (let dx = 0; dx < across; dx++) grid[y + dy]![x + dx] ??= dy || dx ? again : text;
      }
      x += across;
    }
  }
  // A place no cell reached, left of one that came down from above, is empty.
  if (grid.reduce((places, line) => places + line.length, 0) > words.flat().length + MOST_SPANNED) return words.filter((line) => line.length > 0);
  return grid.filter((line) => line.length > 0).map((line) => Array.from(line, (text) => text ?? ""));
}

/** A `colspan` or `rowspan` as written: 1 where there is none or it is no number. */
function spanOf(written: string | undefined): number {
  const span = Number.parseInt(written ?? "1", 10);
  return span >= 0 ? span : 1;
}

/** The rows as words alone, a cell from the next by two spaces. */
function wordTable(rows: string[][]): string {
  return rows.map((row) => row.filter(Boolean).join("  ")).join("\n");
}

/** The rows as they are, the first one alone filled up to the widest: a reader of Markdown fills the others itself. */
function pipeTable(rows: string[][]): string {
  const [head, ...body] = rows;
  if (!head) return "";
  const width = body.reduce((most, row) => Math.max(most, row.length), head.length);
  const line = (row: string[]): string => `| ${row.join(" | ")} |`;
  return [line([...head, ...Array<string>(width - head.length).fill("")]), line(Array<string>(width).fill("---")), ...body.map(line)].join("\n");
}

/**
 * Normalise the blank lines the block rules above leave behind.
 *
 * Trailing whitespace only. Stripping *leading* whitespace is the obvious next line to write and it
 * silently destroys the two places indentation is content rather than formatting: a nested list
 * stops being nested, and code inside a fence stops being runnable. Nothing needs that rule anyway —
 * text nodes are already collapsed as they are rendered, so the only indentation that reaches here
 * is indentation this file put there on purpose.
 *
 * A fenced block is left as the page wrote it: two blank lines in a block of code are the code's. Where one ends is
 * looked for from where the last end was, so many that never end do not have the rest read again for each.
 */
function tidy(markdown: string): string {
  const lines = markdown.split("\n");
  const kept: string[] = [];
  let end = -1;
  let ends = true;
  for (const [at, line] of lines.entries()) {
    if (at > end && ends && line.startsWith("```")) {
      end = lines.indexOf("```", at + 1);
      ends = end !== -1;
    }
    if (at <= end) kept.push(line);
    else if (line.trim() || kept.at(-1) !== "") kept.push(line.trimEnd());
  }
  return kept.join("\n").trim();
}
