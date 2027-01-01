/**
 * Forms (`mask-forms.ts`) that begin the same, and which of them a text agrees with furthest from a place on.
 *
 * What they have in common is kept once, and after it each way they go on. So a text is compared with one of them,
 * however many there are.
 */

import type { Form } from "./mask-forms.ts";

/** What forms have in common, or the rest of the only one, and how they go on after it. */
interface Stretch {
  text: string;
  /** The first given of all that have it. */
  first: number;
  /** The one that ends with it, or -1. */
  whole: number;
  /** By the next character. */
  next: Map<number, Stretch>;
}

export class Alike {
  /** So many characters from its start are enough for each of them. */
  readonly head: number;
  /** The least any of them waits for (`Form`). */
  waits: number;
  private readonly root: Stretch;

  constructor({ text, head, waits }: Form, order: number) {
    this.head = head;
    this.waits = waits;
    this.root = { text, first: order, whole: order, next: new Map() };
  }

  /** What all of them begin with. */
  get begins(): string {
    return this.root.text;
  }

  /** One more, given after all the others. The same text twice is the one that was given first. */
  add({ text, waits }: Form, order: number): void {
    this.waits = Math.min(this.waits, waits);
    for (let stretch = this.root, at = 0; ; ) {
      const same = agreeing(text, at, stretch.text, 0);
      at += same;
      if (same < stretch.text.length) {
        const rest = { ...stretch, text: stretch.text.slice(same) };
        stretch.text = stretch.text.slice(0, same);
        stretch.whole = -1;
        stretch.next = new Map([[rest.text.charCodeAt(0), rest]]);
      }
      if (at === text.length) {
        if (stretch.whole === -1) stretch.whole = order;
        return;
      }
      const next = stretch.next.get(text.charCodeAt(at));
      if (!next) return void stretch.next.set(text.charCodeAt(at), { text: text.slice(at), first: order, whole: order, next: new Map() });
      stretch = next;
    }
  }

  /** What of `text` from `at` on is one of them, the longest: the whole of it, or its start where that is enough. */
  longest(text: string, at: number): { length: number; order: number } | null {
    let whole: { length: number; order: number } | null = null;
    let stretch: Stretch | undefined = this.root;
    let length = 0;
    let first = 0;
    // Whole stretches, which a machine compares many characters at a time.
    while (stretch && text.startsWith(stretch.text, at + length)) {
      length += stretch.text.length;
      first = stretch.first;
      if (stretch.whole !== -1) whole = { length, order: stretch.whole };
      stretch = stretch.next.get(text.charCodeAt(at + length));
    }
    if (this.head === 0) return whole;
    const more = stretch ? agreeing(text, at + length, stretch.text, 0) : 0;
    return length + more < this.head ? whole : { length: length + more, order: more > 0 ? stretch!.first : first };
  }

  /** Whether one of them begins with all of `text` from `at` on, and goes on after it. */
  goOn(text: string, at: number): boolean {
    let stretch: Stretch | undefined = this.root;
    let from = at;
    while (stretch && text.startsWith(stretch.text, from)) {
      from += stretch.text.length;
      if (from === text.length) return stretch.next.size > 0;
      stretch = stretch.next.get(text.charCodeAt(from));
    }
    return stretch !== undefined && stretch.text.startsWith(text.slice(from));
  }
}

/** How many characters `text` from `at` on has in common with `form` from `from` on. */
export function agreeing(text: string, at: number, form: string, from: number): number {
  const most = Math.min(text.length - at, form.length - from);
  let length = 0;
  while (length < most && text.charCodeAt(at + length) === form.charCodeAt(from + length)) length += 1;
  return length;
}
