/**
 * `dom-classes-kept.ts`: a file that leaves a class of the DOM's other than it found it is named with what it left.
 *
 * The cases are the ways the dashboard's files left one: a function said on `Element` and never taken back, one "put
 * back" by assigning the inherited function, and a getter set with `defineProperty`.
 */

import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Window } from "happy-dom";
import { borrowedGlobals, onClass } from "./borrowed-globals.ts";
import { classesLeft, domClasses } from "./dom-classes-kept.ts";

const left = (names: string) => [`changed on a class of the DOM's and not put back: ${names}`];

test("nothing, where nothing was changed: two windows of a run have the same classes", () => {
  const before = domClasses();
  expect(before.size).toBeGreaterThan(100);
  expect(before.has(new Window().Element.prototype)).toBe(true);
  expect(classesLeft(before)).toEqual([]);
});

test("a function, a getter and a name put back by assigning it, each named by its class", () => {
  const { HTMLElement } = new Window();
  const lent = borrowedGlobals();
  const before = domClasses();
  // What the element says for itself, and what it has from `Element`: the second is not its own until it is assigned.
  const real = HTMLElement.prototype.getBoundingClientRect;
  lent.stub(HTMLElement.prototype, { getBoundingClientRect: () => ({}), get offsetHeight() { return 7; } });
  expect(classesLeft(before)).toEqual(left("HTMLElement.offsetHeight, HTMLElement.getBoundingClientRect"));
  HTMLElement.prototype.getBoundingClientRect = real;
  expect(classesLeft(before)).toEqual(left("HTMLElement.offsetHeight, HTMLElement.getBoundingClientRect"));
  lent.giveBack();
  expect(classesLeft(before)).toEqual([]);
});

test("a stub answers for the elements of every window until it is given back", () => {
  const own = Object.hasOwn(new Window().HTMLElement.prototype, "scrollIntoView");
  const seen: string[] = [];
  const restore = onClass(new Window().HTMLElement.prototype, { scrollIntoView() { seen.push(this.id); } });
  const window = new Window();
  const main = window.document.createElement("main");
  main.id = "of-another-window";
  (main as unknown as HTMLElement).scrollIntoView();
  restore();
  expect(seen).toEqual(["of-another-window"]);
  expect(Object.hasOwn(window.HTMLElement.prototype, "scrollIntoView")).toBe(own);
});

test("a test file that leaves one changed fails, though its own tests pass; one that gives it back does not", () => {
  const folder = mkdtempSync(join(tmpdir(), "nr-dom-classes-"));
  const run = (after: string) => {
    writeFileSync(
      join(folder, "stand-in.test.ts"),
      `import { afterAll, expect, test } from "bun:test";
import { Window } from ${JSON.stringify(createRequire(import.meta.url).resolve("happy-dom"))};
import { onClass } from ${JSON.stringify(join(import.meta.dir, "borrowed-globals.ts"))};
const restore = onClass(new Window().Element.prototype, { getBoundingClientRect: () => ({ width: 200 }) });
afterAll(() => ${after});
test("its own test passes", () => expect(1).toBe(1));
`,
    );
    const ran = spawnSync(process.execPath, ["test", "--isolate", "--preload", join(import.meta.dir, "../../engine/tests/globals-kept.ts"), "./stand-in.test.ts"], { cwd: folder, encoding: "utf8", timeout: 30_000 });
    return { status: ran.status, said: `${ran.stdout}${ran.stderr}` };
  };
  try {
    const kept = run("{}");
    expect(kept.status).toBe(1);
    expect(kept.said).toContain("1 pass");
    expect(kept.said).toContain("changed on a class of the DOM's and not put back: Element.getBoundingClientRect");
    expect(run("restore()").status).toBe(0);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
