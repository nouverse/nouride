/**
 * Which SQLite `bun:sqlite` runs on.
 *
 * On Linux Bun carries its own. On a Mac it opens the system's, whose version is the macOS release's: 3.39.5 on
 * macOS 13, below the 3.43 the schema needs (`missingCapabilities` in the engine's `db/index.ts`), so a Mac on 13 or
 * older could install Nouride and never start it. A Mac build carries its own beside the binary
 * (`lib/libsqlite3.dylib`, `scripts/build/sqlite-mac.sh`), and it is used wherever it is there. A build run from
 * source, or one whose install has no `lib/` yet, runs on the system's, as before.
 */

import { Database } from "bun:sqlite";
import { realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { statFile } from "./fs.ts";

/** Where a Mac build's own SQLite sits, relative to the binary. `install.sh` and `nouride update` carry `lib/`. */
const BESIDE_THE_BINARY = join("lib", "libsqlite3.dylib");

/** The library a process on `platform` whose binary is `binary` should open, or undefined for the system's. */
export function bundledSqlite(platform: string, binary: string, exists: (path: string) => boolean = (path) => statFile(path) !== null): string | undefined {
  if (platform !== "darwin") return undefined;
  let real = binary;
  try {
    // The binary on PATH is a link to the install's: `lib/` is beside the real one.
    real = realpathSync(binary);
  } catch {
    // A binary that cannot be resolved is read where it was named.
  }
  const path = join(dirname(real), BESIDE_THE_BINARY);
  return exists(path) ? path : undefined;
}

let chosen: string | null | undefined;

/**
 * Point `bun:sqlite` at the build's own SQLite, once, before the first database is opened: Bun loads the library with
 * the first one and cannot change it after. Every `new Database` in this package goes through here.
 */
export function chooseSqlite(): void {
  if (chosen !== undefined) return;
  // `os.platform()` would be the machine's, which is what is wanted, but a Linux build carries no `lib/` and a Mac build
  // runs only on a Mac: the compiled-in platform answers the same, and costs no call.
  const path = bundledSqlite(process.platform, process.execPath);
  chosen = path ?? null;
  if (path) Database.setCustomSQLite(path);
}

/** The SQLite this process opened: the build's own, by path, or undefined for the system's. For `nouride doctor`. */
export function sqliteLibrary(): string | undefined {
  chooseSqlite();
  return chosen ?? undefined;
}
