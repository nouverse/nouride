/**
 * Going back one version on purpose — `nouride update --rollback`.
 *
 * The unit's guard puts the previous build back by itself when a new one does not start (`confirm.ts`). What it
 * cannot catch is a version that starts and is wrong, and the way back from that was "install the older build by
 * hand, then restore a snapshot", with which snapshot left to whoever was reading the docs at the time.
 *
 * Every install keeps the build it replaces in `.nouride-previous/` — `nouride update` and, since 0.7.4,
 * `install.sh` — so putting that back is the easy half. The other is the database: a version that migrated it
 * leaves a schema the older binary refuses to open. The snapshot the new version took just before migrating is the
 * database as the older one left it — a `before-NNN` snapshot, stamped after the build was put aside — so it goes
 * back with the build, and what was written since is said to be lost before anything is touched.
 *
 * And the secrets (0.8.19): a build from before 0.8.19 reads `secrets.json` alone, which the encrypted store replaced.
 * Put back without it, that build ran with no secret at all, and the first one it saved made a `secrets.json` newer
 * than the encrypted store, which coming forward again would read in its place. So they go back with the build, as it
 * reads them; `secrets.enc` stays, and the newer `secrets.json` is what 0.8.19 encrypts again.
 *
 * And a license taken since (`modules/license`): a build from before any edition but Pro could hold one takes it for a
 * Nouride Box's and refuses to start. It is put aside for that build, and the next one that starts beside it takes it back.
 */

import { join, listDir, readTextFileSync, removePath, renamePath, standsAt, statFile, writeBytesSync } from "@nouride/runtime";
import { takenAt, type RestoreOutcome } from "@/db/backup.ts";
import { PENDING_FILE, SWAPPED } from "@/service/update-guard.ts";
import { rememberRollback } from "./confirm.ts";

const PREVIOUS = ".nouride-previous";
/** In `.nouride-previous/`: which version is kept there, which one put it aside, and when. */
const RELEASE_FILE = "release.json";

export interface KeptBuild {
  /** What is in `.nouride-previous/`, but for this file's own record. */
  names: string[];
  /** Its version, when the install that kept it said — `install.sh` does not run the binary it replaces, and installs before 0.7.4 said nothing. */
  version: string | null;
  /** The version that put it aside — the one installed in its place. Unknown for what installs before 0.7.4 kept. */
  by: string | null;
  /** Its edition, where the install that kept it said: a change of edition keeps a build that is often of this same version. */
  edition: string | null;
  /** When it was put aside: a migration's snapshot from after this is this update's. */
  putAsideAt: number;
}

export interface RollbackPlan extends KeptBuild {
  /** The database as the kept build left it, when the update since migrated it; null when it did not. */
  snapshot: { name: string; path: string; at: number } | null;
}

/** Called by an install, beside what it kept: the version and edition it replaced, the version replacing it, and when. */
export function recordKeptBuild(backupDir: string, record: { version: string | null; by: string | null; edition?: string | null }, at = Date.now()): void {
  const text = JSON.stringify({ version: record.version, by: record.by, ...(record.edition ? { edition: record.edition } : {}), at: new Date(at).toISOString() });
  writeBytesSync(join(backupDir, RELEASE_FILE), new TextEncoder().encode(`${text}\n`));
}

/** What `.nouride-previous/` holds, or null when there is nothing to go back to. */
export function keptBuild(installDir: string): KeptBuild | null {
  const dir = join(installDir, PREVIOUS);
  const stat = statFile(dir);
  if (!stat?.isDirectory) return null;
  // Sorted: a directory's order is its filesystem's — ZFS on the live box listed `nouride, dashboard`.
  const names = listDir(dir).map((entry) => entry.name).filter((name) => name !== RELEASE_FILE).sort();
  if (!names.includes("nouride")) return null;
  let record: { version?: unknown; by?: unknown; edition?: unknown; at?: unknown } = {};
  try {
    record = JSON.parse(readTextFileSync(join(dir, RELEASE_FILE))) as typeof record;
  } catch {
    // Kept by an install from before the record: the directory's own time is when it was made.
  }
  const version = (value: unknown) => (typeof value === "string" && /^v?\d+\.\d+\.\d+\S*$/.test(value.trim()) ? value.trim() : null);
  const at = typeof record.at === "string" ? Date.parse(record.at) : Number.NaN;
  const edition = typeof record.edition === "string" && record.edition ? record.edition : null;
  return { names, version: version(record.version), by: version(record.by), edition, putAsideAt: Number.isFinite(at) ? at : stat.mtimeMs };
}

/**
 * The plan: the kept build, and the snapshot the update took as it migrated — the newest `before-NNN` one stamped
 * after the build was put aside. A snapshot taken by hand (`nouride db backup`) is not a migration's and is never
 * picked, and an older update's migration is from before this one. By the stamp in the name, as the backups
 * directory keeps its own chronology, and so to the second. Pure.
 */
