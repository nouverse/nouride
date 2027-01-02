import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import * as fs from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, truncateSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { copyFileAtomic, entriesIn, isThere, linkAt, linksIn, namesIn, nearestThere, readTextFileIfExists, resolveWithin, writeFileAtomic, writeTextFileAtomic } from "../src/fs.ts";
import { workOf } from "./wait.ts";

describe("resolveWithin", () => {
  // On macOS /tmp is a symlink to /private/tmp. resolveWithin now resolves symlinks, so the
  // expected output uses the real path of /tmp as the prefix.
  const base = "/tmp/nouride-workspace";
  const realTmp = realpathSync("/tmp");
  const resolvedBase = `${realTmp}/nouride-workspace`;

  test("resolves a plain relative path", () => {
    expect(resolveWithin(base, "notes.md")).toBe(`${resolvedBase}/notes.md`);
    expect(resolveWithin(base, "sub/dir/notes.md")).toBe(`${resolvedBase}/sub/dir/notes.md`);
  });

  test("allows an absolute path that is already inside the base", () => {
    expect(resolveWithin(base, `${base}/notes.md`)).toBe(`${resolvedBase}/notes.md`);
  });

  test("normalizes interior traversal that stays inside", () => {
    expect(resolveWithin(base, "sub/../notes.md")).toBe(`${resolvedBase}/notes.md`);
  });

  test("a name that merely starts with two dots is inside — `..notes.md` was refused as a way out", () => {
    expect(resolveWithin(base, "..notes.md")).toBe(`${resolvedBase}/..notes.md`);
    expect(resolveWithin(base, "..drafts/a.md")).toBe(`${resolvedBase}/..drafts/a.md`);
    expect(() => resolveWithin(base, "../notes.md")).toThrow();
  });

  // This is the sandbox boundary from §7.1 SPEC — every one of these is a way a
  // model-supplied path could try to read outside the agent's workspace.
  test.each([
    ["parent traversal", "../secrets.txt"],
    ["deep traversal", "../../../../etc/passwd"],
    ["traversal after a valid segment", "sub/../../../etc/passwd"],
    ["absolute path elsewhere", "/etc/passwd"],
    ["sibling with a shared prefix", "/tmp/nouride-workspace-evil/x"],
  ])("refuses %s", (_label, candidate) => {
    expect(() => resolveWithin(base, candidate)).toThrow(/escapes workspace/);
  });
});

