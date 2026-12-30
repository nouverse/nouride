/**
 * `globFiles` beneath a folder with one in it that may not be listed. The runtime's own walk ends there and hands over
 * nothing of what it had not yet reached, so the adapter walks it itself: held here to finding exactly what the
 * runtime's walk finds in the same tree without the closed folder.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { globFiles } from "@nouride/runtime";

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "nr-glob-"));
  for (const file of ["top.ts", ".env", "a/.env", "a/.hid/x/1.ts", "a/b/2.ts", "a/b/[x].ts", "a/b/c/3.md", ".github/workflows/ci.yml", ".github/.deep/z.yml", "docs/read me.md"]) {
    mkdirSync(join(root, file, ".."), { recursive: true });
    writeFileSync(join(root, file), "");
  }
  symlinkSync(join(root, "top.ts"), join(root, "link.ts"));
  symlinkSync(join(root, "a"), join(root, "linked"));
});
afterEach(() => {
  for (const folder of ["shut", "a/shut"]) {
    try {
      chmodSync(join(root, folder), 0o700);
    } catch {
      // Not made by this test.
    }
  }
  rmSync(root, { recursive: true, force: true });
});

const shut = (folder: string) => {
  mkdirSync(join(root, folder));
  chmodSync(join(root, folder), 0o000);
};
/** As a path, however a pattern wrote it: `./a/x` is `a/x`. */
const found = async (pattern: string, limit = 100) => (await globFiles(pattern, root, limit)).paths.map((path) => join(path)).sort();

describe("a folder that may not be listed", () => {
  // Root lists any folder.
  test.skipIf(process.getuid?.() === 0)("is passed over: every pattern finds what it did without it", async () => {
    const patterns = ["**/*", "**/*.ts", "*", ".*", "**", "**/.env", ".github/**/*", ".github/**", "{a,.github}/**/*", "{a,docs}/*", "a/*/2.ts", "a/b/", "./a/**/*.ts", "a//b/*.ts", "a/**/", "a/b/\\[x\\].ts", "**/[x].ts", "docs/read me.md", "*/*", "a/b/*", "**/b/**/*.md", "nothing/**"];
    const before = await Promise.all(patterns.map((pattern) => found(pattern)));
    expect(before.map((paths) => paths.length)).toEqual([5, 3, 1, 1, 5, 2, 1, 1, 3, 1, 1, 0, 2, 2, 0, 1, 0, 1, 1, 2, 1, 0]);
    shut("shut");
    shut("a/shut");
    for (const [at, pattern] of patterns.entries()) expect([pattern, await found(pattern)]).toEqual([pattern, before[at]!]);
  });

  test.skipIf(process.getuid?.() === 0)("is named, wherever it stands, and the limit still holds", async () => {
    shut("shut");
    shut("a/shut");
    const all = await globFiles("**/*", root, 100);
    expect([all.truncated, all.unread?.sort()]).toEqual([false, ["a/shut", "shut"]]);
    // Not one the pattern does not go into.
    expect((await globFiles("docs/**/*", root, 100)).unread).toBeUndefined();
    expect((await globFiles("a/**/*.ts", root, 100)).unread).toEqual(["a/shut"]);
    const few = await globFiles("**/*", root, 2);
    expect([few.paths.length, few.truncated]).toEqual([2, true]);
    expect(await globFiles("**/*", join(root, "shut"), 100)).toEqual({ paths: [], truncated: false, unread: ["."] });
  });
});

describe("what stands outside the folder", () => {
  test("is never found: neither by `..` nor from the disk's root", async () => {
    for (const pattern of ["../*", "../../**/*.ts", "docs/../*.ts", "\\.\\./*", `${root}/*`, `${root}/a/b/2.ts`]) expect([pattern, await globFiles(pattern, join(root, "a", "b"), 100)]).toEqual([pattern, { paths: [], truncated: false }]);
  });

  test("a folder that is not there, or a file in its place, has nothing in it", async () => {
    expect(await globFiles("**/*", join(root, "gone"), 100)).toEqual({ paths: [], truncated: false });
    expect(await globFiles("**/*", join(root, "top.ts"), 100)).toEqual({ paths: [], truncated: false });
  });
});