export function planRollback(kept: KeptBuild, snapshots: readonly { name: string; path: string; at: number }[]): RollbackPlan {
  const since = Math.floor(kept.putAsideAt / 1000) * 1000;
  const migrated = snapshots
    .filter((snapshot) => snapshot.name.includes("-before-"))
    .map((snapshot) => ({ ...snapshot, at: takenAt(snapshot.name) ?? snapshot.at }))
    .filter((snapshot) => snapshot.at >= since)
    .sort((a, b) => b.at - a.at);
  return { ...kept, snapshot: migrated[0] ?? null };
}

const bare = (version: string) => version.replace(/^v/, "");

/**
 * What a rollback's preview says of what root installed (the root helper, the units), where there is a helper: it
 * stays. The build going back in is served by it, as nothing a helper or a unit serves is ever taken away
 * (`tests/contracts/helper-protocol.test.ts`); and a helper that put an older copy of itself back on a daemon's word
 * would be how a fix in it is undone. Pure.
 */
export function rootPartsOnRollback(helperInstalled: boolean): string | null {
  return helperInstalled ? "what root installed (the root helper, the units) stays as it is: it serves the versions before it too" : null;
}

/** Whether a version is from before `since`. One that is not known is taken for one. */
function before(version: string | null, since: readonly [number, number, number]): boolean {
  const parts = version ? /^v?(\d+)\.(\d+)\.(\d+)/.exec(version.trim()) : null;
  if (!parts) return true;
  for (let i = 0; i < 3; i++) {
    const have = Number(parts[i + 1]);
    if (have !== since[i]) return have < since[i]!;
  }
  return false;
}

/**
 * Whether the build going back in reads its secrets from `secrets.json` alone: one from before the encrypted store,
 * one of unknown version counted, as writing the file for a build that does not need it costs nothing. Pure.
 */
export function readsPlainSecrets(version: string | null): boolean {
  return before(version, [0, 8, 19]);
}

/**
 * Whether the build going back in refuses to start beside a license: one of another edition than Pro, from before they
 * could hold one. An edition that is not known counts: a Pro taken for one runs without its license until it comes
 * forward again, where the other mistake runs nothing at all. Pure.
 */
export function stopsAtLicense(kept: Pick<KeptBuild, "version" | "edition">): boolean {
  return kept.edition !== "pro" && before(kept.version, [0, 8, 72]);
}

/**
 * The kept build's edition: as its record has it, else as the build says it (`said`). An update that recorded a version
 * and no edition is from before one could change it, so what it kept was of the edition that runs now. Not one a
 * rollback kept (`leftBy`, the version last gone back from): a Community that old, gone back to from Pro, came forward
 * by its own rollback, which writes no edition, and read as a Pro it was given a license it does not start beside. Pure.
 */
export function editionKept(kept: Pick<KeptBuild, "version" | "edition">, said: string | null, current: string, leftBy: string | null = null): string | null {
  const byAnUpdate = kept.version !== null && (leftBy === null || bare(leftBy) !== bare(kept.version));
  return kept.edition ?? said ?? (byAnUpdate ? current : null);
}

/**
 * Why this kept build is not the way back from `current`, or null when it is. Pure.
 *
 * A build put aside by another version is from before something else installed this one — a hand copy, or an
 * `install.sh` from before it kept anything — and swapping it in would skip a version and restore a snapshot that
 * version never had. The same version is nothing to go back to, unless it is of the edition this one replaced.
 */
export function rollbackRefusal(plan: KeptBuild, current: string, edition: string): string | null {
  if (plan.by && bare(plan.by) !== bare(current)) {
    return `The build in ${PREVIOUS} was put aside by v${bare(plan.by)}, not by this version (v${bare(current)}): v${bare(current)} was installed some other way, and the build before it was not kept.`;
  }
  if (plan.version && bare(plan.version) === bare(current) && (plan.edition ?? edition) === edition) {
    return `The build in ${PREVIOUS} is v${bare(current)}, this same version: there is nothing older to go back to.`;
  }
  return null;
}

/**
 * Put back the build `.nouride-previous` holds, and keep the one it replaces there instead — so the same call goes
 * forward again. Here and not in the update plugin, as the unit's guard is: the way back has to work in a build that
 * cannot update. Each name is swapped through a third path beside it, and a failure part-way swaps back what it had
 * already swapped: an install left half on each version is a dashboard that does not match its binary.
 */
