/**
 * `writeTarGz`: what it writes is read back whole by `extractTarGz` (the reader an import uses) and by the system's own
 * `tar` (what a person opens an export with): folders, an empty one, files of every awkward size, names past the
 * header's hundred bytes, modes. A file that changed under it and a path that leaves the archive are errors.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, truncateSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { extractTarGz } from "../src/tar.ts";
import { writeTarGz, type TarEntry } from "../src/tar-write.ts";

let dir = "";
afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
});

const bytes = (length: number, seed: number) => Uint8Array.from({ length }, (_, n) => (n * 31 + seed) % 251);
const LONG = `packs/${"a-folder-with-a-long-name/".repeat(9)}the file at the end of it.md`;
const ACCENTED = "memory/catatan-é-日本語.md";

/** A source folder and the entries that archive it, with every size a block boundary makes awkward. */
function fixture(): { entries: TarEntry[]; files: Record<string, Uint8Array> } {
  dir = mkdtempSync(join(tmpdir(), "nr-tar-write-"));
  const files: Record<string, Uint8Array> = {
    "data/empty.bin": new Uint8Array(0),
    "data/one.bin": bytes(1, 1),
    "data/block.bin": bytes(512, 2),
    "data/block-and-one.bin": bytes(513, 3),
    "data/many.bin": bytes(70_000, 4),
    [LONG]: bytes(300, 5),
    [ACCENTED]: bytes(40, 6),
  };
  const entries: TarEntry[] = [{ name: "manifest.json", bytes: new TextEncoder().encode('{"format":1}'), mode: 0o600 }, { name: "data", directory: true, mode: 0o750 }, { name: "nothing-in-here", directory: true }];
  let n = 0;
  for (const [name, data] of Object.entries(files)) {
    const from = join(dir, `source-${n++}`);
    writeFileSync(from, data);
    entries.push({ name, from, size: data.length, mode: name === "data/one.bin" ? 0o640 : 0o600, mtimeMs: 1_760_000_000_000 });
  }
  return { entries, files };
}

describe("an archive written here", () => {
  test("is read back whole by the reader an import uses: every file byte for byte, an empty folder, a long name, the modes", async () => {
    const { entries, files } = fixture();
    const out = join(dir, "out.tar.gz");
    const wrote = await writeTarGz(out, entries);
    expect(wrote).toEqual({ files: 8, directories: 2, bytes: Object.values(files).reduce((sum, data) => sum + data.length, 12) });
    expect(statSync(out).mode & 0o777).toBe(0o600);

    const into = join(dir, "back");
    mkdirSync(into);
    expect(await extractTarGz(out, into)).toEqual({ files: 8, directories: 2 });
    for (const [name, data] of Object.entries(files)) expect({ name, same: Buffer.compare(readFileSync(join(into, name)), Buffer.from(data)) === 0 }).toEqual({ name, same: true });
    expect(readFileSync(join(into, "manifest.json"), "utf8")).toBe('{"format":1}');
    expect(readdirSync(join(into, "nothing-in-here"))).toEqual([]);
    expect(statSync(join(into, "data/one.bin")).mode & 0o777).toBe(0o640);
    expect(statSync(join(into, "manifest.json")).mode & 0o777).toBe(0o600);
    expect(statSync(join(into, "data")).mode & 0o777).toBe(0o750);
  });

  test("is opened by the system's own tar, which lists and unpacks the same", async () => {
    const { entries, files } = fixture();
    const out = join(dir, "out.tar.gz");
    await writeTarGz(out, entries);
    const listed = spawnSync("tar", ["tzf", out], { encoding: "utf8" });
    expect(listed.status).toBe(0);
    // A name outside ASCII is listed escaped, each tar its own way: counted here, and read by its name below.
    const plain = (names: string[]) => names.filter((name) => /^[\x20-\x7e]+$/.test(name) && !name.includes("\\")).sort();
    const lines = listed.stdout.trim().split("\n");
    expect(lines).toHaveLength(Object.keys(files).length + 3);
    expect(plain(lines)).toEqual(plain(["manifest.json", "data/", "nothing-in-here/", ...Object.keys(files)]));
    const into = join(dir, "by-tar");
    mkdirSync(into);
    const unpacked = spawnSync("tar", ["xzf", out, "-C", into], { encoding: "utf8" });
    expect(unpacked.stderr).toBe("");
    expect(unpacked.status).toBe(0);
    for (const [name, data] of Object.entries(files)) expect({ name, same: Buffer.compare(readFileSync(join(into, name)), Buffer.from(data)) === 0 }).toEqual({ name, same: true });
  });

  test("says each entry as it is written, in order", async () => {
    const { entries } = fixture();
    const said: string[] = [];
    await writeTarGz(join(dir, "out.tar.gz"), entries, (entry) => said.push(entry.name));
    expect(said).toEqual(entries.map((entry) => entry.name));
  });
});

