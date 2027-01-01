import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, mkdtempSync, readFileSync, rmSync, symlinkSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readBytesSync, readPlainTextFile, readTextFileSync, sha256File, WHOLE } from "../src/read-at-once.ts";

describe("a file that is read while everything else waits", () => {
  let dir = "";
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "nouride-at-once-"));
    writeFileSync(join(dir, "notes.md"), "a line, é\n");
    symlinkSync("notes.md", join(dir, "link.md"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  test("is read whole, through a link too, and one that is not there says so", () => {
    for (const name of ["notes.md", "link.md"]) {
      expect([readTextFileSync(join(dir, name)), new TextDecoder().decode(readBytesSync(join(dir, name)))]).toEqual(["a line, é\n", "a line, é\n"]);
      expect(sha256File(join(dir, name), 1_024)).toBe(createHash("sha256").update("a line, é\n").digest("hex"));
    }
    for (const read of [readTextFileSync, readBytesSync]) {
      expect(() => read(join(dir, "missing.md"))).toThrow("ENOENT");
      expect(() => read(dir)).toThrow("EISDIR");
    }
    expect([sha256File(join(dir, "missing.md"), 1_024), sha256File(dir, WHOLE)]).toEqual([null, null]);
  });

  test("is none where it is a pipe, which nobody waits for", () => {
    expect(spawnSync("mkfifo", [join(dir, "pipe")]).status).toBe(0);
    symlinkSync("pipe", join(dir, "to-pipe"));
    // Nothing else runs here while somebody waits: this one lets them go after a while, so that it is told.
    const late = spawn("sh", ["-c", "sleep 3; while [ -p pipe ]; do : > pipe; done"], { cwd: dir, stdio: "ignore" });
    const began = performance.now();
    try {
      for (const name of ["pipe", "to-pipe"]) {
        expect(() => readTextFileSync(join(dir, name))).toThrow("is a pipe and no file");
        expect(() => readBytesSync(join(dir, name))).toThrow("is a pipe and no file");
        expect(sha256File(join(dir, name), WHOLE)).toBeNull();
      }
      expect(performance.now() - began).toBeLessThan(2_500);
    } finally {
      late.kill("SIGKILL");
    }
  });

  test("is none where it has no end, and an empty one where it is the device that is", () => {
    symlinkSync("/dev/zero", join(dir, "endless"));
    symlinkSync("/dev/null", join(dir, "nothing"));
    expect(() => readTextFileSync(join(dir, "endless"))).toThrow("goes on without an end");
    expect(() => readBytesSync(join(dir, "endless"))).toThrow("goes on without an end");
    expect(sha256File(join(dir, "endless"), WHOLE)).toBeNull();
    expect([readTextFileSync(join(dir, "nothing")), readBytesSync(join(dir, "nothing")).length]).toEqual(["", 0]);
  });

  test("is not read where it is longer than its reader said, or than anything read like this where nobody said", () => {
    const at = join(dir, "notes.md");
    expect([readTextFileSync(at, 11), sha256File(at, 11)]).toEqual(["a line, é\n", expect.any(String)]);
    expect(() => readTextFileSync(at, 10)).toThrow("is 11B, more than the 10B read at once, so it is not read");
    expect([() => readBytesSync(at, 10)].map((read) => expect(read).toThrow("more than the 10B"))).toHaveLength(1);
    expect(sha256File(at, 10)).toBeNull();
    // As long as a file says it is, with nothing of it on the disk but its first line.
    truncateSync(at, 1536 * 1024 * 1024);
    const began = performance.now();
    for (const read of [readTextFileSync, readBytesSync]) expect(() => read(at)).toThrow("is 1.5GB, more than the 16.0MB read at once");
    expect(performance.now() - began).toBeLessThan(200);
    truncateSync(at, 16 * 1024 * 1024);
    expect([readTextFileSync(at).length, readBytesSync(at).length]).toEqual([16 * 1024 * 1024 - 1, 16 * 1024 * 1024]);
    // One byte more is too much, but not for who takes it whole.
    appendFileSync(at, "!");
    expect(() => readTextFileSync(at)).toThrow("read at once");
    expect([readTextFileSync(at, WHOLE).endsWith("\0!"), readBytesSync(at, WHOLE).at(-1)]).toEqual([true, 33]);
  });

  // Their length is not known before they are read: the system says none.
  test.skipIf(process.platform !== "linux")("is read to its end where the system makes it up", () => {
    expect(readTextFileSync("/proc/self/status")).toContain("VmRSS");
    expect(readBytesSync("/proc/self/status").length).toBeGreaterThan(500);
    // Longer than what is read of it first.
    const mounts = readTextFileSync("/proc/self/mountinfo");
    expect([mounts.length, mounts]).toEqual([expect.any(Number), readFileSync("/proc/self/mountinfo", "utf8")]);
    // One of them has a line for every page of memory there could be.
    expect(() => readBytesSync("/proc/self/pagemap")).toThrow("goes on without an end");
  });
});

describe("readPlainTextFile", () => {
  // A file in a folder another user writes, read with the daemon's rights: never through a link or from a device.
  test("a plain file is read, and one that is not there is null", () => {
    const dir = mkdtempSync(join(tmpdir(), "nouride-plain-"));
    try {
      writeFileSync(join(dir, "AGENTS.md"), "the person's lines");
      expect(readPlainTextFile(join(dir, "AGENTS.md"), 1024)).toBe("the person's lines");
      expect(readPlainTextFile(join(dir, "missing.md"), 1024)).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("a link, a pipe and a file past its size are refused, not read", () => {
    const dir = mkdtempSync(join(tmpdir(), "nouride-plain-"));
    try {
      writeFileSync(join(dir, "elsewhere.txt"), "not this folder's");
      symlinkSync(join(dir, "elsewhere.txt"), join(dir, "linked.md"));
      expect(() => readPlainTextFile(join(dir, "linked.md"), 1024)).toThrow("is a link");
      expect(spawnSync("mkfifo", [join(dir, "pipe.md")]).status).toBe(0);
      expect(() => readPlainTextFile(join(dir, "pipe.md"), 1024)).toThrow("is not a plain file");
      writeFileSync(join(dir, "big.md"), "x".repeat(2048));
      expect(() => readPlainTextFile(join(dir, "big.md"), 1024)).toThrow("more than the 1024");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
