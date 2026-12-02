/**
 * A test file's own globals: put on `globalThis` for its run and taken back, exactly, when it ends.
 *
 * A dashboard test needs a DOM where Bun has none, so `window`, `document` and the rest go on `globalThis` before
 * anything renders. They are the process's, not the file's. In the suite each file has a scope of its own
 * (`bun test --isolate`); two files handed to `bun test` by hand do not, and what one leaves the next finds. Two kinds
 * of mess were left: files that never took their DOM back, and the mount harness, which took back too much by
 * deleting what it had set, the `navigator`, `Event` and `CustomEvent` that are Bun's own among it. So what was there
 * before is put back as it was, and only what was not there is removed. The suite's preload (`apps/engine/tests/globals-kept.ts`) holds every file to it.
 */

import { afterAll } from "bun:test";
import { sleep } from "./wait.ts";

export interface Borrowed {
  /** Each of `keys` of `from`, or every key it has where none is named, on `globalThis` until `giveBack`. */
  borrow(from: object, keys?: readonly string[]): void;
  /** Everything borrowed put back as it was before it was first borrowed; what was not there, removed. */
  giveBack(): void;
}

export function borrowedGlobals(): Borrowed {
  const before = new Map<string, PropertyDescriptor | undefined>();
  const target = globalThis as unknown as Record<string, unknown>;
  return {
    borrow(from, keys = Object.keys(from)) {
      for (const key of keys) {
        if (!before.has(key)) before.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
        target[key] = (from as Record<string, unknown>)[key];
      }
    },
    giveBack() {
      for (const [key, was] of before) {
        if (was) Object.defineProperty(globalThis, key, was);
        else delete target[key];
      }
      before.clear();
    },
  };
}

/**
 * React's work scheduled by an unmount, let through before the DOM goes: its callback reads `window.event`, and with
 * the globals taken away under it that was a `ReferenceError: window is not defined` between tests, laid at no test's
 * door.
 */
export const rendersSettled = (): Promise<void> => sleep(50);

/** For a test file's top: `borrow` for its hooks and tests, the taking back registered as the file's own `afterAll`. */
export function useBorrowedGlobals(): Borrowed["borrow"] {
  const globals = borrowedGlobals();
  afterAll(async () => {
    await rendersSettled();
    globals.giveBack();
  });
  return globals.borrow;
}
