/**
 * What is done to an artifact's HTML, by splicing its text (`artifact-html.ts`), never by writing the page out again:
 *
 * - **Ids**: each text element without a `data-mid` of its own (or with one another element has too) is given six
 *   random base-36 characters, not a position, so the id survives the agent moving the element.
 * - **An edit**: an element found by its id, its words checked against what the person saw, the new words written as
 *   text; the page then read again, and refused if anything but those words changed.
 * - **The page for editing**: the engine's script first, before any byte of the page; `<meta http-equiv>`, `<base>`
 *   and `<link>` taken out; an element whose words hold a stored secret marked so the script leaves it alone.
 * - **Pictures** beside the page put into it as `data:`, judged by their first bytes.
 */

import { randomBytes } from "@nouride/runtime";
import { attr, elements, escaped, isTextElement, tokens, tree, wordsOf, type Element } from "./artifact-html.ts";

const ID = /^[0-9a-z]{6}$/;
const ID_CHARS = "0123456789abcdefghijklmnopqrstuvwxyz";

interface Splice {
  start: number;
  end: number;
  text: string;
}

function apply(html: string, splices: Splice[]): string {
  let out = html;
  for (const one of [...splices].sort((a, b) => b.start - a.start || b.end - a.end)) out = out.slice(0, one.start) + one.text + out.slice(one.end);
  return out;
}

function newId(taken: Set<string>): string {
  for (;;) {
    let id = "";
    // A byte below 252 is a character with no bias (252 is 7 times 36).
    for (const byte of randomBytes(16)) if (byte < 252 && id.length < 6) id += ID_CHARS[byte % 36];
    if (id.length < 6) continue;
    if (!taken.has(id)) {
      taken.add(id);
      return id;
    }
  }
}

/** Where an attribute is put into a start tag: before its `>`, or its `/>`. */
const attrPlace = (el: Element) => el.tag.end - (el.tag.selfClosing ? 2 : 1);

/** Every text element given an id it can keep; `given` counts the new ones. The page is unchanged where none was. */
export function giveIds(html: string): { html: string; given: number } {
  const all = elements(tree(html));
  const taken = new Set<string>();
  const seen = new Set<string>();
  const splices: Splice[] = [];
  for (const el of all) {
    const id = attr(el.tag, "data-mid");
    if (id) taken.add(id);
  }
  for (const el of all) {
    if (!isTextElement(html, el)) continue;
    const own = el.tag.attrs.find((one) => one.name === "data-mid");
    if (own?.value && ID.test(own.value) && !seen.has(own.value)) {
      seen.add(own.value);
      continue;
    }
    const id = newId(taken);
    seen.add(id);
    splices.push(own ? { start: own.start, end: own.end, text: `data-mid="${id}"` } : { start: attrPlace(el), end: attrPlace(el), text: ` data-mid="${id}"` });
  }
  return { html: apply(html, splices), given: splices.length };
}

export interface Edit {
  id: string;
  /** The element's words by slot as the person saw them. */
  before: string[];
  after: string[];
}

export type Spliced =
  | { ok: true; html: string; changed: { id: string; before: string; after: string; computed: boolean }[] }
  /** Elements whose words are not `before` now (`now`), or that are no longer exactly one (`now` null). */
  | { ok: false; conflicts: { id: string; now: string[] | null }[] }
  | { ok: false; refused: string };

/** Where each slot of `el`'s words is in the file: its text tokens, or the place a slot with none would start. */
function slotsOf(el: Element): { tokens: { start: number; end: number }[]; at: number }[] {
  const slots: { tokens: { start: number; end: number }[]; at: number }[] = [{ tokens: [], at: el.tag.end }];
  for (const child of el.children) {
    if ("tag" in child) slots.push({ tokens: [], at: child.end });
    else slots.at(-1)!.tokens.push(child);
  }
  return slots;
}

