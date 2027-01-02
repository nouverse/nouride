/**
 * An import into an install whose folders lie on two disks, on two real file systems. A rename does not cross them: an
 * import refused there, and its undo is where a folder was once lost that was the only copy of itself.
 *
 * What comes is copied across and read back before anything is touched, and what was here is only renamed, on its own
 * disk. So nothing is lost wherever it stops: shown at each of its file operations in turn, and at each of its looks
 * (`fixtures/import-stops.ts`).
 */

import { afterEach, describe, expect, test } from "bun:test";
import { spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { renamesInto } from "@nouride/runtime";
import { SecretStore } from "@nouride/secrets";
import { lastImportFailure } from "@/boot/staged-import.ts";
import { filesUnder } from "@/commons/snapshot-files.ts";
import { loadGlobalConfig } from "@/modules/config/global/index.ts";
import { exportPlan } from "@/modules/transfer/archive.ts";
import { Moves, outerFirst, type Part } from "@/modules/transfer/moves.ts";
import { runCli } from "../cli-harness.ts";
import { close, everything, exportOf, installOver, layoutOf, OTHER_DISK, PASSPHRASE, put, type TwoDisks } from "./fixtures/two-disks.ts";

const STOPS = join(import.meta.dir, "fixtures/import-stops.ts");
const FREE_DISK = join(import.meta.dir, "fixtures/free-disk.ts");

const made: string[] = [];
const folder = (on: string): string => {
  const at = mkdtempSync(join(on, "nr-two-disks-"));
  made.push(at);
  return at;
};
afterEach(() => {
  for (const at of made.splice(0)) {
    for (const name of readdirSync(at)) if (existsSync(join(at, name, "closed"))) chmodSync(join(at, name, "closed"), 0o700);
    rmSync(at, { recursive: true, force: true });
  }
});

/** The machine's own install over two disks, and a file of another one to import. */
async function ready(): Promise<{ at: TwoDisks; file: string; here: string; there: string }> {
  const [here, there] = [folder(tmpdir()), folder(OTHER_DISK!)];
  const file = join(here, "nouride.tar.gz");
  await exportOf(await installOver(join(here, "theirs"), join(there, "theirs"), "old", 18999), file, join(here, "work"));
  const at = await installOver(here, there, "new", 18555);
  close(at);
  return { at, file, here, there };
}

const nouride = (at: TwoDisks, file: string, more: { preload?: string; env?: Record<string, string> } = {}) => runCli(["import", file, "--stdin"], { cwd: at.root, config: at.configPath, stdin: `${PASSPHRASE}\nreplace\n`, ...more });
const read = (...path: string[]): string => readFileSync(join(...path), "utf8");

// Root writes into a closed folder, so its way in is not taken there.
const AS_ROOT = process.getuid?.() === 0;

describe.skipIf(!OTHER_DISK)("an import where folders lie on another disk", () => {
  test.skipIf(AS_ROOT)("goes in whole, and says where what was here is kept, on each disk", async () => {
    const { at, file } = await ready();
    const [home, mine] = [join(at.root, ".nouride"), dirname(at.data)];
    const run = await nouride(at, file);
    expect(run.err).toBe("");
    expect(run.code).toBe(0);

    // The import's, each part on the disk its place is on.
    expect(read(home, "agents/old-agent/SOUL.md")).toBe("who old's agent is\n");
    expect(read(home, "people/first.toml")).toContain("First of old");
    expect(read(home, "workspace/private/old-agent/work.md")).toBe("what old's agent made\n");
    expect(read(home, "workspace/shared/plan.md")).toBe("the plan of old\n");
    expect(read(at.memory, "people/old.md")).toBe("whom old knows\n");
    expect(read(mine, "attachments/photo.txt")).toBe("a photo sent to old\n");
    expect(read(mine, "knowledge/prices.md")).toBe("prices of old\n");
    expect((await SecretStore.open(at.data, {}, { layout: layoutOf(at) })).resolve("secret_of_old")).toBe("the secret of old");
    for (const gone of [join(home, "agents/new-agent"), join(at.memory, "people/new.md"), join(home, "workspace/private/new-agent")]) expect(existsSync(gone)).toBe(false);

    // What was here: on the disk it was on, in one folder for all of it, or inside where the folder above is closed.
    const [kept] = readdirSync(mine).filter((name) => name.startsWith("before-import-"));
    expect(read(mine, kept!, "knowledge/prices.md")).toBe("prices of new\n");
    expect(read(home, kept!, "agents/new-agent/SOUL.md")).toBe("who new's agent is\n");
    expect(read(home, kept!, "config/config.toml")).toContain('name = "new"');
    expect(read(home, kept!, "workspace/private/new-agent/work.md")).toBe("what new's agent made\n");
    expect(read(at.memory, `.${kept}`, "people/new.md")).toBe("whom new knows\n");
    const said = /is kept in (.*), and on other disks in (.*): remove it/.exec(run.out);
    expect([said?.[1], said?.[2]?.split(", ").sort()]).toEqual([join(mine, kept!), [join(at.memory, `.${kept}`), join(home, kept!)].sort()]);
    // Nothing waits anywhere: what was copied is in its place.
    expect([...Object.keys(everything(at.root)), ...Object.keys(everything(mine))].filter((path) => path.includes(".arriving") || path.includes(".nouride-try-") || path.startsWith("import-"))).toEqual([]);
    expect(lastImportFailure(at.data)).toBeNull();

    // And what it kept inside a folder is no part of the next export, nor of a snapshot.
    expect(filesUnder(at.memory).sort()).toEqual(["only-old.md", "people/old.md", "today.md"]);
    const { config } = await loadGlobalConfig(at.root, { quiet: true });
    const plan = await exportPlan({ config, configPath: at.configPath, dbPath: join(at.data, "nouride.db"), folders: true, credential: () => false });
    expect(plan.parts.memory?.files).toBe(3);
  }, 30_000);

  test("is refused before anything is touched where that disk has no room for what comes", async () => {
    const { at, file, here, there } = await ready();
    const mine = dirname(at.data);
    const before = [everything(at.root), everything(mine)];
    const run = await nouride(at, file, { preload: FREE_DISK, env: { FAKE_FREE_DISK_MB: "0" } });
    expect(run.code).toBe(1);
    expect(run.err).toMatch(new RegExp(`There is not enough room on the disk that holds ${there}/new/\\S+: this file needs \\d+KB there, and 0B is free\\.`));
    expect(run.err).toContain("Nothing was changed.");
    expect([everything(at.root), everything(mine)]).toEqual(before);
    expect(readdirSync(here)).not.toContain("import-staging");
  }, 30_000);

  test("loses nothing wherever it stops: at each file operation, failed once or stopped dead, at each look that fails once, a copy gone wrong, or no room after all", async () => {
    const { file, here, there } = await ready();
    const run = (how: string, first: number, step: number) =>
      new Promise<{ how: string; runs: number; ended: boolean; faults: string[] }>((resolve, reject) => {
        const own = [join(here, `${how}-${first}`), join(there, `${how}-${first}`)];
        for (const at of own) mkdirSync(at);
        const child = spawn(process.execPath, [STOPS, how, ...own, file, String(first), String(step)], { env: { ...process.env, LOG_LEVEL: "fatal" } });
        let [out, err] = ["", ""];
        child.stdout.on("data", (chunk) => (out += chunk));
        child.stderr.on("data", (chunk) => (err += chunk));
        child.on("close", (code) => (code === 0 ? resolve({ how, ...JSON.parse(out.trim().split("\n").at(-1)!) }) : reject(new Error(`${how} ended with ${code}: ${err.slice(-2_000)}`))));
      });
    const all = await Promise.all([run("once", 1, 2), run("once", 2, 2), run("dead", 1, 2), run("dead", 2, 2), run("torn", 1, 1), run("full", 1, 1), run("look", 1, 2), run("look", 2, 2)]);
    expect(all.flatMap(({ how, faults }) => faults.map((fault) => `${how}: ${fault}`))).toEqual([]);
    // Each went on until an import went in whole: stopped in more than a hundred places, and misled in twice as many.
    expect(all.filter((one) => !one.ended)).toEqual([]);
    expect(all[2]!.runs + all[3]!.runs).toBeGreaterThan(100);
    expect(all[6]!.runs + all[7]!.runs).toBeGreaterThan(200);
  }, 120_000);
});

describe("the way an import takes for each part", () => {
  const ways = (at: { kept: string; staging: string }, parts: Part[], renames = renamesInto) => new Moves(at, parts, renames);
  /** Each part replaced, as an import does it. */
  const goIn = async (moves: Moves, parts: Part[]) => {
    await moves.copy(() => {});
    for (const { name } of outerFirst(parts)) {
      moves.aside(name);
      moves.bring(name);
    }
  };

  test.skipIf(!OTHER_DISK)("a folder inside another part, on another disk, comes whole though the outer one is moved first", async () => {
    const [here, there] = [folder(tmpdir()), folder(OTHER_DISK!)];
    const at = { kept: join(here, "before-import-2027-01-02T00-00-00"), staging: join(here, "staging") };
    put(join(there, "workspace/shared/plan.md"), "the plan here\n");
    put(join(there, "workspace/shared/memory/today.md"), "remembered here\n");
    put(join(at.staging, "workspace/shared/plan.md"), "the plan that comes\n");
    put(join(at.staging, "memory/today.md"), "remembered there\n");
    // As an install names its parts: the memory before the workspace it lies in.
    const parts = [{ name: "memory", path: join(there, "workspace/shared/memory") }, { name: "workspace/shared", path: join(there, "workspace/shared") }];
    const moves = ways(at, parts);
    await moves.copy(() => {});
    for (const { name } of outerFirst(parts)) {
      moves.aside(name);
      expect(moves.bring(name)).toBe(true);
    }
    expect(read(there, "workspace/shared/plan.md")).toBe("the plan that comes\n");
    expect(read(there, "workspace/shared/memory/today.md")).toBe("remembered there\n");
    expect(read(there, "workspace/before-import-2027-01-02T00-00-00/workspace/shared/memory/today.md")).toBe("remembered here\n");
    expect(moves.putBack()).toBe(true);
    expect(Object.keys(everything(there)).sort()).toEqual(["workspace", "workspace/shared", "workspace/shared/memory", "workspace/shared/memory/today.md", "workspace/shared/plan.md"]);
  });

  test.skipIf(!OTHER_DISK || AS_ROOT)("one deep inside a part that can only be emptied from the inside comes whole too, and what was there goes with that part", async () => {
    const [here, there] = [folder(tmpdir()), folder(OTHER_DISK!)];
    const at = { kept: join(here, "before-import-2027-01-02T00-00-00"), staging: join(here, "staging") };
    const shared = join(there, "x/closed/shared");
    put(join(shared, "plan.md"), "the plan here\n");
    put(join(shared, "team/memory/today.md"), "remembered here\n");
    // A folder of the part's name that is none, and a part that comes twice: in the other install too it lay in that one.
    put(join(shared, "memory/of-a-trip.md"), "a trip\n");
    put(join(at.staging, "workspace/shared/team/list.md"), "the list that comes\n");
    put(join(at.staging, "workspace/shared/team/memory/today.md"), "remembered there, as its workspace held it\n");
    put(join(at.staging, "memory/today.md"), "remembered there\n");
    // And one beside it whose name begins as its does, which lies in nothing.
    const agents = join(there, "x/closed/shared-agents");
    put(join(agents, "nova/SOUL.md"), "who is here\n");
    put(join(at.staging, "agents/iris/SOUL.md"), "who comes\n");
    chmodSync(dirname(shared), 0o500);
    const parts = [{ name: "memory", path: join(shared, "team/memory") }, { name: "workspace/shared", path: shared }, { name: "agents", path: agents }];
    const before = everything(dirname(shared));
    const moves = ways(at, parts);
    await goIn(moves, parts);
    moves.clear();
    const kept = ["memory/of-a-trip.md", "plan.md", "team/memory/today.md"].map((path) => `.before-import-2027-01-02T00-00-00/${path}`);
    expect(Object.keys(everything(shared)).filter((path) => path.endsWith(".md") && !path.startsWith("before-import-")).sort()).toEqual([...kept, "team/list.md", "team/memory/today.md"]);
    expect([read(shared, "team/memory/today.md"), read(shared, kept[2]!)]).toEqual(["remembered there\n", "remembered here\n"]);
    expect(readdirSync(agents).sort()).toEqual([".before-import-2027-01-02T00-00-00", "iris"]);
    expect(moves.putBack()).toBe(true);
    expect(everything(dirname(shared))).toEqual(before);
  });

  test.skipIf(!OTHER_DISK)("one inside a part that is a link to another disk comes whole, and where the link leads is left alone", async () => {
    const [here, there] = [folder(tmpdir()), folder(OTHER_DISK!)];
    const at = { kept: join(here, "before-import-2027-01-02T00-00-00"), staging: join(here, "staging") };
    put(join(there, "shared/memory/today.md"), "remembered here\n");
    symlinkSync(join(there, "shared"), join(here, "shared"));
    put(join(at.staging, "workspace/shared/plan.md"), "the plan that comes\n");
    put(join(at.staging, "memory/today.md"), "remembered there\n");
    const parts = [{ name: "memory", path: join(here, "shared/memory") }, { name: "workspace/shared", path: join(here, "shared") }];
    const before = everything(there);
    const moves = ways(at, parts);
    await goIn(moves, parts);
    expect([read(here, "shared/plan.md"), read(here, "shared/memory/today.md")]).toEqual(["the plan that comes\n", "remembered there\n"]);
    expect(everything(there)).toEqual(before);
    expect(moves.putBack()).toBe(true);
    expect(read(here, "shared/memory/today.md")).toBe("remembered here\n");
  });

  test("one that is a disk of its own inside another is said before anything is moved: at the machine's next start it would lie over what came", () => {
    const here = folder(tmpdir());
    const [shared, memory] = [join(here, "shared"), join(here, "shared/memory")];
    put(join(memory, "today.md"), "remembered here\n");
    const at = { kept: join(here, "before-import-2027-01-02T00-00-00"), staging: join(here, "staging") };
    const parts = [{ name: "memory", path: memory }, { name: "workspace/shared", path: shared }];
    const mounted = (from: string, to: string) => (from === memory && to === shared ? false : renamesInto(from, to));
    expect(() => ways(at, parts, mounted)).toThrow(`${memory} cannot be replaced: it is a disk of its own inside ${shared}, which is replaced too`);
    // By itself it is replaced from the inside, as any part is that is one.
    expect(() => ways(at, parts.slice(0, 1), mounted)).not.toThrow();
  });

  test.skipIf(AS_ROOT)("what is a disk's own stays in it, and what else this account may not move there is said before anything is", async () => {
    const here = folder(tmpdir());
    const memory = join(here, "x/closed/memory");
    put(join(memory, "today.md"), "now\n");
    // As the root of a disk has one, which is another account's.
    mkdirSync(join(memory, "lost+found"), { mode: 0o500 });
    symlinkSync("/usr", join(memory, "programs"));
    const at = { kept: join(here, "before-import-2027-01-02T00-00-00"), staging: join(here, "staging") };
    put(join(at.staging, "memory/today.md"), "what comes\n");
    mkdirSync(join(at.staging, "memory/lost+found"));
    chmodSync(dirname(memory), 0o500);
    const parts = [{ name: "memory", path: memory }];
    const its = statSync(join(memory, "lost+found")).ino;
    const moves = ways(at, parts);
    await goIn(moves, parts);
    moves.clear();
    expect(readdirSync(memory).sort()).toEqual([".before-import-2027-01-02T00-00-00", "lost+found", "today.md"]);
    expect(statSync(join(memory, "lost+found")).ino).toBe(its);
    expect(read(memory, "today.md")).toBe("what comes\n");
    expect(moves.putBack()).toBe(true);
    expect(readdirSync(memory).sort()).toEqual(["lost+found", "programs", "today.md"]);

    mkdirSync(join(memory, "theirs"), { mode: 0o500 });
    expect(() => ways(at, parts)).toThrow(`${join(memory, "theirs")} cannot be moved: this account may not write in it`);
  });

  test.skipIf(AS_ROOT)("what was copied into a folder and is gone again stops the import: an empty folder is not what came", async () => {
    const here = folder(tmpdir());
    const memory = join(here, "x/closed/memory");
    put(join(memory, "today.md"), "now\n");
    const at = { kept: join(here, "before-import-2027-01-02T00-00-00"), staging: join(here, "staging") };
    put(join(at.staging, "memory/today.md"), "what comes\n");
    chmodSync(dirname(memory), 0o500);
    const moves = ways(at, [{ name: "memory", path: memory }]);
    await moves.copy(() => {});
    rmSync(moves.copiedTo()[0]!, { recursive: true });
    moves.aside("memory");
    expect(() => moves.bring("memory")).toThrow("is not there any more");
    expect(moves.putBack()).toBe(true);
    expect(read(memory, "today.md")).toBe("now\n");
  });

  test("a memory kept in the shared workspace is the import's after one, not moved aside with that folder", async () => {
    const here = folder(tmpdir());
    const file = join(here, "nouride.tar.gz");
    await exportOf(await installOver(join(here, "theirs"), join(here, "theirs"), "old", 18999), file, join(here, "work"));
    const at = await installOver(here, here, "new", 18555);
    const memory = join(at.root, ".nouride/workspace/shared/memory");
    put(at.configPath, read(at.configPath).replace(at.memory, memory));
    put(join(memory, "today.md"), "what new remembers\n");
    const run = await nouride(at, file);
    expect(run.err).toBe("");
    expect(read(memory, "today.md")).toBe("what old remembers\n");
    expect(read(at.root, ".nouride/workspace/shared/plan.md")).toBe("the plan of old\n");
  }, 30_000);

  test("a link is moved as the link it is, and what it leads to is left alone", () => {
    const here = folder(tmpdir());
    put(join(here, "elsewhere/today.md"), "where the link leads\n");
    symlinkSync(join(here, "elsewhere"), join(here, "memory"));
    const at = { kept: join(here, "before-import-2027-01-02T00-00-00"), staging: join(here, "staging") };
    put(join(at.staging, "memory/today.md"), "what comes\n");
    const moves = ways(at, [{ name: "memory", path: join(here, "memory") }]);
    moves.aside("memory");
    moves.bring("memory");
    expect(read(here, "memory/today.md")).toBe("what comes\n");
    expect(read(here, "elsewhere/today.md")).toBe("where the link leads\n");
    expect(moves.putBack()).toBe(true);
    expect(read(here, "memory/today.md")).toBe("where the link leads\n");
  });

  test.skipIf(AS_ROOT)("what an earlier import kept inside a folder stays where its report says", () => {
    const here = folder(tmpdir());
    const memory = join(here, "x/closed/memory");
    put(join(memory, "today.md"), "now\n");
    put(join(memory, ".before-import-2026-12-01T10-00-00/today.md"), "before the last one\n");
    chmodSync(dirname(memory), 0o500);
    const at = { kept: join(here, "before-import-2027-01-02T00-00-00"), staging: join(here, "staging") };
    mkdirSync(at.staging);
    const moves = ways(at, [{ name: "memory", path: memory }]);
    moves.aside("memory");
    expect(readdirSync(memory).sort()).toEqual([".before-import-2026-12-01T10-00-00", ".before-import-2027-01-02T00-00-00"]);
    expect(read(memory, ".before-import-2027-01-02T00-00-00/today.md")).toBe("now\n");
    expect(moves.putBack()).toBe(true);
    expect(readdirSync(memory).sort()).toEqual([".before-import-2026-12-01T10-00-00", "today.md"]);
  });

  test("putting back removes nothing for a part that is not where it was kept: what stands there may be all there is", () => {
    const here = folder(tmpdir());
    put(join(here, "memory/today.md"), "here\n");
    const at = { kept: join(here, "before-import-2027-01-02T00-00-00"), staging: join(here, "staging") };
    put(join(at.staging, "memory/today.md"), "what comes\n");
    const moves = ways(at, [{ name: "memory", path: join(here, "memory") }]);
    moves.aside("memory");
    moves.bring("memory");
    rmSync(at.kept, { recursive: true });
    expect(moves.putBack()).toBe(false);
    expect(read(here, "memory/today.md")).toBe("what comes\n");
  });

  test.skipIf(!OTHER_DISK || AS_ROOT)("nor where what was kept cannot be looked at, and it is still said which folder that is", () => {
    const [here, there] = [folder(tmpdir()), folder(OTHER_DISK!)];
    put(join(there, "x/memory/today.md"), "here\n");
    const at = { kept: join(here, "before-import-2027-01-02T00-00-00"), staging: join(here, "staging") };
    put(join(at.staging, "memory/today.md"), "what comes\n");
    const moves = new Moves(at, [{ name: "memory", path: join(there, "x/memory") }]);
    const kept = join(there, "x", basename(at.kept));
    moves.aside("memory");
    put(join(there, "x/memory/today.md"), "what came\n");
    chmodSync(kept, 0);
    expect(moves.putBack()).toBe(false);
    chmodSync(kept, 0o700);
    expect([read(there, "x/memory/today.md"), read(kept, "memory/today.md")]).toEqual(["what came\n", "here\n"]);
    chmodSync(join(there, "x"), 0);
    const named = moves.keptIn();
    chmodSync(join(there, "x"), 0o700);
    expect(named).toEqual([at.kept, kept]);
  });

  test.skipIf(AS_ROOT)("a part this account may not replace is said before anything is moved", () => {
    const here = folder(tmpdir());
    put(join(here, "x/closed/config.toml"), "theirs\n");
    chmodSync(join(here, "x/closed"), 0o500);
    const at = { kept: join(here, "before-import-2027-01-02T00-00-00"), staging: join(here, "staging") };
    expect(() => ways(at, [{ name: "config/config.toml", path: join(here, "x/closed/config.toml") }])).toThrow(`this account may not write in ${join(here, "x/closed")}`);
  });
});
