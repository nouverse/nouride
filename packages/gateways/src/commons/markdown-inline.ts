/**
 * The marks inside a line: code, bold, italic, struck through, links, and characters a backslash makes literal.
 *
 * Read once, from left to right: the first mark that is closed wins, and what stands in it is read the same way. A mark
 * is closed by the next one of its kind on its line, and where that stands is looked for once (`nextOf`), so a message
 * costs what its length costs. Looked for again from every mark, a message of 32,000 characters full of marks nobody
 * closed held the daemon up for seconds.
 */

import { nextOf } from "@nouride/shared";
import type { Node } from "./markdown.ts";

/** The characters a backslash makes literal. */
const ESCAPABLE = /[\\`*_~[\]()|#>]/;

/**
 * Free text made literal for this parser, and for Discord's, which reads the same backslashes. Without it, free text
 * from outside the daemon put into a prompt (a CLI's title, an approval's reason) was read as markup: an underscore in a
 * path opened an italic that swallowed the rest of the line, a backtick opened code.
 */
export function escapeMarkdown(text: string): string {
  return text.replace(new RegExp(ESCAPABLE, "g"), "\\$&");
}

/**
 * Two stars that are a sign of what is written and open no mark: a power, `2**10` or `2 ** 10`, and a path's, at its
 * start, in it or at its end: `**\/*.ts`, `src/**\/*.ts`, `build/**`.
 */
const NO_START = String.raw`(?<=\d)\*\*\d|(?<=\s)\*\*\s|\*\*/\*|(?<=/)\*\*(?:[/\s.,;:!?)\]]|$)`;

/** And that close none, which is less: bold may end after a blank (`**Note: ** keep it`) or a slash (`**build/** is old`). */
const NO_END = String.raw`(?<=\d)\*\*\d|(?<=\d\s)\*\*\s|(?<=\s)\*\*/\*|(?<=/)\*\*/`;

/**
 * What a mark is closed by. One star or one underscore closes the word it stands right after, and only where that word
 * ends: closed by the next one of its kind wherever it stood, `rm *.log and *.tmp` was sent without its stars, and
 * `5*3 = 15, 4*2 = 8` as 53 and 42. Two underscores that a letter, a file's ending or a bracket follows close nothing:
 * `mcp__nouride__notes`, `__init__.py` and `__init__()` are names.
 */
const CLOSED_BY = {
  "`": /`/,
  "*": /(?<![\s*])(?!(?<=\/)\*\/)\*(?![*A-Za-z0-9]|\.[A-Za-z0-9])/,
  "**": new RegExp(`(?!${NO_END})\\*\\*`),
  "***": /\*\*\*/,
  _: /(?<![\s_])_(?![A-Za-z0-9_])/,
  __: /__(?![A-Za-z0-9(]|\.[A-Za-z0-9])/,
  ___: /___(?![A-Za-z0-9])/,
  "~~": /~~/,
  "[": /\]/,
  line: /\n/,
} as const;
type Mark = keyof typeof CLOSED_BY;

/** A text and where what closes each kind of mark stands in it. */
class Marks {
  private readonly ends = new Map<Mark, (from: number) => number>();
  private target: { from: number; end: number } = { from: -1, end: -1 };

  constructor(readonly source: string) {}

  /** The first thing that closes `mark` at `from` or after it, or where the text ends. */
  next(mark: Mark, from: number): number {
    const next = this.ends.get(mark) ?? nextOf(this.source, CLOSED_BY[mark]);
    this.ends.set(mark, next);
    return next(from);
  }

  /**
   * Where the target of a link that begins at `from` ends, or -1 where there is none. One pair of brackets may stand in
   * it, because real addresses hold them (`…/Foo_(disambiguation)`), and so does `javascript:alert(1)`: read to its first
   * bracket, a link that had been refused left a stray `)` beside its words.
   */
  targetEnd(from: number): number {
    if (this.target.from !== from) this.target = { from, end: targetEnd(this.source, from) };
    return this.target.end;
  }
}

function targetEnd(source: string, from: number): number {
  let inner = false;
  for (let at = from; at < source.length; at += 1) {
    const char = source[at] as string;
    if (char === "(") {
      if (inner) return -1;
      inner = true;
    } else if (char === ")") {
      if (!inner) return at > from ? at : -1;
      inner = false;
    } else if (/\s/.test(char)) return -1;
  }
  return -1;
}

export function parseInline(source: string): Node[] {
  return nodesIn(new Marks(source), 0, source.length);
}

/** What stands between `from` and `to`. No kind of mark stands in itself, so this goes as deep as there are kinds. */
function nodesIn(marks: Marks, from: number, to: number): Node[] {
  const nodes: Node[] = [];
  let said = from;
  let at = from;
  while (at < to) {
    const address = addressAt(marks.source, at);
    if (address > 0) {
      at += address;
      continue;
    }
    const row = rowAt(marks.source, at, to);
    const found = row > 3 ? null : markAt(marks, at, to, row, at === said);
    if (!found) {
      at += row > 3 ? row : 1;
      continue;
    }
    if (at > said) nodes.push({ type: "text", value: marks.source.slice(said, at) });
    nodes.push(found.node);
    said = found.end;
    at = found.end;
  }
  if (to > said) nodes.push({ type: "text", value: marks.source.slice(said, to) });
  return nodes;
}

/**
 * How long the web address that begins at `at` is, or 0 where none does. Nothing in one opens a mark: read for them,
 * `…/pkg/__init__.py` lost its underscores, and the link went to a page that is not there. What closes a mark opened
 * before it is found from there: `**https://nouride.com**` is one in bold.
 */
function addressAt(source: string, at: number): number {
  if (source[at] !== "h" && source[at] !== "H") return 0;
  ADDRESS.lastIndex = at;
  return ADDRESS.exec(source)?.[0].length ?? 0;
}
const ADDRESS = /https?:\/\/[\w.~:/?#@!$&'()*+,;=%-]+/iy;

/** How many stars, underscores or tildes stand in a row here. More than three are a line somebody drew (`Name: ______`). */
function rowAt(source: string, at: number, to: number): number {
  const char = source[at] as string;
  if (char !== "*" && char !== "_" && char !== "~") return 1;
  let end = at + 1;
  while (end < to && source[end] === char) end += 1;
  return end - at;
}

interface Found {
  node: Node;
  end: number;
}

/**
 * The mark that opens at `at` and is closed before `to`: `row` how many of its character stand there, `fresh` where
 * another mark, or nothing, stands before it.
 */
function markAt(marks: Marks, at: number, to: number, row: number, fresh: boolean): Found | null {
  const { source } = marks;
  switch (source[at]) {
    case "\\": {
      const next = at + 1 < to ? (source[at + 1] as string) : "";
      return ESCAPABLE.test(next) ? { node: { type: "text", value: next }, end: at + 2 } : null;
    }
    case "`": {
      // Nothing inside backticks is markup.
      const end = marks.next("`", at + 1);
      return end > at + 1 && closed(marks, at, end + 1, to) ? { node: { type: "code", value: source.slice(at + 1, end) }, end: end + 1 } : null;
    }
    case "*":
      return tripled(marks, at, to, row, "***") ?? doubled(marks, at, to, row, "**", "bold") ?? emphasis(marks, at, to, "*");
    case "_":
      // An underscore inside a word is a letter of it: `my_file_name.txt` is a file's name, and far more common in this
      // traffic than `_emphasis_` is.
      if (!fresh && WORD.test(source[at - 1] as string)) return null;
      return tripled(marks, at, to, row, "___") ?? doubled(marks, at, to, row, "__", "bold") ?? emphasis(marks, at, to, "_");
    case "~":
      return doubled(marks, at, to, row, "~~", "strike");
    case "[":
      return linkAt(marks, at, to);
    default:
      return null;
  }
}

/** Whether what opens at `at` and ends at `end` ends in time, and on its own line. */
function closed(marks: Marks, at: number, end: number, to: number): boolean {
  return end <= to && marks.next("line", at) >= end;
}

/** Three in a row, and three where it ends: bold and italic at once. */
function tripled(marks: Marks, at: number, to: number, row: number, mark: "***" | "___"): Found | null {
  if (row !== 3 || /\s/.test(marks.source[at + 3] ?? " ")) return null;
  const end = marks.next(mark, at + 4);
  if (!closed(marks, at, end + 3, to)) return null;
  return { node: { type: "bold", children: [{ type: "italic", children: nodesIn(marks, at + 3, end) }] }, end: end + 3 };
}

function doubled(marks: Marks, at: number, to: number, row: number, mark: "**" | "__" | "~~", type: "bold" | "strike"): Found | null {
  if (row < 2 || (mark === "**" && signAt(marks.source, at))) return null;
  const end = marks.next(mark, at + 3);
  if (!closed(marks, at, end + 2, to)) return null;
  return { node: { type, children: nodesIn(marks, at + 2, end) }, end: end + 2 };
}

/** Whether the two stars at `at` are a sign (`NO_START`) and open no mark. */
function signAt(source: string, at: number): boolean {
  SIGN_HERE.lastIndex = at;
  return SIGN_HERE.test(source);
}
const SIGN_HERE = new RegExp(NO_START, "y");

const WORD = /[A-Za-z0-9_]/;

/**
 * One star or one underscore. Something other than a blank has to follow it, so `a * b * c` and a stray star in prose
 * stay as they are; and a star inside a word or a sum (`5*3`), or before a file's ending (`*.log`), is one of its letters.
 */
function emphasis(marks: Marks, at: number, to: number, mark: "*" | "_"): Found | null {
  const { source } = marks;
  const first = at + 1 < to ? (source[at + 1] as string) : mark;
  if (first === mark || /\s/.test(first)) return null;
  // A part of a path by itself, `apps/*/x`, or the last star of `**/*`: read as a mark, both lost their stars.
  if (mark === "*" && first === "/" && /[/*]/.test(source[at - 1] ?? "")) return null;
  if (mark === "*" && ((WORD.test(first) && WORD.test(source[at - 1] ?? "")) || (first === "." && WORD.test(source[at + 2] ?? "")))) return null;
  const end = marks.next(mark, at + 2);
  if (!closed(marks, at, end + 1, to)) return null;
  return { node: { type: "italic", children: nodesIn(marks, at + 1, end) }, end: end + 1 };
}

function linkAt(marks: Marks, at: number, to: number): Found | null {
  const { source } = marks;
  const words = marks.next("[", at + 1);
  if (source[words + 1] !== "(" || !closed(marks, at, words + 2, to)) return null;
  const end = marks.targetEnd(words + 2);
  if (end < 0 || end >= to) return null;
  return { node: { type: "link", href: source.slice(words + 2, end), children: nodesIn(marks, at + 1, words) }, end: end + 1 };
}
