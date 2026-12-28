/**
 * Where in a text any of many forms (`mask-forms.ts`) stands, in one pass over the text.
 *
 * An install knows some tens of credentials, each has a dozen forms, and any piece of a form may be what is there: looked
 * for one by one, that is a pass for each. So windows of a few characters of every form are kept under their hash, the
 * hash of the text's last few characters is rolled along it, and only where the two meet are the characters compared,
 * outwards from there as far as they agree.
 *
 * Anybody who may write to an agent can have thousands of values held, as much alike as they please, and a text made of
 * them looked through. So nothing that is alike is gone through one by one: forms that begin the same are one
 * (`mask-alike.ts`), of the windows that would do one that few forms have is kept, and a form that lies on the text in
 * one way is compared with it once.
 */

import { Alike, agreeing } from "./mask-alike.ts";
import { type Form, tells } from "./mask-forms.ts";

/** The characters of a window. Every form has as many, and every piece that is enough. */
const WINDOW = 6;

/** What a hash is multiplied by: a number of this process's own, so that nobody can write values whose hashes meet. */
const BASE = 2 * Math.floor(Math.random() * 2 ** 31) + 1;
/** What a character is worth in the hash when it leaves it. */
const LEAVING = Array.from({ length: WINDOW }).reduce<number>((product) => Math.imul(product, BASE), 1);

/**
 * How far before a place a form that goes on past it is looked for: the longest piece that is enough, less one, and a
 * little. A stream keeps as many of the characters it has let go.
 */
export const BACK = 64;

/** The same window more often than this in what is looked for tells nothing: a value with a long line of `=` in it. */
const MOST_ALIKE = 16;
/** One that has no more than this is as good as any. */
const FEW_ALIKE = 3;
/** There is one at every so many characters at least, however many are enough: a stream sees early what may become a piece. */
const OFTEN = 17;

/** How many comparisons are remembered before they are let go of together. */
const MOST_COMPARED = 50_000;

/**
 * What an entry says: its window's hash, the next entry of its bucket, what it is of, where in that it stands, and how
 * many of its hash there are with it.
 */
const [HASH, NEXT, OF, OFFSET, ALIKE, ENTRY] = [0, 1, 2, 3, 4, 5];

/** The offset of an entry that stands for how the forms of an `Alike` begin. */
const START = -1;

export interface Found {
  start: number;
  end: number;
  label: string;
  /** Which form it is, in the order they were given. */
  form: number;
}

/** What stands in a text, and where a piece begins that is not enough yet and goes on at its end: its length where none does. */
export interface Seen {
  found: Found[];
  goesOn: number;
}

export class FormIndex {
  private readonly forms: Form[] = [];
  /** By how they begin. */
  private readonly starts: Alike[] = [];
  /** Each bucket's newest entry, by its place in `entries`, whose first one is of nothing. */
  private buckets = new Int32Array(256);
  private entries = new Int32Array(256 * ENTRY);
  private used = ENTRY;
  private longest = 0;

  /** More of them, each given after all before it. Whoever holds this index looks for them too from here on. */
  add(forms: readonly Form[]): void {
    for (const form of forms) {
      const order = this.forms.push(form) - 1;
      this.longest = Math.max(this.longest, form.text.length);
      this.putStart(form, order);
      if (form.most > 0) this.putWindows(form, order);
    }
  }

  private bucketOf(hash: number): number {
    return Math.imul(hash ^ (hash >>> 15), 0x9e3779b1) >>> (Math.clz32(this.buckets.length) + 1);
  }

  private put(hash: number, of: number, offset: number, alike: number): void {
    if (this.used === this.entries.length) this.grow();
    this.entries[this.used + HASH] = hash;
    this.entries[this.used + OF] = of;
    this.entries[this.used + OFFSET] = offset;
    this.entries[this.used + ALIKE] = alike;
    this.link(this.used);
    this.used += ENTRY;
  }

  private link(entry: number): void {
    const bucket = this.bucketOf(this.entries[entry + HASH]!);
    this.entries[entry + NEXT] = this.buckets[bucket]!;
    this.buckets[bucket] = entry;
  }

  /** Room for as many again, and as many buckets as there is room for entries. */
  private grow(): void {
    const entries = new Int32Array(this.entries.length * 2);
    entries.set(this.entries);
    this.entries = entries;
    this.buckets = new Int32Array(this.buckets.length * 2);
    for (let entry = ENTRY; entry < this.used; entry += ENTRY) this.link(entry);
  }

  private putStart(form: Form, order: number): void {
    const hash = hashAt(form.text, 0);
    for (let entry = this.newest(hash); entry !== 0; entry = this.nextOf(entry, hash)) {
      const alike = this.entries[entry + OFFSET] === START ? this.starts[this.entries[entry + OF]!]! : null;
      if (alike?.head === form.head) return alike.add(form, order);
    }
    this.put(hash, this.starts.push(new Alike(form, order)) - 1, START, 0);
  }

  /** One window in every piece that is enough: of those that would do the last, or one that fewer forms have. */
  private putWindows({ text, own, piece, most }: Form, order: number): void {
    const every = Math.min((piece || most) - WINDOW + 1, OFTEN);
    // `from`: where the first piece begins that has none yet. `next`: all before it were too much alike.
    for (let from = own, next = own; from + every + WINDOW - 1 <= text.length; ) {
      let chosen = -1;
      let hash = 0;
      let fewest = MOST_ALIKE;
      for (let offset = from + every - 1; offset >= next && fewest > FEW_ALIKE; offset -= 1) {
        const one = hashAt(text, offset);
        const alike = this.alike(one);
        if (alike < fewest) [chosen, hash, fewest] = [offset, one, alike];
      }
      if (chosen !== -1) this.put(hash, order, chosen, fewest + 1);
      [from, next] = chosen === -1 ? [from + 1, from + every] : [chosen + 1, chosen + 1];
    }
  }

