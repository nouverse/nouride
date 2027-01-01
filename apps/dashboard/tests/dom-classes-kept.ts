/**
 * Every test file leaves the DOM's classes as it found them, as it leaves `globalThis` (`apps/engine/tests/globals-kept.ts`).
 *
 * happy-dom's `Element` is one class for every window of a process. What a file says there for a page of its own, where
 * an element stands or what a canvas draws, is said of every page mounted after it: one file's rectangles left each
 * later page two hundred pixels wide and drawn as a phone's, and tests in four other files failed in that order of
 * files and passed alone. A name put back by assigning it is left too: an inherited function made `HTMLElement`'s own
 * hides what the next file says of `Element`. `borrowed-globals.ts` gives both back exactly (`stub`, `onClass`).
 */

import { Window } from "happy-dom";

type Own = ReadonlyMap<string, PropertyDescriptor>;
export type DomClasses = ReadonlyMap<object, Own>;

const own = (prototype: object): Own => new Map(Object.entries(Object.getOwnPropertyDescriptors(prototype)));

/** The prototypes behind one window's classes and what those extend, each with its own names as they are now. */
export function domClasses(window: object = new Window()): DomClasses {
  const found = new Map<object, Own>();
  for (const name of Object.getOwnPropertyNames(window)) {
    const value = (window as Record<string, unknown>)[name];
    // Bun's own are on the window too (`Array`, `Promise`): no file changes those for a page.
    if (typeof value !== "function" || value === (globalThis as Record<string, unknown>)[name]) continue;
    for (let at = value.prototype as object | null; at && at !== Object.prototype && !found.has(at); at = Object.getPrototypeOf(at) as object | null) found.set(at, own(at));
  }
  return found;
}

/** What is not as it was in `before`, in a person's words; empty when a file left each class as it found it. */
export function classesLeft(before: DomClasses): string[] {
  const left: string[] = [];
  for (const [prototype, was] of before) {
    const is = own(prototype);
    for (const name of new Set([...was.keys(), ...is.keys()])) {
      const [then, now] = [was.get(name), is.get(name)];
      if (!Object.is(then?.value, now?.value) || then?.get !== now?.get || then?.set !== now?.set) left.push(`${prototype.constructor.name}.${name}`);
    }
  }
  return left.length > 0 ? [`changed on a class of the DOM's and not put back: ${left.join(", ")}`] : [];
}
