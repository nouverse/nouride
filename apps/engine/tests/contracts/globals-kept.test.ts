/**
 * `tests/globals-kept.ts`, the suite's preload: a test file that leaves `globalThis` other than it found it fails.
 *
 * Run here over stand-in test files in a folder of their own, each one a way a file leaves `globalThis` or does not:
 * a DOM set and never taken back (twenty-four of the dashboard's files did), one of Bun's own deleted (its mount
 * harness did, to 141 files), a stub left in place, and the two that must pass: a file that puts back what it took,
 * and a name a library keeps for itself.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { globalsLeft } from "../globals-kept.ts";

const ROOT = join(import.meta.dir, "../../../..");
const PRELOAD = join(import.meta.dir, "../globals-kept.ts");

let folder: string;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "nr-globals-kept-"));
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

/** One stand-in test file, run as the suite runs a file: a scope of its own, this preload before it. */
function run(body: string) {
  writeFileSync(join(folder, "stand-in.test.ts"), `import { afterAll, beforeAll, expect, test } from "bun:test";\nconst g = globalThis as Record<string, unknown>;\n${body}\ntest("its own test passes", () => expect(1).toBe(1));\n`);
  const ran = spawnSync(process.execPath, ["test", "--isolate", "--preload", PRELOAD, "./stand-in.test.ts"], { cwd: folder, encoding: "utf8", timeout: 30_000 });
  return { status: ran.status, said: `${ran.stdout}${ran.stderr}` };
}

describe("a test file that leaves globalThis other than it found it", () => {
  test("fails for a global it set and never took back, named", () => {
    const ran = run(`beforeAll(() => { g.window = { a: "dom" }; g.document = {}; });`);
    expect(ran.status).toBe(1);
    expect(ran.said).toContain("globalThis was not left as it was found (set and not taken back: window, document)");
    // Its own test passed: the file fails for what it left, and says where the way to put it back is.
    expect(ran.said).toContain("1 pass");
    expect(ran.said).toContain("borrowed-globals.ts");
  });

  test("fails for one of Bun's own it deleted, as a harness that deletes whatever it set does", () => {
    const ran = run(`beforeAll(() => { g.navigator = { userAgent: "a dom's" }; });\nafterAll(() => { delete g.navigator; });`);
    expect(ran.status).toBe(1);
    expect(ran.said).toContain("removed, though they were there before: navigator");
  });

  test("fails for a stub left where Bun's own was", () => {
    const ran = run(`beforeAll(() => { g.fetch = async () => new Response("{}"); });`);
    expect(ran.status).toBe(1);
    expect(ran.said).toContain("changed and not put back: fetch");
  });

  test("passes where the file puts back what was there and removes what was not", () => {
    const ran = run(`let fetched: unknown;\nbeforeAll(() => { fetched = g.fetch; g.fetch = async () => new Response("{}"); g.window = {}; });\nafterAll(() => { g.fetch = fetched; delete g.window; });`);
    expect({ status: ran.status, left: ran.said.includes("not left as it was found") }).toEqual({ status: 0, left: false });
  });

  test("passes for a name a library keeps for itself: nothing a test set, and nothing it can take back", () => {
    const ran = run(`beforeAll(() => { g.__zod_globalRegistry = {}; g.Prism = {}; });`);
    expect({ status: ran.status, left: ran.said.includes("not left as it was found") }).toEqual({ status: 0, left: false });
  });
});

describe("what differs between two readings", () => {
  const reading = (values: Record<string, PropertyDescriptor>) => new Map(Object.entries(values));
  const value = (of: unknown): PropertyDescriptor => ({ value: of, writable: true, configurable: true, enumerable: true });

  test("nothing, where every name is there as it was: a NaN is itself", () => {
    const same = { fetch: value(fetch), NaN: value(Number.NaN) };
    expect(globalsLeft(reading(same), reading({ ...same }))).toEqual([]);
  });

  test("a getter swapped for another is a change, as a value is", () => {
    const first = () => 1;
    const second = () => 1;
    expect(globalsLeft(reading({ navigator: { get: first, configurable: true } }), reading({ navigator: { get: second, configurable: true } }))).toEqual(["changed and not put back: navigator"]);
  });

  test("the WebSocket the daemon itself puts in place for a process is not a file's to put back; a test's own stub of it is", () => {
    class Native {}
    class ProxiedWebSocket extends Native {}
    class Stub extends Native {}
    const before = reading({ WebSocket: value(Native) });
    expect(globalsLeft(before, reading({ WebSocket: value(ProxiedWebSocket) }))).toEqual([]);
    expect(globalsLeft(before, reading({ WebSocket: value(Stub) }))).toEqual(["changed and not put back: WebSocket"]);
    // By that name on that global only: the same class left anywhere else is a change.
    expect(globalsLeft(reading({ fetch: value(Native) }), reading({ fetch: value(ProxiedWebSocket) }))).toEqual(["changed and not put back: fetch"]);
  });

  test("each kind is said apart, a library's own name left out of what was set", () => {
    const before = reading({ fetch: value(1), Event: value(2) });
    const now = reading({ fetch: value(3), window: value({}), __TSR_ROUTER__: value({}), injected: value({}) });
    expect(globalsLeft(before, now)).toEqual(["set and not taken back: window", "changed and not put back: fetch", "removed, though they were there before: Event"]);
  });
});

describe("where the check is", () => {
  test("in what every `bun test` loads first, and the suite gives each file a scope of its own", () => {
    expect(readFileSync(join(ROOT, "bunfig.toml"), "utf8")).toMatch(/^preload = \[.*"\.\/apps\/engine\/tests\/globals-kept\.ts".*\]$/m);
    const scripts = (JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { scripts: Record<string, string> }).scripts;
    expect(scripts.test).toContain("bun test --isolate ");
  });
});