  /** The newest entry of a hash, and the next older one. */
  private newest(hash: number): number {
    const entry = this.buckets[this.bucketOf(hash)]!;
    return entry === 0 || this.entries[entry + HASH] === hash ? entry : this.nextOf(entry, hash);
  }
  private nextOf(entry: number, hash: number): number {
    let next = this.entries[entry + NEXT]!;
    while (next !== 0 && this.entries[next + HASH] !== hash) next = this.entries[next + NEXT]!;
    return next;
  }

  /** How many windows of this hash there are, but for those that begin a form: the newest of them says. */
  private alike(hash: number): number {
    let entry = this.newest(hash);
    while (entry !== 0 && this.entries[entry + OFFSET] === START) entry = this.nextOf(entry, hash);
    return entry === 0 ? 0 : this.entries[entry + ALIKE]!;
  }

  /** Every place in `text` that ends after `from`: by where it begins, then the longest first, then the form given first. */
  find(text: string, from: number): Seen {
    const found: Found[] = [];
    let goesOn = text.length;
    /** By form and by where it would begin in the text: up to where the two were compared. */
    const compared = new Map<number, number>();
    let at = Math.max(0, from - BACK);
    let hash = hashAt(text, at);
    /** A stretch that is known: where it was found, and where it ends. */
    let [since, until] = [0, 0];
    while (at + WINDOW <= text.length) {
      for (let entry = this.newest(hash); entry !== 0; entry = this.nextOf(entry, hash)) {
        const of = this.entries[entry + OF]!;
        const offset = this.entries[entry + OFFSET]!;
        const one = offset === START ? this.begun(text, at, this.starts[of]!) : this.around(text, at, of, offset, compared);
        if (typeof one === "number") goesOn = Math.min(goesOn, one);
        if (one === null || typeof one === "number" || one.end <= from) continue;
        found.push(one);
        if (at >= until) since = at;
        until = Math.max(until, one.end);
      }
      at += 1;
      // What begins before such a stretch has a window within its first places, and what goes on after it near its end.
      if (at >= since + OFTEN && at < until - BACK) hash = hashAt(text, (at = until - BACK));
      else hash = rolled(hash, text.charCodeAt(at - 1), text.charCodeAt(at + WINDOW - 1));
    }
    return { found: found.sort((a, b) => a.start - b.start || b.end - a.end || a.form - b.form), goesOn };
  }

  private begun(text: string, at: number, alike: Alike): Found | null {
    const one = alike.longest(text, at);
    return one && { start: at, end: at + one.length, label: this.forms[one.order]!.label, form: one.order };
  }

  /**
   * A form as far as `text` agrees with it around the window at `at`, where that is enough of it. Where it is not and the
   * text ends in the middle of the form, only where it begins: what comes next may make it enough.
   */
  private around(text: string, at: number, order: number, offset: number, compared: Map<number, number>): Found | number | null {
    const form = this.forms[order]!;
    const lies = order * 2 ** 31 + at - offset + form.text.length;
    if (compared.get(lies)! > at) return null;
    // Counted character by character: two texts may share a hash.
    const after = agreeing(text, at, form.text, offset);
    if (compared.size === MOST_COMPARED) compared.clear();
    compared.set(lies, at + after);
    let before = 0;
    while (before < offset && before < at && text.charCodeAt(at - before - 1) === form.text.charCodeAt(offset - before - 1)) before += 1;
    const counted = offset + after - Math.max(offset - before, form.own);
    const enough = counted >= form.most || (form.piece > 0 && counted >= form.piece && tells(text.slice(at + after - counted, at + after)));
    if (enough) return { start: at - before, end: at + after, label: form.label, form: order };
    return at + after === text.length && offset + after < form.text.length ? at - before : null;
  }

  /** The length of the longest end of `text` that is how a form begins, and not all of it. `found`: what `find` found in it. */
  startAtEnd(text: string, found: readonly Found[]): number {
    let at = Math.max(0, text.length - this.longest + 1);
    let hash = hashAt(text, at);
    for (let around = 0; at + WINDOW <= text.length; at += 1) {
      while (around < found.length && found[around]!.end - BACK <= at) around += 1;
      const one = found[around];
      // In a stretch that is known and over, one letter ten thousand times over, each place would be compared to its end.
      if (one && one.start < at && one.end < text.length) hash = hashAt(text, (at = one.end - BACK));
      for (let entry = this.newest(hash); entry !== 0; entry = this.nextOf(entry, hash)) {
        if (this.entries[entry + OFFSET] === START && this.starts[this.entries[entry + OF]!]!.goOn(text, at)) return text.length - at;
      }
      hash = rolled(hash, text.charCodeAt(at), text.charCodeAt(at + WINDOW));
    }
    for (; at < text.length; at += 1) {
      const end = text.slice(at);
      if (this.starts.some(({ begins, waits }) => end.length >= waits && begins.startsWith(end))) return end.length;
    }
    return 0;
  }
}

function hashAt(text: string, at: number): number {
  let hash = 0;
  for (let one = at; one < at + WINDOW; one += 1) hash = (Math.imul(hash, BASE) + text.charCodeAt(one)) | 0;
  return hash;
}

/** The hash of the window one further on: `left` goes out of it and `came` is its last. */
const rolled = (hash: number, left: number, came: number): number => (Math.imul(hash, BASE) + came - Math.imul(LEAVING, left)) | 0;
