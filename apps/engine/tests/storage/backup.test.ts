/**
 * Snapshots of the persona packs.
 *
 * `docs/DEPLOY.md` puts one thing first under what to keep: `MEMORY.md`. Months of accumulated
 * identity, not in git, and the only file in an installation whose loss is permanent. The `.bak`
 * rotation `memory_write` does covers the agent corrupting its own memory; it does not cover the
 * directory being deleted.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { readTextFileIfExists, writeTextFileAtomic } from "@nouride/runtime";
import { backupAgents, newestAgentBackupAt, prepareBackupDir } from "@nouride/persona";

let root: string;
let agentsDir: string;
let dataDir: string;

beforeEach(async () => {
  root = join(tmpdir(), `nouride-backup-${Math.floor(performance.now() * 1000)}`);
  agentsDir = join(root, "agents");
  dataDir = join(root, "data");
  mkdirSync(agentsDir, { recursive: true });
  mkdirSync(dataDir, { recursive: true });

  await writeTextFileAtomic(join(agentsDir, "nouva", "IDENTITY.md"), "# IDENTITY\nNouva\n");
  await writeTextFileAtomic(join(agentsDir, "nouva", "MEMORY.md"), "## Preferences\n- Prefers Bun\n");
  await writeTextFileAtomic(join(agentsDir, "nouva", "config.toml"), "[agent]\nenabled = true\n");
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const backupsRoot = () => join(dataDir, "backups", "agents");

describe("backupAgents", () => {
  test("copies the files that cannot be rebuilt", async () => {
    const result = await backupAgents({ agentsDir, dataDir, keep: 7, now: () => 1_000_000 });

    expect(result.agents).toBe(1);
    expect(result.files).toBe(3);
    expect(
      await readTextFileIfExists(join(result.path as string, "nouva", "MEMORY.md")),
    ).toContain("Prefers Bun");
  });

  test("a file a pack does not have is not invented", async () => {
    // Writing an empty `SOUL.md` would make a restore create files the original never had, and an
    // empty soul is not the same as no soul.
    const result = await backupAgents({ agentsDir, dataDir, keep: 7, now: () => 1_000_000 });
    expect(await readTextFileIfExists(join(result.path as string, "nouva", "SOUL.md"))).toBeNull();
  });

  test("the workspace is not backed up", async () => {
    // It is output, and it can be large. The pack is the irreplaceable half.
    await writeTextFileAtomic(join(agentsDir, "nouva", "scratch.bin"), "x".repeat(100));
    const result = await backupAgents({ agentsDir, dataDir, keep: 7, now: () => 1_000_000 });
    expect(await readTextFileIfExists(join(result.path as string, "nouva", "scratch.bin"))).toBeNull();
  });

  test("keeps the newest and drops the oldest", async () => {
    const day = 24 * 60 * 60 * 1000;
    for (let i = 0; i < 5; i += 1) {
      await backupAgents({ agentsDir, dataDir, keep: 3, now: () => 1_000_000_000 + i * day });
    }

    const { listDir } = await import("@nouride/runtime");
    const kept = listDir(backupsRoot())
      .filter((e) => e.isDirectory)
      .map((e) => e.name)
      .sort();

    expect(kept).toHaveLength(3);
    // Sorted by name, which sorts chronologically because the stamp was built to — not by mtime,
    // which changes when a filesystem is restored from a backup and would either wipe a restored
    // archive or never fire.
    expect(kept[2]).toContain("1970");
  });

  test("keep of zero disables the sweep rather than deleting everything", async () => {
    // The same rule `retention_days = 0` follows. A knob whose off position means "delete all" is a
    // knob nobody can safely try.
    const day = 24 * 60 * 60 * 1000;
    for (let i = 0; i < 3; i += 1) {
      await backupAgents({ agentsDir, dataDir, keep: 0, now: () => 1_000_000_000 + i * day });
    }
    const { listDir } = await import("@nouride/runtime");
    expect(listDir(backupsRoot()).filter((e) => e.isDirectory)).toHaveLength(3);
  });

  test("no agents means nothing written, not an empty snapshot", async () => {
    rmSync(agentsDir, { recursive: true, force: true });
    mkdirSync(agentsDir, { recursive: true });

    const result = await backupAgents({ agentsDir, dataDir, keep: 7 });
    expect(result).toMatchObject({ path: null, agents: 0, files: 0 });
  });

  test("a failure is logged and swallowed", async () => {
    // The daemon being useful is more common than the disaster this protects against. An operator who
    // finds no snapshots has lost less than one who finds no daemon.
    const result = await backupAgents({
      agentsDir: join(root, "does-not-exist"),
      dataDir,
      keep: 7,
    });
    expect(result.path).toBeNull();
  });

  /** One run that cannot write a file of over a kilobyte, as on a full disk. */
  function backupOnFullDisk(now: number): void {
    const script = join(root, "backup.ts");
    const source = join(import.meta.dir, "../../../../packages/persona/src/backup.ts");
    writeFileSync(script, `import { backupAgents } from ${JSON.stringify(source)};\nawait backupAgents({ agentsDir: ${JSON.stringify(agentsDir)}, dataDir: ${JSON.stringify(dataDir)}, keep: 2, now: () => ${now} });\n`);
    spawnSync("bash", ["-c", 'trap "" XFSZ; ulimit -f 1; exec "$0" "$1"', process.execPath, script]);
  }

  test("runs that cannot write leave nothing, and the whole snapshot is not pushed out by halves of one", async () => {
    await writeTextFileAtomic(join(agentsDir, "nouva", "MEMORY.md"), "months of memory\n".repeat(200));
    const day = 24 * 60 * 60 * 1000;
    const first = await backupAgents({ agentsDir, dataDir, keep: 2, now: () => day });
    for (const n of [2, 3, 4]) backupOnFullDisk(n * day);

    expect(readdirSync(backupsRoot())).toEqual(["1970-01-02-00-00-00"]);
    expect(newestAgentBackupAt({ dataDir })).toBe(day);
    await backupAgents({ agentsDir, dataDir, keep: 2, now: () => 5 * day });
    expect(await readTextFileIfExists(join(first.path as string, "nouva", "MEMORY.md"))).toContain("months of memory");
  }, 30_000);

  test("what a killed run left is not a snapshot, and the next run removes it", async () => {
    await backupAgents({ agentsDir, dataDir, keep: 7, now: () => 1_000_000 });
    mkdirSync(join(backupsRoot(), ".2030-01-01-00-00-00.partial", "nouva"), { recursive: true });

    expect(newestAgentBackupAt({ dataDir })).toBe(1_000_000);
    await backupAgents({ agentsDir, dataDir, keep: 7, now: () => 2_000_000 });
    expect(readdirSync(backupsRoot()).sort()).toEqual(["1970-01-01-00-16-40", "1970-01-01-00-33-20"]);
  });

  test("nothing else hidden there is touched, and what cannot be removed keeps no snapshot from being made", async () => {
    const left = join(backupsRoot(), ".2030-01-01-00-00-00.partial");
    mkdirSync(join(backupsRoot(), ".git", "objects"), { recursive: true });
    mkdirSync(left, { recursive: true });
    writeFileSync(join(left, "held"), "");
    chmodSync(left, 0o500);
    expect(await backupAgents({ agentsDir, dataDir, keep: 7, now: () => 1_000_000 })).toMatchObject({ agents: 1 });
    chmodSync(left, 0o700);
    expect(readdirSync(join(backupsRoot(), ".git"))).toEqual(["objects"]);
  });

  test("preparing the directory twice is not an error", () => {
    prepareBackupDir(dataDir);
    expect(() => prepareBackupDir(dataDir)).not.toThrow();
  });
});
