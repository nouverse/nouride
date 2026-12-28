/**
 * A test file's own globals: put on `globalThis` for its run and taken back, exactly, when it ends.
 *
 * A dashboard test needs a DOM where Bun has none, so `window`, `document` and the rest go on `globalThis` before
 * anything renders. They are the process's, not the file's. In the suite each file has a scope of its own
 * (`bun test --isolate`); two files handed to `bun test` by hand do not, and what one leaves the next finds. Two kinds
 * of mess were left: files that never took their DOM back, and the mount harness, which took back too much by
 * deleting what it had set, the `navigator`, `Event` and `CustomEvent` that are Bun's own among it. So what was there
 * before is put back as it was, and only what was not there is removed. The suite's preload (`apps/engine/tests/globals-kept.ts`) holds every file to it.
 *
 * The classes of happy-dom are the process's too (`dom-classes-kept.ts`): what a file says on one of them is given back
 * the same way (`stub`, and `onClass` for one test).
 */

import { afterAll, beforeAll } from "bun:test";
import { alsoKept } from "../../engine/tests/also-kept.ts";
import { classesLeft, domClasses } from "./dom-classes-kept.ts";
import { sleep } from "./wait.ts";

/** The classes of the DOM as a file that uses this found them: it is held to leaving them so. */
const asFound = domClasses();
alsoKept(() => classesLeft(asFound));

export interface Borrowed {
  /** Each of `keys` of `from`, or every key it has where none is named, on `globalThis` until `giveBack`. */
  borrow(from: object, keys?: readonly string[]): void;
  /** What `stubs` holds, a getter as a getter, on a class of the DOM's by its prototype until `giveBack`. */
  stub(prototype: object, stubs: object & ThisType<HTMLElement>): void;
  /** Everything borrowed put back as it was before it was first borrowed; what was not there, removed. */
  giveBack(): void;
}

/**
 * What stands under each name lent, by whom, with what was there first at the bottom. A page's harness and a file's
 * own helper lend the same name and give it back in the order they registered their hooks in, not in the reverse:
 * each putting back what it had found left the first one's in place for good.
 */
const layers = new Map<object, Map<string, { by: object | null; is: PropertyDescriptor | undefined }[]>>();

function put(on: object, key: string, is: PropertyDescriptor | undefined): void {
  if (is) Object.defineProperty(on, key, is);
  else delete (on as Record<string, unknown>)[key];
}

export function borrowedGlobals(): Borrowed {
  const me = {};
  const lend = (on: object, key: string, set: () => void) => {
    const names = layers.get(on) ?? new Map();
    layers.set(on, names);
    const stack = names.get(key) ?? [{ by: null, is: Object.getOwnPropertyDescriptor(on, key) }];
    names.set(key, stack);
    set();
    const is = Object.getOwnPropertyDescriptor(on, key);
    const mine = stack.find((layer: { by: object | null }) => layer.by === me);
    if (mine) mine.is = is;
    else stack.push({ by: me, is });
  };
  const lendGlobal = (key: string, value: unknown) => lend(globalThis, key, () => ((globalThis as unknown as Record<string, unknown>)[key] = value));
  return {
    borrow(from, keys = Object.keys(from)) {
      for (const key of keys) lendGlobal(key, (from as Record<string, unknown>)[key]);
      // The router calls it as it shows a page, and happy-dom's window has none: an error in the output for every page
      // shown, laid at no test's door.
      if (keys.includes("window")) lendGlobal("scrollTo", () => {});
    },
    stub(prototype, stubs) {
      for (const [key, is] of Object.entries(Object.getOwnPropertyDescriptors(stubs))) lend(prototype, key, () => Object.defineProperty(prototype, key, { ...is, configurable: true }));
    },
    giveBack() {
      for (const [on, names] of layers) {
        for (const [key, stack] of names) {
          const at = stack.findIndex((layer) => layer.by === me);
          if (at < 0) continue;
          const onTop = at === stack.length - 1;
          stack.splice(at, 1);
          if (onTop) put(on, key, stack.at(-1)!.is);
          if (stack.length === 1) names.delete(key);
        }
      }
    },
  };
}

/** `stubs` on a class of the DOM's, for one test: until what this answers is called. */
export function onClass(prototype: object, stubs: object & ThisType<HTMLElement>): () => void {
  const lent = borrowedGlobals();
  lent.stub(prototype, stubs);
  return () => lent.giveBack();
}

/** What a page puts on the clipboard, in order, until `lent` gives it back; not `works`: a browser that takes nothing. */
export function clipboardOf(lent: Borrowed, page: object & { navigator: object }, works = true): string[] {
  const copied: string[] = [];
  const writeText = async (text: string) => {
    if (!works) throw new Error("not allowed");
    copied.push(text);
  };
  lent.stub(page.navigator, { get clipboard() { return { writeText }; } });
  lent.stub(page, { get isSecureContext() { return true; } });
  return copied;
}

/**
 * React's work scheduled by an unmount, let through before the DOM goes: its callback reads `window.event`, and with
 * the globals taken away under it that was a `ReferenceError: window is not defined` between tests, laid at no test's
 * door.
 */
export const rendersSettled = (): Promise<void> => sleep(50);

/**
 * The query library is told to ask, each time, whether there is a window, where it decided once.
 *
 * It reads `typeof window` when it is first loaded and keeps the answer: on a server it sets no interval, no stale
 * timer, and keeps what it fetched for good. In one scope a file with no DOM that loaded the library first made every
 * page mounted after it a server's, for the rest of the run: a page that asks again every two seconds never asked
 * again, however long it was waited for. Which file loads first follows the directory's own order, which differs from
 * one machine to the next, so a test failed on Linux runners and never on a Mac, and read as a slow timer.
 */
export async function asABrowser(): Promise<void> {
  const { environmentManager } = await import("@tanstack/react-query");
  environmentManager.setIsServer(() => typeof (globalThis as { window?: unknown }).window === "undefined");
}

/**
 * For the top of a test file with a DOM of its own: `borrow` for its hooks and tests, the taking back registered as
 * the file's own `afterAll`, and the query library a browser's for as long as there is a window.
 */
export function useBorrowedGlobals(): Borrowed["borrow"] {
  const globals = borrowedGlobals();
  beforeAll(asABrowser);
  afterAll(async () => {
    await rendersSettled();
    globals.giveBack();
  });
  return globals.borrow;
}
