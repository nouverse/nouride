/**
 * Where in a text any of many forms (`mask-forms.ts`) stands, in one pass over the text.
 *
 * An install knows some tens of credentials, each has a dozen forms, and any piece of a form may be what is there: looked
 * for one by one, that is a pass for each. So windows of a few characters of every form are kept under their hash, the
 * hash of the text's last few characters is rolled along it, and only where the two meet are the characters compared,
 * outwards from there as far as they agree.
 */

import { changesIn, type Form, tells } from "./mask-forms.ts";

/** The characters of a window. Every form has as many, and every piece that is enough. */
const WINDOW = 6;

/** Shifted by this for each character, one is out of the hash once `WINDOW` more have come. */
const SHIFT = 6;
const mixed = (hash: number, code: number): number => (hash << SHIFT) ^ Math.imul(code, 0x9e3779b1);

/**
 * How far before a place a form that goes on past it is looked for: the longest piece that is enough, less one, and a
 * little. A stream keeps as many of the characters it has let go.
 */
export const BACK = 64;

/** The same window more often than this in what is looked for tells nothing: a value with a long line of `=` in it. */
const MOST_ALIKE = 16;

/** The offset of an entry that stands for its form's start, where the head or the whole of it is asked for. */
const START = -1;

export interface Found {
  start: number;
  end: number;
  label: string;
  /** Which form it is, in the order they were given. */
  form: number;
}

export class FormIndex {
  /** Each bucket's newest entry, one more than its place, and each entry's next one. */
  private buckets = new Int32Array(1024);
  private readonly nexts: number[] = [];
  private readonly hashes: number[] = [];
  private readonly ofForm: number[] = [];
  private readonly offsets: number[] = [];
  /** The forms by their first character, for the end of a piece of a stream. */
  private readonly byStart = new Map<number, Form[]>();
  private readonly longest: number;

  constructor(private readonly forms: readonly Form[]) {
    this.longest = forms.reduce((most, form) => Math.max(most, form.text.length), 0);
    let size = 1024;
    while (size < forms.length * 32) size *= 2;
    this.buckets = new Int32Array(size);
    for (const [at, form] of forms.entries()) {
      this.put(at, START);
      const code = form.text.charCodeAt(0);
      const alike = this.byStart.get(code);
      if (alike) alike.push(form);
      else this.byStart.set(code, [form]);
      // One window in every piece that is enough whatever it looks like, and each that changes its kind for the others.
      const step = form.most - WINDOW + 1;
      for (let offset = form.own; form.most > 0 && offset <= form.text.length - WINDOW; offset += 1) {
        if ((offset - form.own) % step === 0 || (form.piece > 0 && changesIn(form.text, offset, offset + WINDOW).changes > 0)) this.put(at, offset);
      }
    }
  }

  private bucketOf(hash: number): number {
    return (hash ^ (hash >>> 15)) & (this.buckets.length - 1);
  }

  private put(form: number, offset: number): void {
    const { text } = this.forms[form]!;
    const from = Math.max(0, offset);
    let hash = 0;
    for (let at = from; at < from + WINDOW; at += 1) hash = mixed(hash, text.charCodeAt(at));
    const bucket = this.bucketOf(hash);
    if (offset !== START) {
      let alike = 0;
      for (let entry = this.buckets[bucket]!; entry !== 0; entry = this.nexts[entry - 1]!) if (this.hashes[entry - 1] === hash) alike += 1;
      if (alike >= MOST_ALIKE) return;
    }
    this.hashes.push(hash);
    this.ofForm.push(form);
    this.offsets.push(offset);
    this.nexts.push(this.buckets[bucket]!);
    this.buckets[bucket] = this.nexts.length;
  }

  /** Every place in `text` that ends after `from`: by where it begins, then the longest first, then the form given first. */
  find(text: string, from: number): Found[] {
    const found: Found[] = [];
    let begin = Math.max(0, from - BACK);
    let hash = 0;
    let warm = 0;
    while (begin + warm < text.length) {
      hash = mixed(hash, text.charCodeAt(begin + warm));
      warm += 1;
      if (warm < WINDOW) continue;
      let past = 0;
      for (let entry = this.buckets[this.bucketOf(hash)]!; entry !== 0; entry = this.nexts[entry - 1]!) {
        if (this.hashes[entry - 1] !== hash) continue;
        const one = this.around(text, begin, entry - 1);
        if (!one || one.end <= from) continue;
        found.push(one);
        past = Math.max(past, one.end - BACK);
      }
      begin += 1;
      warm -= 1;
      // Nothing between here and there can tell of more than was found.
      if (past > begin) {
        begin = past;
        warm = 0;
      }
    }
    return found.sort((a, b) => a.start - b.start || b.end - a.end || a.form - b.form);
  }

  /** The form of an entry as far as `text` agrees with it around the window at `at`, where that is enough of it. */
  private around(text: string, at: number, entry: number): Found | null {
    const order = this.ofForm[entry]!;
    const form = this.forms[order]!;
    const offset = this.offsets[entry]!;
    const found = (start: number, end: number): Found => ({ start, end, label: form.label, form: order });
    if (offset === START) {
      if (text.startsWith(form.text, at)) return found(at, at + form.text.length);
      const length = form.head === 0 ? 0 : agreeing(text, at, form.text, 0);
      return length > 0 && length >= form.head ? found(at, at + length) : null;
    }
    // Counted character by character: two texts may share a hash.
    const after = agreeing(text, at, form.text, offset);
    let before = 0;
    while (before < offset && before < at && text.charCodeAt(at - before - 1) === form.text.charCodeAt(offset - before - 1)) before += 1;
    const counted = offset + after - Math.max(offset - before, form.own);
    const enough = counted >= form.most || (form.piece > 0 && counted >= form.piece && tells(text.slice(at + after - counted, at + after)));
    return enough ? found(at - before, at + after) : null;
  }

  /** The length of the longest end of `text` that is how a form begins, and not all of it. */
  startAtEnd(text: string): number {
    for (let at = Math.max(0, text.length - this.longest + 1); at < text.length; at += 1) {
      const length = text.length - at;
      for (const form of this.byStart.get(text.charCodeAt(at)) ?? []) {
        if (length >= form.waits && length < form.text.length && agreeing(text, at, form.text, 0) === length) return length;
      }
    }
    return 0;
  }
}

/** How many characters `text` from `at` on has in common with `form` from `offset` on. */
function agreeing(text: string, at: number, form: string, offset: number): number {
  const most = Math.min(text.length - at, form.length - offset);
  let length = 0;
  while (length < most && text.charCodeAt(at + length) === form.charCodeAt(offset + length)) length += 1;
  return length;
}
