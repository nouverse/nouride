/**
 * The index sync reads a stub folder again only when a stub in it changed. It read every tag and
 * group stub on every sync — at boot, before each pass, after each tidy — like it stats every episode,
 * but with no record of what it had read.
 */

import { afterEach, beforeEach, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { chmodSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { relative } from "node:path";
import { readTextFileIfExists, writeTextFile } from "@nouride/runtime";
import { ensureStubs } from "@/modules/memory/graph.ts";
import { at, GADING_DM, household, type Household } from "./fixture.ts";

let h: Household;

beforeEach(async () => {
  h = await household();
});

afterEach(() => h.close());

const stub = (alias: string) => `---\ntype: tag\naliases: [${alias}]\n---\n`;
const aliases = () => h.db.prepare<{ alias: string; tag: string }>("SELECT alias, tag FROM memory_tag_aliases").all();

test("a tag folder whose stubs are as they were is not read again; one stub changed, and it is", async () => {
  const file = h.vault.tag("laptop");
  // A whole second, so the time written back below is exactly the one read.
  const mtime = new Date(Math.floor(Date.now() / 1000) * 1000 - 60_000);
  await writeTextFile(file, stub("notebook"));
  utimesSync(file, mtime, mtime);
  await h.memory.sync();
  expect(aliases()).toEqual([{ alias: "notebook", tag: "laptop" }]);

  // The same size and the same time: to the sync, the same file — so it is not read, and what it says now is not seen.
  await writeTextFile(file, stub("netbooks"));
  utimesSync(file, mtime, mtime);
  await h.memory.sync();
  expect(aliases()).toEqual([{ alias: "notebook", tag: "laptop" }]);

  utimesSync(file, mtime, new Date(mtime.getTime() + 5_000));
  await h.memory.sync();
  expect(aliases()).toEqual([{ alias: "netbooks", tag: "laptop" }]);
});

test("a stub added or removed is read, the folder whole", async () => {
  await writeTextFile(h.vault.tag("laptop"), stub("notebook"));
  await h.memory.sync();
  await writeTextFile(h.vault.tag("phone"), stub("handphone"));
  await h.memory.sync();
  expect(aliases().map((row) => row.alias).sort()).toEqual(["handphone", "notebook"]);
});

test("a stub a person edited is never written over by the next conversation that needs it", async () => {
  // `ensureStubs` writes a stub once, when first needed. With that check deleted every stub was rewritten
  // whenever a conversation linked to it — a renamed group, a tag's aliases, gone — and no test noticed.
  const episode = { agents: ["nouva"], chat: "telegram:nouva:-1001", group: "family", tags: ["laptop"] };
  await ensureStubs(h.vault, episode, () => true);
  await writeTextFile(h.vault.tag("laptop"), stub("notebook"));
  await writeTextFile(h.vault.group("family"), "---\ntype: group\nchat: telegram:nouva:-1001\n---\nThe Nasution family.\n");

  await ensureStubs(h.vault, episode, () => true);

  expect(await readTextFileIfExists(h.vault.tag("laptop"))).toBe(stub("notebook"));
  expect(await readTextFileIfExists(h.vault.group("family"))).toContain("The Nasution family.");
});

test("a file of the vault nobody can read is a problem the sync names, and every other is read: a pipe, or somebody else's", async () => {
  h.dm(GADING_DM, "nouva", "Nouride bisa di android lawas?", "Bisa, pakai Termux.", at(9, 0, 25));
  h.dm(GADING_DM, "nouva", "Kalau RAM 2GB?", "Masih bisa.", at(9, 0, 26));
  h.clock.now = at(23, 0, 26);
  await h.memory.cutAll();
  await writeTextFile(h.vault.person("sam"), "# Sam\n\n## Facts\n- Sam likes tea.\n");
  await writeTextFile(h.vault.tag("phone"), stub("handphone"));
  const [episode, person, tag] = [h.vault.episode("2026-09-25-0900-nouva"), h.vault.person("gading"), h.vault.tag("laptop")];
  for (const path of [episode, person, tag]) rmSync(path, { force: true });
  spawnSync("mkfifo", [episode, person, tag]);
  const read = async () => (await h.memory.reindex()).problems;
  const inVault = (path: string) => relative(h.vault.root, path);
  expect(await read()).toEqual([episode, person].map((path) => ({ file: inVault(path), problem: `it cannot be read: ${path} is a pipe and no file, so it is not read` })));
  expect(aliases()).toEqual([{ alias: "handphone", tag: "phone" }]);
  expect(h.db.prepare<{ id: string }>("SELECT id FROM memory_episodes").all().map((row) => row.id)).toEqual(["2026-09-26-0900-nouva"]);
  expect(h.db.prepare<{ subject: string }>("SELECT DISTINCT subject FROM memory_facts").all().map((row) => row.subject)).toEqual(["sam"]);
  if (process.getuid?.() === 0) return;
  for (const path of [episode, person]) {
    rmSync(path);
    writeFileSync(path, "---\n");
    chmodSync(path, 0);
  }
  expect((await read()).map((one) => [one.file, one.problem.includes("permission denied")])).toEqual([episode, person].map((path) => [inVault(path), true]));
});