describe("a path that is not there yet", () => {
  let dir = "";
  beforeEach(() => {
    dir = realpathSync(mkdtempSync(join(tmpdir(), "nr-far-")));
    mkdirSync(join(dir, "kept", "one", "two"), { recursive: true });
    writeFileSync(join(dir, "kept", "file"), "x");
    symlinkSync("kept", join(dir, "link"));
    symlinkSync("..", join(dir, "kept", "up"));
    symlinkSync(tmpdir(), join(dir, "out"));
    symlinkSync("nowhere", join(dir, "gone"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  test("is where its nearest folder that is there leads, every link over it followed", () => {
    for (const rest of ["new", "new/a", "new/a/b/c/d/e/f"]) {
      for (const [over, leads] of [["", ""], ["link", "kept"], ["link/one", "kept/one"], ["link/one/two", "kept/one/two"], ["link/up/link/one", "kept/one"], ["gone", "gone"], ["link/file", "kept/file"]] as const) {
        expect(resolveWithin(dir, join(over, rest))).toBe(join(dir, leads, rest));
      }
      expect(() => resolveWithin(dir, join("out", rest))).toThrow(/escapes workspace/);
    }
    expect(["kept/one/x/y", "kept/file/x", "gone/x", "link/one/two", "nowhere"].map((path) => nearestThere(join(dir, path)))).toEqual(["kept/one", "kept/file", "", "link/one/two", ""].map((path) => join(dir, path)));
    expect(["/", "/nowhere-at-all", "/nowhere-at-all/x/y"].map((path) => nearestThere(path))).toEqual(["/", "/", "/"]);
  });

  test("costs little however many folders it names: each was asked for, with the whole path over it", () => {
    const rest = "a/".repeat(50_000);
    expect(workOf(() => expect(resolveWithin(dir, `link/one/${rest}x.md`) === join(dir, "kept/one", rest, "x.md")).toBe(true))).toBeLessThan(300);
  });
});

describe("escapes", () => {
  test("is `..` itself, `..` and a separator, or an absolute path — never a name that starts with two dots", async () => {
    const { escapes } = await import("../src/path.ts");
    expect(["..", "../x", "../../x", "/elsewhere"].map(escapes)).toEqual([true, true, true, true]);
    expect(["", "x", "..x", "..creds/token.json", "a/../b"].map(escapes)).toEqual([false, false, false, false, false]);
  });
});

describe("a look at what is in a folder", () => {
  let dir = "";
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "nouride-look-"));
    writeFileSync(join(dir, "notes.md"), "x");
    symlinkSync("../elsewhere", join(dir, "link"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  test("says where a link leads as it was written, that anything else is none, and that nothing is there", () => {
    expect(["link", "notes.md", ".", "missing", "missing/link", "notes.md/link"].map((name) => linkAt(join(dir, name)))).toEqual(["../elsewhere", null, null, undefined, undefined, undefined]);
  });

  test("names what is in it, and nothing where there is no such folder", () => {
    expect(namesIn(dir)?.toSorted()).toEqual(["link", "notes.md"]);
    expect(["missing", "notes.md", "link"].map((name) => namesIn(join(dir, name)))).toEqual([[], [], []]);
    expect(["", "missing", "notes.md", "link"].map((name) => linksIn(join(dir, name)))).toEqual([["link"], [], [], []]);
  });

  test("is empty, or a path has nothing at it, only where nothing is there: what cannot be seen throws", () => {
    expect(entriesIn(dir).map(({ name, isFile }) => [name, isFile]).toSorted()).toEqual([["link", false], ["notes.md", true]]);
    expect(["missing", "missing/deeper", "notes.md"].map((name) => entriesIn(join(dir, name)))).toEqual([[], [], []]);
    // `link` leads nowhere, and is there.
    expect(["", "notes.md", "link", "missing", "notes.md/deeper"].map((name) => isThere(join(dir, name)))).toEqual([true, true, true, false, false]);
    symlinkSync("round", join(dir, "round"));
    for (const look of [() => entriesIn(join(dir, "round")), () => isThere(join(dir, "round", "deeper"))]) expect(look).toThrow("ELOOP");
    unlinkSync(join(dir, "round"));
  });

  test.skipIf(process.getuid?.() === 0)("tells one that may not be read from one with nothing in it", () => {
    mkdirSync(join(dir, "closed"), { mode: 0o300 });
    expect(namesIn(join(dir, "closed"))).toBeNull();
    expect(() => entriesIn(join(dir, "closed"))).toThrow("EACCES");
    chmodSync(join(dir, "closed"), 0o700);
    expect(namesIn(join(dir, "closed"))).toEqual([]);
  });
});

/**
 * An atomic write that reaches the disk. A rename can land before the data it points at: after a power cut the name
 * held zero bytes, and a `secrets.json` that empty opened as no secrets at all (0.8.17). What is synced, and when, is
 * read off the calls into `node:fs`: a power cut itself cannot be staged in a test.
 */
describe("an atomic write syncs the new file before the rename and its folder after", () => {
  const dirs: string[] = [];
  const spies: { mockRestore(): void }[] = [];
  afterEach(() => {
    for (const spy of spies.splice(0)) spy.mockRestore();
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  /** The syncs and renames of one write, in order: the temp file, the folder, or the rename. */
  function recorded(dir: string, failSync: "temp" | "folder" | null = null): string[] {
    const steps: string[] = [];
    const paths = new Map<number, string>();
    const [open, fsync, rename] = [fs.openSync, fs.fsyncSync, fs.renameSync];
    const what = (path: string) => (path === dir ? "folder" : path.endsWith(".tmp") ? "temp" : path);
    spies.push(
      spyOn(fs, "openSync").mockImplementation(((path: string, ...rest: never[]) => {
        const fd = (open as (...args: unknown[]) => number)(path, ...rest);
        paths.set(fd, String(path));
        return fd;
      }) as typeof fs.openSync),
      spyOn(fs, "fsyncSync").mockImplementation((fd: number) => {
        const step = what(paths.get(fd) ?? "");
        steps.push(`sync ${step}`);
        if (step === failSync) throw Object.assign(new Error(`EIO: i/o error, fsync`), { code: "EIO" });
        fsync(fd);
      }),
      spyOn(fs, "renameSync").mockImplementation((from: fs.PathLike, to: fs.PathLike) => {
        steps.push("rename");
        rename(from, to);
      }),
    );
    return steps;
  }

  function fresh(): string {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), "nouride-durable-")));
    dirs.push(dir);
    return dir;
  }

  test.each([
    ["writeTextFileAtomic", (path: string) => writeTextFileAtomic(path, "new\n")],
    ["writeTextFileAtomic with a mode", (path: string) => writeTextFileAtomic(path, "new\n", { mode: 0o600 })],
    ["writeFileAtomic", (path: string) => writeFileAtomic(path, new TextEncoder().encode("new\n"))],
    ["copyFileAtomic", (path: string) => {
      writeFileSync(`${path}.source`, "new\n");
      copyFileAtomic(`${path}.source`, path);
    }],
  ])("%s", async (_writer, write) => {
    const dir = fresh();
    const path = join(dir, "secrets.json");
    writeFileSync(path, "old\n");
    const steps = recorded(dir);
    await write(path);
    expect(steps).toEqual(["sync temp", "rename", "sync folder"]);
    expect(readFileSync(path, "utf8")).toBe("new\n");
  });

  test("a folder that cannot be synced is not an error: the write is as atomic as it was", async () => {
    const dir = fresh();
    const path = join(dir, "secrets.json");
    recorded(dir, "folder");
    await writeTextFileAtomic(path, "new\n");
    expect(readFileSync(path, "utf8")).toBe("new\n");
  });

  test("a new file that cannot be synced is: the old one stays whole, and no temp file is left", async () => {
    const dir = fresh();
    const path = join(dir, "secrets.json");
    writeFileSync(path, "old\n");
    const steps = recorded(dir, "temp");
    await expect(writeTextFileAtomic(path, "new\n")).rejects.toThrow(/EIO/);
    expect(steps).toEqual(["sync temp"]);
    expect(readFileSync(path, "utf8")).toBe("old\n");
    expect(readdirSync(dir)).toEqual(["secrets.json"]);
  });
});

describe("a copy of what is no plain file", () => {
  test("is refused in words and leaves nothing: a pipe held the whole process until somebody wrote to it", () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), "nr-copied-")));
    const pipe = join(dir, "pipe");
    expect(spawnSync("mkfifo", [pipe]).status).toBe(0);
    // Whoever waits for the pipe all the same is let go after a moment, so that this test ends either way.
    const opener = spawn("sh", ["-c", 'sleep 1; : > "$0"', pipe], { stdio: "ignore" });
    try {
      expect(() => copyFileAtomic(pipe, join(dir, "copies", "pipe"))).toThrow("pipe is not a plain file, so it is not copied");
      expect(() => copyFileAtomic("/dev/zero", join(dir, "copies", "zero"))).toThrow("/dev/zero is not a plain file, so it is not copied");
      expect(readdirSync(dir)).toEqual(["pipe"]);
    } finally {
      opener.kill();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("the space on the disk a folder is on", () => {
  test("a folder that is there says its filesystem's size and what is free; one that is not says nothing, never 0", async () => {
    const { diskSpace, freeDiskBytes } = await import("../src/fs.ts");
    const here = diskSpace(import.meta.dir);
    expect(here).not.toBeNull();
    expect(here!.totalBytes).toBeGreaterThan(0);
    expect(here!.freeBytes).toBeGreaterThanOrEqual(0);
    expect(here!.freeBytes).toBeLessThanOrEqual(here!.totalBytes);
    // The same count of free bytes the boot's own check reads.
    expect(Math.abs(here!.freeBytes - freeDiskBytes(import.meta.dir)!)).toBeLessThan(here!.totalBytes * 0.05);
    expect(diskSpace("/no/such/folder/anywhere")).toBeNull();
  });
});

describe("a text file that may not be there", () => {
  test("is its text, through a link too, and null where there is no file of that name", async () => {
    const dir = mkdtempSync(join(tmpdir(), "nr-optional-"));
    try {
      writeFileSync(join(dir, "notes.md"), "a line, é\n");
      symlinkSync("notes.md", join(dir, "link.md"));
      symlinkSync("gone.md", join(dir, "dangling.md"));
      symlinkSync("/dev/zero", join(dir, "endless.md"));
      expect([await readTextFileIfExists(join(dir, "notes.md")), await readTextFileIfExists(join(dir, "link.md"), 11)]).toEqual(["a line, é\n", "a line, é\n"]);
      for (const name of ["missing.md", "dangling.md", "endless.md", "."]) expect([name, await readTextFileIfExists(join(dir, name))]).toEqual([name, null]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("is empty where it says so: a link to what the system has of this process shows nothing of it", async () => {
    const dir = mkdtempSync(join(tmpdir(), "nr-optional-"));
    try {
      writeFileSync(join(dir, "empty.md"), "");
      writeFileSync(join(dir, "marked.md"), "\uFEFFa line");
      symlinkSync("/proc/self/environ", join(dir, "environment.md"));
      const there = process.platform === "linux" ? ["empty.md", "environment.md"] : ["empty.md"];
      for (const name of there) expect([name, await readTextFileIfExists(join(dir, name))]).toEqual([name, ""]);
      expect(await readTextFileIfExists(join(dir, "marked.md"))).toBe("a line");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("is one that is there and may not be read, where null would say there is none", async () => {
    const dir = mkdtempSync(join(tmpdir(), "nr-optional-"));
    try {
      writeFileSync(join(dir, "closed.md"), "a line\n");
      chmodSync(join(dir, "closed.md"), 0);
      mkdirSync(join(dir, "shut"));
      writeFileSync(join(dir, "shut", "in.md"), "a line\n");
      chmodSync(join(dir, "shut"), 0);
      // Root reads both.
      const [closed, shut] = process.getuid?.() === 0 ? ["a line\n", "a line\n"] : ["EACCES", null];
      expect(await readTextFileIfExists(join(dir, "closed.md")).catch((err) => (err as { code?: string }).code)).toBe(closed);
      expect(await readTextFileIfExists(join(dir, "shut", "in.md"))).toBe(shut);
    } finally {
      chmodSync(join(dir, "shut"), 0o700);
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("is not waited for where a pipe is put in its place between the look at it and the reading", async () => {
    const dir = mkdtempSync(join(tmpdir(), "nr-optional-"));
    writeFileSync(join(dir, "file"), "a line\n");
    expect(spawnSync("mkfifo", [join(dir, "pipe")]).status).toBe(0);
    // It ends by itself, also where the reading does not and this test runs out of its time.
    const swaps = `const { linkSync, renameSync } = require("node:fs"); process.chdir(${JSON.stringify(dir)}); const until = Date.now() + 25_000; for (let n = 0; Date.now() < until; n++) for (const one of ["pipe", "file"]) { linkSync(one, "next"); renameSync("next", "notes.md"); if (n === 1) process.stdout.write("on"); }`;
    const other = spawn(process.execPath, ["-e", swaps], { stdio: ["ignore", "pipe", "ignore"] });
    try {
      await new Promise((going) => other.stdout.once("data", going));
      const ends = new Map<string | null, number>();
      for (let read = 0; read < 3_000; read++) {
        const end = await readTextFileIfExists(join(dir, "notes.md")).catch((err) => (/ is a pipe and no file/.test(String(err)) ? "said to be a pipe" : String(err)));
        ends.set(end, (ends.get(end) ?? 0) + 1);
      }
      expect([...ends.keys()].sort()).toEqual(["a line\n", "said to be a pipe"]);
    } finally {
      other.kill();
      rmSync(dir, { recursive: true, force: true });
    }
  }, 30_000);

  test("is refused in words where it is a pipe, which was waited for, or longer than its reader takes", async () => {
    const dir = mkdtempSync(join(tmpdir(), "nr-optional-"));
    try {
      expect(spawnSync("mkfifo", [join(dir, "pipe.md")]).status).toBe(0);
      await expect(readTextFileIfExists(join(dir, "pipe.md"))).rejects.toThrow("pipe.md is a pipe and no file, so it is not read");
      writeFileSync(join(dir, "long.md"), "a line\n");
      truncateSync(join(dir, "long.md"), 20 * 1024 * 1024);
      await expect(readTextFileIfExists(join(dir, "long.md"), 1024 * 1024)).rejects.toThrow("long.md is 20.0MB, more than the 1.0MB read at once");
      expect((await readTextFileIfExists(join(dir, "long.md")))?.length).toBe(20 * 1024 * 1024);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
