/**
 * `borrowed-globals.ts`: what a test file puts on `globalThis` for its run, and its taking back.
 *
 * The taking back is the point, and the two ways it went wrong before are the cases: a name that was not there is
 * removed (files that set a DOM left it), and a name that was there is put back as it was, not deleted (the mount
 * harness deleted Bun's own `navigator`, `Event` and `CustomEvent` with the DOM's).
 */

import { describe, expect, test } from "bun:test";
import { borrowedGlobals } from "./borrowed-globals.ts";

const g = globalThis as unknown as Record<string, unknown>;

describe("globals borrowed for a test file's run", () => {
  test("are on globalThis until given back: what was not there is removed, what was there is as it was", () => {
    const own = Object.getOwnPropertyDescriptor(globalThis, "navigator");
    expect(own).toBeDefined();
    expect("a-dom-only-name" in g).toBe(false);

    const globals = borrowedGlobals();
    const dom = { navigator: { userAgent: "a dom's" }, "a-dom-only-name": 1, unasked: 2 };
    globals.borrow(dom, ["navigator", "a-dom-only-name"]);
    expect([g.navigator, g["a-dom-only-name"]]).toEqual([dom.navigator, 1]);
    // Only the names asked for.
    expect("unasked" in g).toBe(false);

    globals.giveBack();
    expect("a-dom-only-name" in g).toBe(false);
    // Bun's own again, the same one, and still there to be read: deleting it took it from every file after.
    expect(Object.getOwnPropertyDescriptor(globalThis, "navigator")).toEqual(own);
    expect(typeof (g.navigator as { userAgent: string }).userAgent).toBe("string");
  });

  test("every key of what is lent, where none is named", () => {
    const globals = borrowedGlobals();
    globals.borrow({ "lent-one": 1, "lent-two": 2 });
    expect([g["lent-one"], g["lent-two"]]).toEqual([1, 2]);
    globals.giveBack();
    expect(["lent-one" in g, "lent-two" in g]).toEqual([false, false]);
  });

  test("a name borrowed twice goes back to what it was before the first", () => {
    // A case that sets an observer for each mount: the second must not take the first's for what was there.
    const fetched = g.fetch;
    const globals = borrowedGlobals();
    globals.borrow({ fetch: "the first stub", "set-twice": "first" });
    globals.borrow({ fetch: "the second stub", "set-twice": "second" });
    expect([g.fetch, g["set-twice"]]).toEqual(["the second stub", "second"]);
    globals.giveBack();
    expect(g.fetch).toBe(fetched);
    expect("set-twice" in g).toBe(false);
  });

  test("given back, it can lend again: a harness two files share starts over for the second", () => {
    const globals = borrowedGlobals();
    globals.borrow({ "lent-again": "to the first file" });
    globals.giveBack();
    // Between the two, the name became somebody else's: that, not what the first file found, is what the second leaves.
    g["lent-again"] = "another's, set in between";
    globals.borrow({ "lent-again": "to the second" });
    expect(g["lent-again"]).toBe("to the second");
    globals.giveBack();
    expect(g["lent-again"]).toBe("another's, set in between");
    delete g["lent-again"];
  });

  // The mount harness registers its hooks before a file's own helper, so it gives back first: the helper then put back
  // what it had found, which was the harness's.
  test("a name two of them lent is as it was once both gave it back, whichever did first", () => {
    for (const order of [[0, 1], [1, 0]] as const) {
      const both = [borrowedGlobals(), borrowedGlobals()] as const;
      both[0].borrow({ "lent-twice": "the harness's" });
      both[1].borrow({ "lent-twice": "the file's" });
      expect(g["lent-twice"]).toBe("the file's");
      both[order[0]].giveBack();
      // The one still lending has its own there.
      expect(g["lent-twice"]).toBe(order[0] === 0 ? "the file's" : "the harness's");
      both[order[1]].giveBack();
      expect("lent-twice" in g).toBe(false);
    }
  });

  test("with a window comes the scrollTo a router calls, which goes with it", () => {
    const own = "scrollTo" in g;
    const globals = borrowedGlobals();
    globals.borrow({ window: {} });
    expect(typeof g.scrollTo).toBe("function");
    globals.giveBack();
    expect("scrollTo" in g).toBe(own);
  });
});
