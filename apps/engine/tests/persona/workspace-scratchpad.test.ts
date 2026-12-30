/**
 * The scratchpad sweep — the half of the bargain the operator never sees.
 *
 * The exemption in `@nouride/policy` is what lets an agent delete inside `.scratchpad/` without an
 * approval nobody can pre-grant; this is what stops that directory becoming a place files go to live
 * forever instead. If the sweep is wrong, the feature is a disk leak with a friendly name.
 */

import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { chmodSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { privateWorkspace, scratchpadFor, sharedWorkspace, sweepScratchpads } from "@nouride/persona";
import { runAgentCommandsThrough } from "@nouride/runtime";

let root: string;
const NOW = Date.UTC(2026, 7, 25, 12, 0, 0);
const daysAgo = (days: number) => (NOW - days * 24 * 60 * 60_000) / 1000;

/** A file in `agent`'s scratchpad, last touched `days` ago. */
function place(agent: string, name: string, days: number): string {
  const dir = scratchpadFor(privateWorkspace(root, agent));
  mkdirSync(dir, { recursive: true });
  const path = join(dir, name);
  writeFileSync(path, "x");
  utimesSync(path, daysAgo(days), daysAgo(days));
  return path;
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "nouride-scratchpad-"));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("sweepScratchpads", () => {
  test("removes what is older than the window and keeps the rest", async () => {
    const stale = place("nouva", "screen.png", 5);
    const fresh = place("nouva", "report.pdf", 1);

    expect(await sweepScratchpads(root, 3, NOW)).toBe(1);
    expect(existsSync(stale)).toBe(false);
    expect(existsSync(fresh)).toBe(true);
  });

  test("every agent, not just the first one found", async () => {
    place("nouva", "a.png", 9);
    place("nox", "b.png", 9);

    expect(await sweepScratchpads(root, 3, NOW)).toBe(2);
  });

  test("a stale directory goes as a unit", async () => {
    const dir = join(scratchpadFor(privateWorkspace(root, "nouva")), "build");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "out.js"), "x");
    for (const path of [join(dir, "out.js"), dir]) utimesSync(path, daysAgo(9), daysAgo(9));

    expect(await sweepScratchpads(root, 3, NOW)).toBe(1);
    expect(existsSync(dir)).toBe(false);
  });

  /** A folder of nova's, everything in it last touched nine days ago but `changed`. */
  function folder(changed?: string): { dir: string; deep: string } {
    const dir = join(scratchpadFor(privateWorkspace(root, "nova")), "clone");
    mkdirSync(join(dir, "src", "lib"), { recursive: true });
    const deep = join(dir, "src", "lib", "a.ts");
    writeFileSync(deep, "x");
    for (const path of [deep, join(dir, "src", "lib"), join(dir, "src"), dir]) utimesSync(path, daysAgo(9), daysAgo(9));
    if (changed) utimesSync(join(dir, changed), daysAgo(0), daysAgo(0));
    return { dir, deep };
  }

  test("a folder being worked in deeper down stays, though its own time is old", async () => {
    const { deep } = folder("src/lib/a.ts");

    expect(await sweepScratchpads(root, 3, NOW)).toBe(0);
    expect(existsSync(deep)).toBe(true);
  });

  // Root reads a folder whatever its mode says.
  test.skipIf(process.getuid?.() === 0)("a folder that cannot be looked through stays, whole", async () => {
    const { dir, deep } = folder();
    const closed = join(dir, "closed");
    mkdirSync(closed);
    for (const path of [closed, dir]) utimesSync(path, daysAgo(9), daysAgo(9));
    chmodSync(closed, 0o000);
    try {
      expect(await sweepScratchpads(root, 3, NOW)).toBe(0);
      expect(existsSync(deep)).toBe(true);
    } finally {
      chmodSync(closed, 0o755);
    }
  });

  test("0 keeps everything — the off position, not `delete all`", async () => {
    const old = place("nouva", "ancient.png", 400);

    expect(await sweepScratchpads(root, 0, NOW)).toBe(0);
    expect(existsSync(old)).toBe(true);
  });

  test("nothing outside the scratchpad is touched, however old it is", async () => {
    // The private directory is where drafts and handover notes live. A sweep that walked one level
    // higher would delete an agent's work while it was still being written.
    const own = privateWorkspace(root, "nouva");
    mkdirSync(own, { recursive: true });
    const draft = join(own, "NOTES.md");
    writeFileSync(draft, "x");
    utimesSync(draft, daysAgo(400), daysAgo(400));
    // And the scratchpad exists, so the walk definitely reaches this agent.
    place("nouva", "throwaway.png", 400);

    expect(await sweepScratchpads(root, 3, NOW)).toBe(1);
    expect(existsSync(draft)).toBe(true);
  });

  test("each agent's entries are removed as that agent — where it is its own user, they are its files", async () => {
    // A stand-in for the helper's client: it says whose command it runs, then runs it.
    const said = join(root, "ran-as.log");
    runAgentCommandsThrough({ prefix: (agent) => ["sh", "-c", `printf '%s\\n' "${agent}" >> "${said}"; exec "$@"`, "sh"], put: () => [], putUnder: () => [], getUnder: () => [] });
    try {
      const a = place("nouva", "a.png", 9);
      const b = place("nox", "b.png", 9);
      expect(await sweepScratchpads(root, 3, NOW)).toBe(2);
      expect(existsSync(a) || existsSync(b)).toBe(false);
      expect(readFileSync(said, "utf8").trim().split("\n").sort()).toEqual(["nouva", "nox"]);
    } finally {
      runAgentCommandsThrough(null);
    }
  });

  /** Each agent's commands refused, as where its user may not remove a file or where it has no user any more. */
  const refused = () => runAgentCommandsThrough({ prefix: () => ["sh", "-c", "exit 126", "sh"], put: () => [], putUnder: () => [], getUnder: () => [] });

  test("a scratchpad an agent put a link in the place of is not looked into: nothing goes from where it leads", async () => {
    // The daemon may delete what the agent may not, its own settings and database among it.
    const data = join(root, "data");
    mkdirSync(join(data, "backups"), { recursive: true });
    const [settings, backup] = [join(data, "config.toml"), join(data, "backups", "monday.db")];
    for (const file of [settings, backup]) writeFileSync(file, "x");
    for (const path of [settings, backup, join(data, "backups")]) utimesSync(path, daysAgo(9), daysAgo(9));
    const own = privateWorkspace(root, "nouva");
    mkdirSync(own, { recursive: true });
    symlinkSync(data, scratchpadFor(own));
    const beside = place("nox", "a.png", 9);

    expect(await sweepScratchpads(root, 3, NOW)).toBe(1);
    expect([existsSync(settings), existsSync(backup), lstatSync(scratchpadFor(own)).isSymbolicLink(), existsSync(beside)]).toEqual([true, true, true, false]);
    refused();
    try {
      expect(await sweepScratchpads(root, 3, NOW)).toBe(0);
      expect([existsSync(settings), existsSync(backup)]).toEqual([true, true]);
    } finally {
      runAgentCommandsThrough(null);
    }
  });

  test("what an agent may not remove stays where the folder is that agent's; in a deleted agent's, now the daemon's own, it goes", async () => {
    const kept = place("nouva", "of-another.png", 9);
    refused();
    const user = spyOn(process, "getuid").mockReturnValue(lstatSync(kept).uid + 1);
    try {
      expect(await sweepScratchpads(root, 3, NOW)).toBe(0);
      expect(existsSync(kept)).toBe(true);
      user.mockRestore();
      expect(await sweepScratchpads(root, 3, NOW)).toBe(1);
      expect(existsSync(kept)).toBe(false);
    } finally {
      user.mockRestore();
      runAgentCommandsThrough(null);
    }
  });

  test("an install with no workspace on disk yet is not an error", async () => {
    expect(await sweepScratchpads(join(root, "never-created"), 3, NOW)).toBe(0);
  });

  test("the scratchpad sits inside the private directory, not beside it", async () => {
    // Load-bearing: it is why `read`, `write` and `send` reach a scratchpad file with no new
    // sandbox root, and why no other agent can see what is in there.
    expect(scratchpadFor(privateWorkspace(root, "nouva")).startsWith(privateWorkspace(root, "nouva"))).toBe(true);
    expect(scratchpadFor(privateWorkspace(root, "nouva")).startsWith(sharedWorkspace(root))).toBe(false);
  });
});
