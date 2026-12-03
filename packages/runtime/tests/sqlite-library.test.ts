/**
 * A Mac build opens the SQLite it carries beside its binary. macOS 13's own is 3.39.5, and a community user on it
 * installed Nouride and saw `nouride doctor` say "SQLite 3.39.5: needs 3.43 or later": the daemon never started.
 */

import { afterEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bundledSqlite } from "../src/sqlite-library.ts";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function install(withLib: boolean): string {
  // Resolved: a Mac's temp folder is under a link (/var is /private/var), and the library is found beside the real path.
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "sqlite-lib-")));
  dirs.push(dir);
  writeFileSync(join(dir, "nouride"), "");
  if (withLib) {
    mkdirSync(join(dir, "lib"));
    writeFileSync(join(dir, "lib", "libsqlite3.dylib"), "");
  }
  return dir;
}

test("on a Mac, the library beside the binary", () => {
  const dir = install(true);
  expect(bundledSqlite("darwin", join(dir, "nouride"))).toBe(join(dir, "lib", "libsqlite3.dylib"));
});

test("beside the real binary, when the one run is a link to it on PATH", () => {
  const dir = install(true);
  const bin = mkdtempSync(join(tmpdir(), "sqlite-bin-"));
  dirs.push(bin);
  symlinkSync(join(dir, "nouride"), join(bin, "nouride"));
  expect(bundledSqlite("darwin", join(bin, "nouride"))).toBe(join(dir, "lib", "libsqlite3.dylib"));
});

test("the system's where the install carries none, and never on Linux", () => {
  expect(bundledSqlite("darwin", join(install(false), "nouride"))).toBeUndefined();
  expect(bundledSqlite("linux", join(install(true), "nouride"))).toBeUndefined();
});