/** Each element's tag and words, in order: what an edit may change of a page is only the words it names. */
function shape(html: string): { tag: string; words: string[] | null; id: string | null }[] {
  return elements(tree(html)).map((el) => ({ tag: html.slice(el.tag.start, el.tag.end), words: wordsOf(html, el), id: attr(el.tag, "data-mid") }));
}

/** `edits` into the page, each element by its id; or why not. `masked` says whether words hold a stored secret. */
export function spliceEdits(html: string, edits: readonly Edit[], masked: (words: string) => boolean): Spliced {
  const all = elements(tree(html));
  const conflicts: { id: string; now: string[] | null }[] = [];
  const splices: Splice[] = [];
  const changed: { id: string; before: string; after: string; computed: boolean }[] = [];
  for (const edit of edits) {
    const found = all.filter((el) => attr(el.tag, "data-mid") === edit.id);
    if (found.length !== 1) {
      conflicts.push({ id: edit.id, now: null });
      continue;
    }
    const el = found[0]!;
    const words = isTextElement(html, el) ? wordsOf(html, el) : null;
    if (!words) return { ok: false, refused: "That element cannot be edited here: what it holds is not plain words." };
    if (masked(words.join(""))) return { ok: false, refused: "That element holds a stored secret, so it is not edited here." };
    if (JSON.stringify(words) !== JSON.stringify(edit.before)) {
      conflicts.push({ id: edit.id, now: words });
      continue;
    }
    if (edit.after.length !== words.length) return { ok: false, refused: "Only words can be changed here, not the parts of the page around them." };
    const slots = slotsOf(el);
    edit.after.forEach((after, k) => {
      if (after === words[k]) return;
      const slot = slots[k]!;
      // A `pre` keeps the newline after its tag that a browser does not show.
      const kept = slot.tokens[0] && slot.tokens[0].start === el.tag.end && /^(pre|listing)$/.test(el.tag.name) ? (/^\r?\n/.exec(html.slice(slot.tokens[0].start, slot.tokens[0].end))?.[0] ?? "") : "";
      if (slot.tokens.length === 0) splices.push({ start: slot.at, end: slot.at, text: escaped(after) });
      slot.tokens.forEach((token, i) => splices.push({ start: token.start, end: token.end, text: i === 0 ? kept + escaped(after) : "" }));
    });
    // An element's words around a child element of its own read with … where the child is: `Double shot, … on request.`
    changed.push({ id: edit.id, before: words.join("…"), after: edit.after.join("…"), computed: attr(el.tag, "data-computed") !== null });
  }
  if (conflicts.length > 0) return { ok: false, conflicts };
  const next = apply(html, splices);
  // Read again: the same elements with the same tags, and the same words but the edited ones' new words.
  const was = shape(html);
  const now = shape(next);
  const after = new Map(edits.map((edit) => [edit.id, edit.after.map((part) => escapedBack(part))]));
  const same =
    was.length === now.length &&
    was.every((one, i) => {
      const other = now[i]!;
      const want = one.id && after.has(one.id) ? after.get(one.id)! : one.words;
      return one.tag === other.tag && JSON.stringify(want) === JSON.stringify(other.words);
    });
  if (!same) return { ok: false, refused: "That edit would change more of the page than its words, so nothing was saved." };
  return { ok: true, html: next, changed };
}

/** Words as the file reads them back once written: what `escaped` drops is not there. */
function escapedBack(words: string): string {
  // eslint-disable-next-line no-control-regex
  return words.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "");
}

/**
 * The page as served for editing: its doctype, the engine's script, then the page with `<meta http-equiv>`, `<base>`
 * and `<link>` taken out and each element whose words hold a stored secret marked `data-nr-masked`.
 */
