/**
 * What is done to an artifact's HTML, by splicing its text (`artifact-html.ts`), never by writing the page out again:
 *
 * - **Ids**: each text element without a `data-mid` of its own (or with one another element has too) is given six
 *   random base-36 characters, not a position, so the id survives the agent moving the element.
 * - **An edit**: an element found by its id, its words checked against what the person saw, the new words written as
 *   text; the page then read again, and refused if anything but those words changed.
 * - **The page for editing**: the engine's script first, before any byte of the page; `<meta http-equiv>`, `<base>`
 *   and every `<link>` but a stylesheet of its own folder taken out; an element whose words hold a stored secret
 *   marked so the script leaves it alone. It may be served as it was drawn when the person left it running, and
 *   then an element whose words are not the file's is marked too.
 */

import { randomBytes } from "@nouride/runtime";
import { attr, elements, escaped, isTextElement, tokens, tree, wordsOf, type Element, type Token } from "./artifact-html.ts";

const ID = /^[0-9a-z]{6}$/;
const ID_CHARS = "0123456789abcdefghijklmnopqrstuvwxyz";

interface Splice {
  start: number;
  end: number;
  text: string;
}

/** The page with each splice done, put together once: done one after another on the whole, a page of twenty thousand cells was copied as often. */
function apply(html: string, splices: readonly Splice[]): string {
  const out: string[] = [];
  let at = 0;
  for (const one of splices.toSorted((a, b) => a.start - b.start || a.end - b.end)) {
    out.push(html.slice(at, one.start), one.text);
    at = one.end;
  }
  return out.join("") + html.slice(at);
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

/** A `<link>` that is a stylesheet named by a path of its own folder: no scheme, no host, not from the address's root. */
function ownStylesheet(attrs: readonly { name: string; value: string | null }[]): boolean {
  const value = (name: string) => attrs.find((one) => one.name === name)?.value?.trim() ?? "";
  return value("rel").toLowerCase() === "stylesheet" && value("href") !== "" && !/^(?:[a-z][a-z0-9+.-]*:|\/|\\)/i.test(value("href"));
}

/** A page's doctype where it begins with one, else the one a page begins with, and the splice that takes it out. */
function opening(html: string, list: readonly Token[]): { doctype: string; splices: Splice[] } {
  const firstReal = list.find((token) => !(token.kind === "text" && html.slice(token.start, token.end).trim() === ""));
  if (firstReal?.kind !== "doctype") return { doctype: "<!doctype html>", splices: [] };
  return { doctype: html.slice(firstReal.start, firstReal.end), splices: [{ start: firstReal.start, end: firstReal.end, text: "" }] };
}

/** A page with a script of the engine's first in it: after its doctype, before any byte of the page. */
export function withScript(html: string, script: string): string {
  const { doctype, splices } = opening(html, tokens(html));
  return `${doctype}\n<script>${script}</script>\n${apply(html, splices)}`;
}

/** Each text element's words by its id, as the file has them: an id two elements carry names neither. */
function wordsById(html: string): Map<string, string> {
  const found = new Map<string, string | null>();
  for (const el of elements(tree(html))) {
    const id = attr(el.tag, "data-mid");
    if (id) found.set(id, found.has(id) || !isTextElement(html, el) ? null : JSON.stringify(wordsOf(html, el)));
  }
  return new Map([...found].filter((one): one is [string, string] => one[1] !== null));
}

/**
 * The page as served for editing: its doctype, the engine's script, then the page with `<meta http-equiv>`, `<base>`
 * and every `<link>` but a stylesheet of its own folder taken out, and each element whose words hold a stored secret
 * marked `data-nr-masked`. A stylesheet stays so the page looks as it did; any other link (a prefetch, a preconnect)
 * asks for something, which a page being edited does not.
 *
 * With `shown`, the page as it was drawn when the person left it running (a browser's writing-out of it, which the
 * page's own scripts had their hands on), that is what is served, treated as the file is; and an element whose words
 * there are not the file's (a script wrote them, or made the element) is marked `data-nr-scripted`. So the screen is
 * the one that was left, and the only words that can be edited are words the file has, under the ids the file has.
 */
export function forEdit(html: string, script: (page: string) => string, masked: (words: string) => boolean, shown?: string): string {
  const page = shown ?? html;
  const list = tokens(page);
  const { doctype, splices } = opening(page, list);
  for (const token of list) {
    if (token.kind !== "open") continue;
    const meta = token.name === "meta" && token.attrs.some((one) => one.name === "http-equiv");
    if (meta || token.name === "base" || (token.name === "link" && !ownStylesheet(token.attrs))) splices.push({ start: token.start, end: token.end, text: "" });
  }
  const inFile = shown === undefined ? null : wordsById(html);
  const seen = new Set<string>();
  for (const el of elements(tree(page))) {
    const id = attr(el.tag, "data-mid");
    if (!id) continue;
    const words = isTextElement(page, el) ? wordsOf(page, el) : null;
    const scripted = inFile !== null && (words === null || seen.has(id) || inFile.get(id) !== JSON.stringify(words));
    seen.add(id);
    if (scripted) splices.push({ start: attrPlace(el), end: attrPlace(el), text: " data-nr-scripted" });
    else if (words !== null && masked(words.join(""))) splices.push({ start: attrPlace(el), end: attrPlace(el), text: " data-nr-masked" });
  }
  return `${doctype}\n${script(apply(page, splices))}`;
}
