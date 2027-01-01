/**
 * Moving to another disk (`other-disk.ts`): whether two folders are on one is found by a rename and leaves nothing
 * behind, a copy is whole or an error, and the room is asked for by disk, not by folder.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { freeDiskBytes } from "../src/fs.ts";
import { copyChecked, lackingRoom, renamesInto, roomTaken } from "../src/other-disk.ts";

/** A folder on another disk than the tests' own, or null where this machine has none. */
const OTHER = ["/dev/shm", "/var/tmp", "/tmp"].find((folder) => renamesInto(tmpdir(), folder) === false) ?? null;
const AS_ROOT = process.getuid?.() === 0;

const made: string[] = [];
const folder = (on = tmpdir()): string => {
  const at = mkdtempSync(join(on, "nr-other-disk-"));
  made.push(at);
  return at;
};
afterEach(() => {
  for (const at of made.splice(0)) rmSync(at, { recursive: true, force: true });
});

describe("renamesInto", () => {
  test("true between two folders of one disk, and nothing is left in either", () => {
    const at = folder();
    for (const name of ["a", "b"]) mkdirSync(join(at, name));
    expect(renamesInto(join(at, "a"), join(at, "b"))).toBe(true);
    expect([...readdirSync(join(at, "a")), ...readdirSync(join(at, "b"))]).toEqual([]);
  });

  test.skipIf(!OTHER)("false between two disks, and nothing is left in either", () => {
    const [here, there] = [folder(), folder(OTHER!)];
    expect(renamesInto(here, there)).toBe(false);
    expect([...readdirSync(here), ...readdirSync(there)]).toEqual([]);
  });

  test.skipIf(AS_ROOT)("null where one of them is closed to this account, and nothing is left in the other", () => {
    const at = folder();
    for (const name of ["a", "closed"]) mkdirSync(join(at, name));
    chmodSync(join(at, "closed"), 0o500);
    expect(renamesInto(join(at, "a"), join(at, "closed"))).toBeNull();
    expect(renamesInto(join(at, "closed"), join(at, "a"))).toBeNull();
    expect(readdirSync(join(at, "a"))).toEqual([]);
  });
});

describe("copyChecked", () => {
  test("a folder comes whole: what each file holds, its mode and time, an empty folder, a file past the window it is compared by", async () => {
    const at = folder();
    mkdirSync(join(at, "from/deep/empty"), { recursive: true });
    const large = Buffer.alloc(3 * 1024 * 1024 + 17, "nouride ");
    writeFileSync(join(at, "from/deep/large.bin"), large);
    writeFileSync(join(at, "from/none"), "");
    writeFileSync(join(at, "from/run.sh"), "#!/bin/sh\n");
    chmodSync(join(at, "from/run.sh"), 0o750);
    utimesSync(join(at, "from/run.sh"), 1_700_000_000, 1_700_000_123);
    chmodSync(join(at, "from/deep"), 0o710);
    await copyChecked(join(at, "from"), join(at, "to"));
    expect(readFileSync(join(at, "to/deep/large.bin")).equals(large)).toBe(true);
    expect(readdirSync(join(at, "to")).sort()).toEqual(["deep", "none", "run.sh"]);
    expect(readdirSync(join(at, "to/deep")).sort()).toEqual(["empty", "large.bin"]);
    expect([statSync(join(at, "to/run.sh")).mode & 0o7777, statSync(join(at, "to/run.sh")).mtimeMs]).toEqual([0o750, 1_700_000_123_000]);
    expect(statSync(join(at, "to/deep")).mode & 0o7777).toBe(0o710);
  });

  test("what is no file and no folder is an error, not left out: nobody would know the copy was not whole", async () => {
    const at = folder();
    mkdirSync(join(at, "from"));
    symlinkSync("/etc/hostname", join(at, "from/a-link"));
    await expect(copyChecked(join(at, "from"), join(at, "to"))).rejects.toThrow("neither a file nor a folder");
    rmSync(join(at, "to"), { recursive: true });
    rmSync(join(at, "from/a-link"));
    expect(spawnSync("mkfifo", [join(at, "from/a-pipe")]).status).toBe(0);
    await expect(copyChecked(join(at, "from"), join(at, "to"))).rejects.toThrow("neither a file nor a folder");
  });

  test("nothing that stands there already is written over", async () => {
    const at = folder();
    writeFileSync(join(at, "from"), "new");
    writeFileSync(join(at, "to"), "somebody's");
    await expect(copyChecked(join(at, "from"), join(at, "to"))).rejects.toThrow("EEXIST");
    expect(readFileSync(join(at, "to"), "utf8")).toBe("somebody's");
  });
});

describe("the room a copy takes", () => {
  test("is counted in whole pieces, with something for each name", () => {
    const at = folder();
    mkdirSync(join(at, "one/two"), { recursive: true });
    writeFileSync(join(at, "one/small"), "x");
    writeFileSync(join(at, "one/two/larger"), Buffer.alloc(4097));
    expect(roomTaken(join(at, "one"))).toBe(2 * (512 + 4096) + (512 + 4096) + (512 + 8192));
  });

  test("is asked of a disk once, for everything that goes to it", () => {
    const at = folder();
    for (const name of ["a", "b"]) mkdirSync(join(at, name));
    const free = freeDiskBytes(at)!;
    // Each alone fits, and both do not.
    const most = Math.floor(free * 0.7);
    expect(lackingRoom([{ at: join(at, "a"), bytes: most }])).toBeNull();
    expect(lackingRoom([{ at: join(at, "a"), bytes: most }, { at: join(at, "b"), bytes: most }])).toMatchObject({ at: join(at, "a"), wanted: 2 * most });
    expect(lackingRoom([])).toBeNull();
  });

  test.skipIf(!OTHER)("and of two disks apart", () => {
    const [here, there] = [folder(), folder(OTHER!)];
    const wanted = [here, there].map((at) => ({ at, bytes: Math.floor(freeDiskBytes(at)! * 0.7) }));
    expect(lackingRoom(wanted)).toBeNull();
    expect(lackingRoom([wanted[0]!, { at: there, bytes: freeDiskBytes(there)! * 2 }])).toMatchObject({ at: there });
  });
});