export function forEdit(html: string, script: (page: string) => string, masked: (words: string) => boolean): string {
  const list = tokens(html);
  const splices: Splice[] = [];
  let doctype = "<!doctype html>";
  const firstReal = list.find((token) => !(token.kind === "text" && html.slice(token.start, token.end).trim() === ""));
  if (firstReal?.kind === "doctype") {
    doctype = html.slice(firstReal.start, firstReal.end);
    splices.push({ start: firstReal.start, end: firstReal.end, text: "" });
  }
  for (const token of list) {
    if (token.kind !== "open") continue;
    const meta = token.name === "meta" && token.attrs.some((one) => one.name === "http-equiv");
    if (meta || token.name === "base" || token.name === "link") splices.push({ start: token.start, end: token.end, text: "" });
  }
  for (const el of elements(tree(html))) {
    if (!attr(el.tag, "data-mid") || !isTextElement(html, el)) continue;
    if (masked((wordsOf(html, el) ?? []).join(""))) splices.push({ start: attrPlace(el), end: attrPlace(el), text: " data-nr-masked" });
  }
  return `${doctype}\n${script(apply(html, splices))}`;
}

/** At most this many pictures are put into a page, and its encoded size at most this: choices. */
const PICTURES_MAX = 50;
export const PAGE_WITH_PICTURES_MAX = 10 * 1024 * 1024;

/** Each `<img src>` that names a file beside the page: where its attribute is, and the file by its path in the folder. */
export function picturesIn(html: string, pagePath: string): { start: number; end: number; path: string }[] {
  const folder = pagePath.split("/").slice(0, -1);
  const out: { start: number; end: number; path: string }[] = [];
  for (const token of tokens(html)) {
    if (token.kind !== "open" || token.name !== "img") continue;
    const src = token.attrs.find((one) => one.name === "src");
    const value = src?.value?.trim();
    if (!src || !value || /^(?:[a-z][a-z0-9+.-]*:|\/|\\|#)/i.test(value)) continue;
    let rel: string;
    try {
      rel = decodeURIComponent(value.replace(/[?#].*$/, ""));
    } catch {
      continue;
    }
    const parts = [...folder];
    let outside = false;
    for (const part of rel.split("/")) {
      if (part === "" || part === ".") continue;
      if (part === "..") {
        if (parts.length === 0) outside = true;
        parts.pop();
      } else parts.push(part);
    }
    if (outside || parts.length === 0) continue;
    out.push({ start: src.start, end: src.end, path: parts.join("/") });
    if (out.length >= PICTURES_MAX) break;
  }
  return out;
}

/** A picture's type by its first bytes; an SVG only as a picture, never as the page's markup. */
function pictureType(bytes: Uint8Array): string | null {
  const head = (n: number) => Array.from(bytes.subarray(0, n));
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  if (head(8).join() === "137,80,78,71,13,10,26,10") return "image/png";
  if (head(3).join() === "255,216,255") return "image/jpeg";
  if (ascii(0, 4) === "GIF8") return "image/gif";
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  if (ascii(4, 8) === "ftyp" && /^avi[fs]$/.test(ascii(8, 12))) return "image/avif";
  const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes.subarray(0, 2048)).replace(/^﻿/, "").trimStart();
  if (/^<(?:svg[\s>]|\?xml)/.test(text) && text.includes("<svg")) return "image/svg+xml";
  return null;
}

/** The pictures read into the page as `data:`, while the page stays within its size; the rest left as they are. */
export function withPictures(html: string, found: readonly { start: number; end: number; path: string }[], read: ReadonlyMap<string, Uint8Array>): string {
  let size = html.length;
  const splices: Splice[] = [];
  for (const one of found) {
    const bytes = read.get(one.path);
    const type = bytes ? pictureType(bytes) : null;
    if (!bytes || !type) continue;
    const url = `data:${type};base64,${Buffer.from(bytes).toString("base64")}`;
    if (size + url.length > PAGE_WITH_PICTURES_MAX) break;
    size += url.length;
    splices.push({ start: one.start, end: one.end, text: `src="${url}"` });
  }
  return apply(html, splices);
}
