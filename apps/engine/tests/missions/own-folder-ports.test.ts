/**
 * A mission's own folder as boot hands it to the missions (`boot/mission-folders.ts`), on real folders: what a removal
 * takes is the folder the daemon made for the mission and never one a person named, wherever the mission worked;
 * what its end reads of files nobody committed is its own folder's alone; and what a turn is shown of its files is read
 * where it lies in that folder, through no link.
 */

import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { GlobalConfig } from "@nouride/shared";
import { givenFilePorts, ownFolderPorts, workbenchSince } from "@/boot/mission-folders.ts";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { givenPictures } from "@/modules/missions/inputs.ts";
import type { Mission } from "@/modules/missions/types.ts";
import { asAgent } from "./as-agent.ts";

const GIT_MS = 30_000;
const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});


/** A workspace with one agent's own folder, a folder a person named beside it, and the ports over them. */
function bench() {
  const root = mkdtempSync(join(tmpdir(), "mission-ports-"));
  dirs.push(root);
  const config = { ...structuredClone(DEFAULT_CONFIG), daemon: { ...DEFAULT_CONFIG.daemon, workspaceDir: join(root, "workspace") } } as GlobalConfig;
  const named = join(root, "projects", "site");
  mkdirSync(named, { recursive: true });
  writeFileSync(join(named, "index.html"), "<p>theirs</p>\n");
  const registry = { get: (id: string) => (id === "nova" ? { config: { id } } : undefined), enabled: () => [] };
  const ports = ownFolderPorts({ config: () => config, registry: registry as never }, () => asAgent);
  const given = givenFilePorts({ config: () => config }, () => asAgent);
  const own = (id: string) => join(config.daemon.workspaceDir, "private", "nova", "missions", id);
  const mission = (id: string, workdir: string): Mission => ({ id, agentId: "nova", workdir, startedAt: 1, files: [] }) as unknown as Mission;
  return { root, ports, given, named, own, mission };
}

test("removed: the folder the daemon made for it, wherever it worked; a folder a person named is not touched", async () => {
  const b = bench();
  // One that worked in a folder a person named has its own too, with what the daemon wrote for it.
  mkdirSync(b.own("msn_a1"), { recursive: true });
  writeFileSync(join(b.own("msn_a1"), "BRIEF.md"), "# The brief\n");
  expect(await b.ports.remove!(b.mission("msn_a1", b.named))).toEqual([]);
  expect(existsSync(b.own("msn_a1"))).toBe(false);
  expect(readFileSync(join(b.named, "index.html"), "utf8")).toBe("<p>theirs</p>\n");
  // Nothing there: said as that, not as removed.
  expect(await b.ports.remove!(b.mission("msn_a1", b.named))).toBeNull();
  // An agent that is gone: nothing is run as it, and what is under its name stays.
  const gone = b.own("msn_a2").replace("/nova/", "/nobody/");
  mkdirSync(gone, { recursive: true });
  expect(await b.ports.remove!({ ...b.mission("msn_a2", b.named), agentId: "nobody" } as Mission)).toBeNull();
  expect(existsSync(gone)).toBe(true);
}, GIT_MS);

test("kept, so it can be opened again: while its own folder is there, and the worktree it works in inside it", () => {
  const b = bench();
  const tree = join(b.own("msn_k1"), "worktree");
  expect(b.ports.folderKept!(b.mission("msn_k1", b.named))).toBe(false);
  mkdirSync(b.own("msn_k1"), { recursive: true });
  expect(b.ports.folderKept!(b.mission("msn_k1", b.named))).toBe(true);
  // A folder its person named may be one the daemon's own user cannot see: that says nothing of whether it is there.
  expect(b.ports.folderKept!(b.mission("msn_k1", join(b.named, "closed-to-the-daemon")))).toBe(true);
  // Its folder is there and its worktree is not: what it would go on from is gone.
  expect(b.ports.folderKept!(b.mission("msn_k1", tree))).toBe(false);
  mkdirSync(tree);
  expect(b.ports.folderKept!(b.mission("msn_k1", tree))).toBe(true);
});

test("what its end reads of files nobody committed is its own folder's: none of a folder a person named", async () => {
  const b = bench();
  const tree = join(b.own("msn_b1"), "worktree");
  mkdirSync(tree, { recursive: true });
  await asAgent(["git", "-C", tree, "init", "-q", "-b", "main"]);
  writeFileSync(join(tree, "notes.md"), "half done\n");
  expect(await b.ports.leftBehind!(b.mission("msn_b1", tree))).toEqual(["notes.md"]);
  // The same folder is there for a mission that worked elsewhere: it is not read for that one.
  expect(await b.ports.leftBehind!(b.mission("msn_b1", b.named))).toEqual([]);
}, GIT_MS);

test("a picture it was given is read where it lies in its folder, never through a link its agent put there", () => {
  const b = bench();
  const mission = b.mission("msn_c1", b.named);
  const inputs = join(b.own("msn_c1"), "inputs");
  mkdirSync(inputs, { recursive: true });
  writeFileSync(join(inputs, "plan.png"), "the plan");
  const shown = () => givenPictures(b.given, mission).map((picture) => new TextDecoder().decode(picture.buffer!));
  expect(shown()).toEqual(["the plan"]);
  // A picture of somebody else's, which this mission's agent cannot read and the daemon can.
  const theirs = join(b.root, "private", "nash");
  mkdirSync(theirs, { recursive: true });
  writeFileSync(join(theirs, "plan.png"), "nobody else's to see");
  // The whole folder made a link to theirs: what is listed there has the name of a picture that was given.
  rmSync(inputs, { recursive: true });
  symlinkSync(theirs, inputs);
  expect(shown()).toEqual([]);
  // The file made one.
  rmSync(inputs);
  mkdirSync(inputs);
  symlinkSync(join(theirs, "plan.png"), join(inputs, "plan.png"));
  expect(b.given.ownBytes!(mission, join(inputs, "plan.png"), 1024)).toBeNull();
  // One larger than a turn is shown goes by its path alone.
  writeFileSync(join(b.own("msn_c1"), "large.png"), "more than ten bytes");
  expect(b.given.ownBytes!(mission, join(b.own("msn_c1"), "large.png"), 10)).toBeNull();
  expect(b.given.ownBytes!(mission, b.own("msn_c1"), 1024)).toBeNull();
});

test("since when a folder is a workbench here: set at the first asking, the same after a restart, and set anew where the row cannot be read", () => {
  const rows = new Map<string, string>();
  const state = { get: (name: string) => rows.get(name) ?? null, set: (name: string, value: string) => void rows.set(name, value) };
  let clock = 1_000;
  const first = workbenchSince(state as never, () => clock);
  expect(first()).toEqual({ at: 1_000, first: true });
  // The same run, asked again an hour on: what it was at the first asking.
  clock = 5_000;
  expect(first()).toEqual({ at: 1_000, first: true });
  expect(JSON.parse(rows.get("mission-folders")!)).toEqual({ workbenchSince: 1_000 });
  // A restart: the moment kept, and not the run that began it.
  expect(workbenchSince(state as never, () => clock)()).toEqual({ at: 1_000, first: false });
  // A row nobody can read is one never set.
  rows.set("mission-folders", "{not json");
  expect(workbenchSince(state as never, () => clock)()).toEqual({ at: 5_000, first: true });
  rows.set("mission-folders", JSON.stringify({ workbenchSince: "soon" }));
  expect(workbenchSince(state as never, () => clock)()).toEqual({ at: 5_000, first: true });
});