// An agent's folder while an export of it is made: listed first, read minutes later.
test("a file others go on writing is archived as it is at its turn, and left out once it is gone", async () => {
  const { entries, files } = fixture();
  const file = (name: string) => entries.find((entry) => entry.name === name) as Extract<TarEntry, { from: string }>;
  for (const entry of entries) if ("from" in entry) entry.live = true;
  rmSync(file("data/one.bin").from);
  rmSync(file("data/block.bin").from);
  mkdirSync(file("data/block.bin").from);
  truncateSync(file("data/many.bin").from, 100);
  writeFileSync(file("data/empty.bin").from, bytes(5_000, 9));
  const out = join(dir, "out.tar.gz");
  const said: string[] = [];
  const wrote = await writeTarGz(out, entries, (entry) => said.push(entry.name));
  expect([wrote.files, said.includes("data/one.bin"), said.includes("data/block.bin")]).toEqual([6, false, false]);
  const into = join(dir, "back");
  mkdirSync(into);
  expect(await extractTarGz(out, into)).toEqual({ files: 6, directories: 2 });
  expect(existsSync(join(into, "data/one.bin"))).toBe(false);
  const back = (name: string) => Buffer.from(readFileSync(join(into, name)));
  expect([back("data/many.bin").equals(Buffer.from(files["data/many.bin"]!.subarray(0, 100))), back("data/empty.bin").equals(Buffer.from(bytes(5_000, 9))), back(LONG).equals(Buffer.from(files[LONG]!))]).toEqual([true, true, true]);
  expect(spawnSync("tar", ["tzf", out]).status).toBe(0);
});

// Linux alone names an open file: elsewhere the path is asked twice, and a swap between the two can pass.
test.skipIf(!existsSync("/proc/self/fd"))("a folder swapped for a link and back, over and over, gives nothing of what the link leads to", async () => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), "nr-tar-swap-")));
  const [folder, aside, other] = ["folder", "aside", "other"].map((name) => join(dir, name)) as [string, string, string];
  for (const [at, words] of [[folder, "inside"], [other, "outside"]] as const) {
    mkdirSync(at);
    writeFileSync(join(at, "a.txt"), words);
  }
  const swap = `const fs = require("node:fs"); const [folder, aside, other] = process.argv.slice(-3);
    for (;;) { fs.renameSync(folder, aside); fs.symlinkSync(other, folder); fs.unlinkSync(folder); fs.renameSync(aside, folder); }`;
  const child = spawn(process.execPath, ["-e", swap, folder, aside, other], { stdio: "ignore" });
  const out = join(dir, "out.tar.gz");
  const entries = Array.from({ length: 1_500 }, (_, n): TarEntry => ({ name: `${n}.txt`, from: join(folder, "a.txt"), size: 6, live: true }));
  const wrote = await writeTarGz(out, entries).finally(() => child.kill("SIGKILL"));
  const into = join(dir, "back");
  mkdirSync(into);
  await extractTarGz(out, into);
  const words = new Set(readdirSync(into).map((name) => readFileSync(join(into, name), "utf8")));
  expect([wrote.files > 0, wrote.files < entries.length, [...words]]).toEqual([true, true, ["inside"]]);
}, 30_000);

test("a listed file that is a socket by its turn is left out, not the end of the archive", async () => {
  const { entries } = fixture();
  const one = entries.find((entry) => entry.name === "data/one.bin") as Extract<TarEntry, { from: string }>;
  one.live = true;
  rmSync(one.from);
  // Bound by a short name: a socket's path has a limit of about a hundred characters, which a temp folder can pass.
  const cwd = process.cwd();
  process.chdir(dirname(one.from));
  const server = createServer();
  try {
    await new Promise<void>((done) => server.listen("s", done));
    renameSync("s", one.from);
  } finally {
    process.chdir(cwd);
  }
  const said: string[] = [];
  try {
    await writeTarGz(join(dir, "out.tar.gz"), entries, (entry) => said.push(entry.name));
  } finally {
    server.close();
  }
  expect([said.includes("data/one.bin"), said.length]).toEqual([false, entries.length - 1]);
});

