/**
 * The SQLite a Mac tarball carries as `lib/libsqlite3.dylib`, built by `sqlite-mac.sh` (which says why) once per run
 * and target, into `dist/sqlite/<target>/`. On Linux as on a Mac: a Mac tarball that cannot get one is not made, since
 * one without it starts on macOS 14 and never on 13.
 */

import { existsSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("../..", import.meta.url).pathname;

/** Whether a release target is a Mac's, and carries the library. */
export function carriesSqlite(target: string): boolean {
  return target.startsWith("darwin-");
}

const built = new Map<string, Promise<string>>();

/** The library for a Mac `target`, built once per run; its path. Throws when it cannot be built. */
export function sqliteForMac(target: string): Promise<string> {
  let pending = built.get(target);
  if (!pending) {
    pending = build(target);
    built.set(target, pending);
  }
  return pending;
}

async function build(target: string): Promise<string> {
  const out = join(ROOT, "dist", "sqlite", target, "libsqlite3.dylib");
  const proc = Bun.spawn(["sh", join(ROOT, "scripts/build/sqlite-mac.sh"), target, out], { cwd: ROOT, stdout: "inherit", stderr: "inherit" });
  if ((await proc.exited) !== 0 || !existsSync(out)) throw new Error(`scripts/build/sqlite-mac.sh did not build the SQLite for ${target}`);
  return out;
}
