/**
 * Every test file leaves `globalThis` as it found it.
 *
 * A test that needs a DOM, a stubbed `fetch` or a fake `EventSource` puts it on `globalThis`, which is the process's
 * and not the file's. The suite gives each file a scope of its own (`bun test --isolate`); a folder run by hand has
 * one scope, and there what a file leaves the next one finds. Twenty-four of the dashboard's files never took their
 * DOM back, and its mount harness, in 141 files, deleted what it had set: Bun's own `navigator`, `Event` and
 * `CustomEvent` among it. `bunfig.toml` preloads this, so the check is every file's without one of them asking for it:
 * with a scope each it runs as a file ends, under that file's name; in one scope it runs as the run ends.
 *
 * What may be left is a name a library keeps on `globalThis` for itself from its first use on: no test set it, and
 * none can take it back.
 */

import { afterAll } from "bun:test";
import { othersLeft } from "./also-kept.ts";

/** A library's own by name: prismjs. */
const LIBRARY_NAMES: ReadonlySet<string> = new Set(["Prism"]);
/** Or by the two underscores such a name starts with: zod's, seroval's, the router's, tslib's helpers. */
const aLibrarysOwn = (name: string): boolean => name.startsWith("__") || LIBRARY_NAMES.has(name);

/**
 * Or the daemon's own doing, for the life of a process: the global `WebSocket`, replaced once by the class that
 * follows a proxy when a Discord connection is made (`proxyWebSockets`, `packages/runtime/src/proxy.ts`). A test that
 * makes such a connection cannot put it back, and a stub of a test's own is not that class.
 */
const theDaemonsOwn = (name: string, is: PropertyDescriptor | undefined): boolean => name === "WebSocket" && (is?.value as { name?: string } | undefined)?.name === "ProxiedWebSocket";

type Described = ReadonlyMap<string, PropertyDescriptor | undefined>;

const described = (): Described => new Map(Object.getOwnPropertyNames(globalThis).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));

/** What differs between two readings of `globalThis`, in a person's words; empty when a file left it as it was. */
export function globalsLeft(before: Described, now: Described): string[] {
  const set: string[] = [];
  const changed: string[] = [];
  for (const [name, is] of now) {
    const was = before.get(name);
    if (!before.has(name)) {
      if (!aLibrarysOwn(name)) set.push(name);
    } else if ((!Object.is(was?.value, is?.value) || was?.get !== is?.get || was?.set !== is?.set) && !theDaemonsOwn(name, is)) changed.push(name);
  }
  const removed = [...before.keys()].filter((name) => !now.has(name));
  return [
    ...(set.length > 0 ? [`set and not taken back: ${set.join(", ")}`] : []),
    ...(changed.length > 0 ? [`changed and not put back: ${changed.join(", ")}`] : []),
    ...(removed.length > 0 ? [`removed, though they were there before: ${removed.join(", ")}`] : []),
  ];
}

const before = described();

afterAll(() => {
  const left = [...globalsLeft(before, described()), ...othersLeft()];
  if (left.length === 0) return;
  throw new Error(
    `globalThis was not left as it was found (${left.join("; ")}). It is the process's, not this file's: put back what was there and remove only what was not ` +
      "(`apps/dashboard/tests/borrowed-globals.ts` does both). Where files share a scope, `bun test --isolate` says which file.",
  );
});