describe("what it refuses", () => {
  test("a file that is shorter than it was measured: the archive would hold a body its header does not describe", async () => {
    const { entries } = fixture();
    const many = entries.find((entry) => entry.name === "data/many.bin") as Extract<TarEntry, { from: string }>;
    truncateSync(many.from, 100);
    await expect(writeTarGz(join(dir, "out.tar.gz"), entries)).rejects.toThrow("changed while it was being archived: 100 of 70000 bytes");
  });

  // A file of Linux's `/sys` says 4096 bytes and holds a few: a log rotated in place between its measure and its end,
  // with no timing to it.
  const SHORT = "/sys/class/net/lo/address";
  test.skipIf(!existsSync(SHORT))("a live file that holds less than it was measured at is filled to its header's size, and the next is read right", async () => {
    fixture();
    const held = readFileSync(SHORT);
    const after = bytes(40, 8);
    const out = join(dir, "out.tar.gz");
    await writeTarGz(out, [{ name: "run.log", from: realpathSync(SHORT), size: held.length, live: true }, { name: "after.bin", bytes: after }]);
    const into = join(dir, "into");
    mkdirSync(into);
    await extractTarGz(out, into);
    const filled = readFileSync(join(into, "run.log"));
    expect([filled.length, filled.subarray(0, held.length).equals(held), filled.subarray(held.length).every((byte) => byte === 0)]).toEqual([statSync(SHORT).size, true, true]);
    expect(new Uint8Array(readFileSync(join(into, "after.bin")))).toEqual(after);
  });

  test("a file that grew is archived at the size it was measured, and the entries after it are read right", async () => {
    const { entries, files } = fixture();
    const one = entries.find((entry) => entry.name === "data/one.bin") as Extract<TarEntry, { from: string }>;
    writeFileSync(one.from, bytes(5_000, 1));
    const out = join(dir, "out.tar.gz");
    await writeTarGz(out, entries);
    const into = join(dir, "back");
    mkdirSync(into);
    await extractTarGz(out, into);
    expect(readFileSync(join(into, "data/one.bin")).length).toBe(1);
    expect(Buffer.compare(readFileSync(join(into, "data/many.bin")), Buffer.from(files["data/many.bin"]!))).toBe(0);
  });

  // The file's error had no listener: unpacking a path that was not there was an uncaught exception, which ends the
  // daemon and, in a test run with its files side by side, left a worker that never answered.
  test("an archive that is not there, or is a folder, is the caller's error to catch", async () => {
    dir = mkdtempSync(join(tmpdir(), "nr-tar-write-"));
    const into = join(dir, "back");
    mkdirSync(into);
    await expect(extractTarGz(join(dir, "never-written.tar.gz"), into)).rejects.toThrow("ENOENT");
    await expect(extractTarGz(into, into)).rejects.toThrow("EISDIR");
    expect(readdirSync(into)).toEqual([]);
  });

  // More than the streams hold, so the writer is waiting for a drain when the file fails.
  const large = () => Array.from({ length: 4 }, (_, n): TarEntry => ({ name: `data/${n}.bin`, bytes: Buffer.alloc(1 << 20, crypto.getRandomValues(new Uint8Array(65_536))) }));

  test("a target that cannot be written is the caller's error, not a wait that never ends", async () => {
    dir = mkdtempSync(join(tmpdir(), "nr-tar-write-"));
    await expect(writeTarGz(dir, large())).rejects.toThrow("EISDIR");
    await expect(writeTarGz(dir, [{ name: "a.txt", bytes: new Uint8Array(1) }])).rejects.toThrow("EISDIR");
  });

  test.skipIf(!existsSync("/dev/full"))("a disk that fills up while it writes is the caller's error too", async () => {
    await expect(writeTarGz("/dev/full", large())).rejects.toThrow("ENOSPC");
  });

  test("a name that leaves the archive, and nothing is left looking whole", async () => {
    dir = mkdtempSync(join(tmpdir(), "nr-tar-write-"));
    for (const name of ["../outside.txt", "/etc/passwd", "packs/../../x"]) {
      await expect(writeTarGz(join(dir, "out.tar.gz"), [{ name, bytes: new Uint8Array(1) }])).rejects.toThrow("is not a path inside the archive");
    }
    const into = join(dir, "back");
    mkdirSync(into);
    await expect(extractTarGz(join(dir, "out.tar.gz"), into)).rejects.toThrow();
    expect(existsSync(join(dir, "outside.txt"))).toBe(false);
  });
});