export function swapBack(installDir: string, move: (from: string, to: string) => void = renamePath): string[] {
  const previous = join(installDir, PREVIOUS);
  const asideOf = (name: string) => join(installDir, `.nouride-swap-${name}`);
  const exchange = (name: string) => {
    const live = join(installDir, name);
    const kept = join(previous, name);
    const aside = asideOf(name);
    // Left by one cut off after its first move, it is the part that ran, and stands nowhere else.
    if (standsAt(aside) && !standsAt(live)) move(aside, live);
    removePath(aside);
    const moved: [from: string, to: string][] = [];
    try {
      for (const [from, to] of [[live, aside], [kept, live], [aside, kept]] as const) {
        if (!standsAt(from)) continue;
        move(from, to);
        moved.push([from, to]);
      }
    } catch (err) {
      try {
        for (const [from, to] of moved.toReversed()) move(to, from);
      } catch {
        // The error being reported is the one that started this; what still stands aside is named with it.
      }
      throw err;
    }
  };
  const swapped: string[] = [];
  // Cut off before its last move: the older part is in place, and the one that ran stands only aside. The names before
  // it were swapped before the cut, and swapping them once more would put half of each version side by side.
  const cut = SWAPPED.findIndex((name) => standsAt(asideOf(name)) && standsAt(join(installDir, name)) && !standsAt(join(previous, name)));
  try {
    for (const [at, name] of SWAPPED.entries()) {
      if (at === cut) move(asideOf(name), join(previous, name));
      if (!standsAt(join(previous, name))) continue;
      if (at <= cut) {
        swapped.push(name);
        continue;
      }
      exchange(name);
      swapped.push(name);
    }
  } catch (err) {
    const stuck: string[] = [];
    for (const name of swapped.toReversed()) {
      try {
        exchange(name);
      } catch {
        if (!standsAt(asideOf(name))) stuck.push(`${join(installDir, name)} is the older one, and the one that ran is at ${join(previous, name)}`);
      }
    }
    for (const name of SWAPPED) if (standsAt(asideOf(name))) stuck.push(`${join(installDir, name)} is at ${asideOf(name)}`);
    const why = err instanceof Error ? err.message : String(err);
    if (stuck.length > 0) throw new Error(`putting the previous build back failed and could not be undone: ${why}. Before restarting, see to this: ${stuck.join("; ")}.`);
    throw new Error(`putting the previous build back failed, and its files were left as they were: ${why}`);
  }
  return swapped;
}

export interface RollbackDeps {
  installDir: string;
  dbPath: string;
  /** The version and edition being left, recorded in its place so a second rollback goes forward again. */
  currentVersion: string;
  currentEdition: string;
  swapBack: (installDir: string) => string[];
  restoreDatabase: (input: { from: string; dbPath: string }) => RestoreOutcome;
  /** The secrets as the build going back in reads them: `secrets.json`, for one before 0.8.19 (`readsPlainSecrets`). */
  plainSecrets?: { path: string; text: string } | null;
  /** Put the license on file aside, and answer how to undo it; for a build that `stopsAtLicense`. */
  putLicenseAside?: (() => (() => void) | null) | undefined;
}

/**
 * Do it, with the daemon stopped. The database first: a snapshot that will not restore leaves everything as it was,
 * where a build swapped first would be an old binary over a database it refuses. Then the secrets as the older build
 * reads them, then the license out of its way, then the build. The version being left is then not taken again by an
 * automatic update (`rememberRollback`; `skipped`), and an update still waiting to be confirmed is not.
 */
export function applyRollback(plan: RollbackPlan, deps: RollbackDeps): { swapped: string[]; restored: RestoreOutcome | null; secrets: boolean; license: boolean; skipped: boolean } {
  let restored: RestoreOutcome | null = null;
  if (plan.snapshot) {
    restored = deps.restoreDatabase({ from: plan.snapshot.path, dbPath: deps.dbPath });
    if (!restored.ok) throw new Error(`the database could not be put back, so nothing was changed: ${restored.error}`);
  }
  let swapped: string[];
  let licenseBack: (() => void) | null = null;
  try {
    if (deps.plainSecrets) writePlainSecrets(deps.plainSecrets.path, deps.plainSecrets.text);
    licenseBack = deps.putLicenseAside?.() ?? null;
    swapped = deps.swapBack(deps.installDir);
  } catch (err) {
    licenseBack?.();
    const undo = restored?.ok && restored.replaced ? ` The database was put back; the one it replaced is at ${restored.replaced}.` : "";
    throw new Error(`${(err instanceof Error ? err.message : String(err)).replace(/\.?$/, ".")}${undo}`);
  }
  // What is kept now is the version just left, put aside by the one going back in.
  recordKeptBuild(join(deps.installDir, PREVIOUS), { version: deps.currentVersion, by: plan.version, edition: deps.currentEdition });
  const pending = join(deps.installDir, PENDING_FILE);
  removePath(pending);
  removePath(`${pending}.attempts`);
  // An edition left says nothing about the release: this edition's own build of it is not one to skip.
  const skipped = (plan.edition ?? deps.currentEdition) === deps.currentEdition;
  if (skipped) rememberRollback(deps.installDir, deps.currentVersion);
  return { swapped, restored, secrets: Boolean(deps.plainSecrets), license: licenseBack !== null, skipped };
}

/**
 * `secrets.json` whole or not at all, and 0600 from its creation: written beside it, then moved over whatever was
 * there (a plain copy older than the encrypted store, which the older build would otherwise read).
 */
function writePlainSecrets(path: string, text: string): void {
  const beside = `${path}.rollback`;
  removePath(beside);
  writeBytesSync(beside, new TextEncoder().encode(text), 0o600);
  renamePath(beside, path);
}
