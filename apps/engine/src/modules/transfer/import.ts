/**
 * An export brought into this install: opened and checked first, then put in place of what is here.
 *
 * Two steps, so that everything that can refuse does so before anything of this install is touched. `openImport`
 * unpacks the file into a folder of its own and reads it: not an export, damaged, made by a newer Nouride ("Update
 * Nouride first"), its secrets not opened by the passphrase. Only what it hands back can be applied.
 *
 * `applyImport` runs while no daemon has the database open: from the command with the daemon stopped, or as the daemon
 * starts (`boot/staged-import.ts`). It replaces; nothing is merged. Each thing this install holds is first moved into
 * a folder that keeps it, which is the snapshot, and stays there after; then the export's is moved in (`moves.ts`, and
 * how where they lie on different disks). A step that fails moves everything back as it was, in reverse. What the
 * import then does to the database it brought, before any
 * daemon opens it: migrated as an update would, every sign-in ended, the missions at work paused, and the mark that
 * holds connections and automations back until "Go live" (`held.ts`).
 *
 * The places an install names for itself stay this machine's: where its folders are, and where its dashboard listens.
 */

import { databaseVersion, dirExists, ensureDir, extractTarGz, fileExistsSync, join, openWithPassphrase, parseToml, readBytesSync, readTextFileSync, removePath, restrictDatabaseFiles, statFile, WHOLE, writeBytesSync } from "@nouride/runtime";
import { SecretStore, secretsOf, type StoredSecret } from "@nouride/secrets";
import { createLogger, type GlobalConfig } from "@nouride/shared";
import type { ImportReport } from "@nouride/wire";
import { LAST_RUN_FILE, PENDING_FILE } from "@/boot/last-run.ts";
import { DaemonStateStore } from "@/commons/daemon-state.store.ts";
import { verify } from "@/db/backup.ts";
import { rotateDatabaseEpoch } from "@/db/epoch.ts";
import { openAndMigrate } from "@/db/index.ts";
import { FLOOR_SCHEMA, MIGRATIONS } from "@/db/migrations.ts";
import { removeTomlKey, upsertTomlTable } from "@/modules/config/edit.ts";
import { MissionStore } from "@/modules/missions/missions.store.ts";
import type { Mission } from "@/modules/missions/types.ts";
import { EXPORT_FORMAT, placesOf, type ExportManifest } from "./archive.ts";
import { recordImport } from "./held.ts";
import { Moves, noRoomFor, outerFirst, type Part } from "./moves.ts";
import { automationsOn, endEverySignIn } from "./transfer.store.ts";

const log = createLogger("transfer");

/** A write that failed for want of room: the disk, the account's share of it, or the largest file it may make. */
const NO_ROOM = new Set(["ENOSPC", "EDQUOT", "EFBIG"]);

export type ImportRefusal = {
  ok: false;
  why: "not-an-export" | "cut-short" | "no-room" | "no-room-there" | "damaged" | "newer" | "older" | "passphrase";
  /** For the log. */
  error: string;
  /** In everyday words, as the terminal says it; the page's are written at its route, from `why`, but for `no-room-there`. */
  plain: string;
  /** The release that made the file, where it could be read. */
  from?: string;
};

export interface OpenedImport {
  ok: true;
  manifest: ExportManifest;
  /** The folder the file was unpacked into: an install's parts, by their names. */
  staging: string;
  /** Its secrets, opened; null where it holds none. */
  secrets: Record<string, StoredSecret> | null;
}

/**
 * Whether a mission goes on with no person's word: one at work or queued, and one that waits to try its model again or
 * for approvals, which run out while an install is moved. Left as it waited, it was at work here within a minute of the
 * daemon's start, before anyone said "Go live".
 */
const goesOnAlone = (mission: Pick<Mission, "status" | "waitKind">): boolean => mission.status !== "waiting" || mission.waitKind === "retry" || mission.waitKind === "approval";

const refusal = (why: ImportRefusal["why"], error: string, plain: string, from?: string): ImportRefusal => ({ ok: false, why, error, plain, ...(from ? { from } : {}) });

/** `1.2.3` as numbers, a part that is not one as 0: enough to tell an older release from a newer one. */
const numbers = (version: string): number[] => version.split(/[.+-]/).slice(0, 3).map((part) => Number.parseInt(part, 10) || 0);

function newer(theirs: string, ours: string): boolean {
  const [a, b] = [numbers(theirs), numbers(ours)];
  for (let i = 0; i < 3; i += 1) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  return false;
}

/**
 * `file` unpacked into `staging` (emptied first) and checked. Refused, with the staging folder emptied again: a file
 * that is not an export of Nouride or cannot be read to its end; one from a newer release or a newer database than this
 * build knows; one from before the oldest this build starts on; a database that does not check out; and, where it holds
 * secrets, a passphrase that does not open them.
 */
export async function openImport(input: { file: string; staging: string; passphrase?: string | undefined; version: string }): Promise<OpenedImport | ImportRefusal> {
  let from: string | undefined;
  const refuse = (why: ImportRefusal["why"], error: string, plain: string): ImportRefusal => {
    removePath(input.staging);
    return refusal(why, error, plain, from);
  };
  removePath(input.staging);
  ensureDir(input.staging, 0o700);
  try {
    await extractTarGz(input.file, input.staging);
  } catch (err) {
    if (NO_ROOM.has((err as NodeJS.ErrnoException).code ?? "")) {
      return refuse("no-room", `${input.file} could not be unpacked: ${String(err)}`, "There is not enough room on this machine's disk to open the file. Free some, then try again: the file itself may be fine.");
    }
    return refuse("cut-short", `${input.file} could not be unpacked: ${err instanceof Error ? err.message : String(err)}`, "This file could not be read to its end. It may not be an export of Nouride, or it was cut short on its way here.");
  }
  let manifest: ExportManifest;
  try {
    manifest = JSON.parse(readTextFileSync(join(input.staging, "manifest.json"))) as ExportManifest;
    if (manifest.product !== "nouride" || typeof manifest.format !== "number" || typeof manifest.version !== "string") throw new Error("its manifest is not an export's");
  } catch (err) {
    return refuse("not-an-export", `${input.file} is not an export of Nouride: ${err instanceof Error ? err.message : String(err)}`, "This file is not an export of Nouride.");
  }
  from = manifest.version;
  const database = join(input.staging, "data", "nouride.db");
  const schema = databaseVersion(database);
  const newest = MIGRATIONS.at(-1)!.version;
  if (manifest.format > EXPORT_FORMAT || manifest.schema > newest || (schema ?? 0) > newest || newer(manifest.version, input.version)) {
    return refuse("newer", `${input.file} was made by Nouride ${manifest.version} (schema ${manifest.schema}), newer than this one (${input.version}, schema ${newest})`, `Update Nouride first. This file was made by Nouride ${manifest.version}, which is newer than the one running here (${input.version}).`);
  }
  const verdict = statFile(database) ? verify(database) : { ok: false, detail: "it holds no database" };
  if (!verdict.ok || schema === null) return refuse("damaged", `the database in ${input.file} does not check out: ${verdict.detail}`, "The database in this file is damaged. Export again from the old machine.");
  if (schema < FLOOR_SCHEMA) {
    return refuse("older", `${input.file} holds a database this version does not start on (schema ${schema})`, `This file was made by Nouride ${manifest.version}, which is too old to bring in here. Update the old machine first, then export again.`);
  }

  let secrets: Record<string, StoredSecret> | null = null;
  if (manifest.secrets !== null) {
    const sealed = join(input.staging, "secrets.sealed");
    try {
      if (!input.passphrase) throw new Error("no passphrase was given");
      secrets = secretsOf(JSON.parse(new TextDecoder().decode(openWithPassphrase(input.passphrase, readBytesSync(sealed, WHOLE)))) as unknown, sealed);
    } catch (err) {
      return refuse("passphrase", `the secrets in ${input.file} did not open: ${err instanceof Error ? err.message : String(err)}`, "That password does not open this file's secrets. It is the one typed when the file was made.");
    }
  }
  return { ok: true, manifest, staging: input.staging, secrets };
}

/** The keys of `config.toml` that say where this install is and where it listens: this machine's own, never an export's. */
const OWN_PLACES: readonly (readonly [table: string, key: string])[] = [
  ["daemon", "data_dir"],
  ["daemon", "agents_dir"],
  ["daemon", "workspace_dir"],
  ["daemon", "backup_dir"],
  ["memory", "dir"],
  ["dashboard", "host"],
  ["dashboard", "port"],
  ["dashboard", "public_url"],
  ["nougate", "port"],
];

/** An export's config with this machine's own places: each as `here` writes it, and absent where `here` leaves it out. */
export function configForHere(theirs: string, here: string): string {
  const mine = parseToml<Record<string, Record<string, unknown> | undefined>>(here);
  let text = theirs;
  for (const [table, key] of OWN_PLACES) {
    const value = mine[table]?.[key];
    text = typeof value === "string" || typeof value === "number" ? upsertTomlTable(text, table, { [key]: value }) : removeTomlKey(text, table, key);
  }
  return text;
}

/** Every setting whose value reads as a path of this machine and is not there: for the page that says how it went. */
export function missingPlaces(configText: string): { setting: string; path: string }[] {
  const missing: { setting: string; path: string }[] = [];
  const walk = (value: unknown, at: string): void => {
    if (typeof value === "string") {
      if (/^\/[^\s]*$/.test(value) && !value.startsWith("//") && !fileExistsSync(value) && !dirExists(value)) missing.push({ setting: at, path: value });
    } else if (Array.isArray(value)) value.forEach((one, n) => walk(one, `${at}[${n}]`));
    else if (value && typeof value === "object") for (const [key, inner] of Object.entries(value)) walk(inner, at ? `${at}.${key}` : key);
  };
  try {
    walk(parseToml(configText), "");
  } catch {
    // A config that does not parse is said by the daemon as it starts, in its own words.
  }
  return missing;
}

/** What the daemon keeps beside the database about its last run here: another database's is not this one's. */
const ABOUT_THE_DATABASE = ["clean-shutdown.json", LAST_RUN_FILE, PENDING_FILE, "secrets.sealed", "secrets.sealed.for", "approvals-kept.json"];

/** The names the database goes by in an export and where it is kept, its own first. */
const DATABASE = ["", "-wal", "-shm", ".epoch"].map((suffix) => `nouride.db${suffix}`);
const SECRETS = ["secrets.enc", "secrets.json"];

/** Everything an import puts something else in the place of: each place of an export, and what stands in the data folder. */
function partsOf(config: GlobalConfig, configPath: string, folders: boolean): Part[] {
  const data = [...DATABASE, ...ABOUT_THE_DATABASE, ...SECRETS].map((name) => ({ name: `data/${name}`, path: join(config.daemon.dataDir, name) }));
  return [...placesOf(config, configPath, folders), ...data];
}

/**
 * What a person is told where a part of `opened` belongs on another disk, and that disk has too little room for it.
 * Null where there is room. Asked before the word that confirms an import is: nothing of this install is touched.
 */
export function wantsRoom(input: { opened: OpenedImport; config: GlobalConfig; configPath: string; kept: string; freeAt?: ((folder: string) => number | null) | undefined }): string | null {
  const { manifest, staging } = input.opened;
  try {
    const lacks = new Moves({ kept: input.kept, staging }, partsOf(input.config, input.configPath, manifest.folders)).lacking(input.freeAt);
    return lacks && noRoomFor(lacks);
  } catch (err) {
    // A part this account may not replace is said as the import is applied, which then changes nothing.
    log.warn("the room an import needs could not be looked at", { error: String(err) });
    return null;
  }
}

/**
 * How far an import has come, for the note one stopped here leaves: copying to the folders that wait on other disks,
 * with nothing of this install touched, or moving what it holds into the folders that keep it.
 */
export type ImportStage = { copying: string[] } | { kept: string[] };

/** `restored`: whether everything is back as it was. Where it is not, `error` says the folders that keep it. */
export type Applied = { ok: true; report: ImportReport } | { ok: false; error: string; restored: boolean };

/**
 * `opened` put in place of what this install holds. `kept`: a new folder, on the disk the install is on, for what it
 * held. `begins` is told as each of the two stages starts. `before` is called as each step starts, by name: a test's
 * way in to fail one.
 */
export async function applyImport(input: {
  opened: OpenedImport;
  config: GlobalConfig;
  configPath: string;
  kept: string;
  store: { env: Record<string, string | undefined>; layout: NonNullable<Parameters<typeof SecretStore.restore>[3]>["layout"] };
  now?: () => number;
  begins?: (stage: ImportStage) => void;
  before?: (step: string) => void;
}): Promise<Applied> {
  const { opened, config, configPath } = input;
  const { manifest, staging } = opened;
  const data = config.daemon.dataDir;
  const dbPath = join(data, "nouride.db");
  const step = (name: string): void => input.before?.(name);
  let moves: Moves | null = null;

  try {
    // Unpacked and checked, and lost since: without it this install would go on with no database at all.
    if (!statFile(join(staging, "data", DATABASE[0]!))) throw new Error("the database that was unpacked is not there any more");
    moves = new Moves({ kept: input.kept, staging }, partsOf(config, configPath, manifest.folders));
    const lacks = moves.lacking();
    if (lacks) throw new Error(noRoomFor(lacks));
    const copying = moves.copiedTo();
    if (copying.length > 0) input.begins?.({ copying });
    await moves.copy(() => step("copy"));

    input.begins?.({ kept: moves.keptIn() });
    const now = (input.now ?? Date.now)();
    ensureDir(input.kept, 0o700);
    const hereConfig = fileExistsSync(configPath) ? readTextFileSync(configPath) : "";

    step("files");
    for (const place of outerFirst(placesOf(config, configPath, manifest.folders))) {
      moves.aside(place.name);
      if (!moves.bring(place.name) && place.kind === "folder") ensureDir(place.path);
    }

    step("config");
    writeBytesSync(configPath, new TextEncoder().encode(configForHere(fileExistsSync(configPath) ? readTextFileSync(configPath) : "", hereConfig)), 0o600);

    step("database");
    for (const name of [...DATABASE, ...ABOUT_THE_DATABASE]) moves.aside(`data/${name}`);
    moves.bring(`data/${DATABASE[0]}`);
    restrictDatabaseFiles(dbPath);
    rotateDatabaseEpoch(dbPath);
    // The release the database last ran on: this build then brings it forward as it would after an update.
    writeBytesSync(join(data, LAST_RUN_FILE), new TextEncoder().encode(`${manifest.version}\n`));

    step("secrets");
    for (const name of SECRETS) moves.aside(`data/${name}`);
    await SecretStore.restore(data, opened.secrets ?? {}, input.store.env, { layout: input.store.layout });

    step("migrate");
    const db = await openAndMigrate(dbPath);
    let report: ImportReport;
    try {
      step("mark");
      const ended = endEverySignIn(db, now);
      const missions = new MissionStore(db);
      let paused = 0;
      for (const mission of missions.open()) {
        if (!goesOnAlone(mission)) continue;
        // As a person's pause is kept (`person.ts`): it goes on from its checklist when someone says to. Nothing worked on
        // it since the export was made, so its hours stand still from then: counted, a mission gone on with the next
        // morning was at its time limit within a minute.
        const waitingSince = mission.waitingSince ?? manifest.madeAt;
        Object.assign(mission, { status: "waiting", waitKind: "paused", pausedBy: "the import", pausedByAgent: null, reason: "paused by the import: this install was moved to another machine", waitingSince, updatedAt: now });
        missions.save(mission);
        paused += 1;
      }
      const text = readTextFileSync(configPath);
      const elsewhere = moves.keptIn().filter((folder) => folder !== input.kept && dirExists(folder));
      const gateways = parseToml<{ gateways?: Record<string, Record<string, { enabled?: boolean }>> }>(text).gateways ?? {};
      report = {
        at: now,
        from: { version: manifest.version, madeAt: manifest.madeAt },
        agents: manifest.agents,
        secrets: manifest.secrets,
        folders: manifest.folders,
        parts: manifest.parts,
        passed: manifest.passed,
        ended,
        held: {
          connections: Object.entries(gateways).flatMap(([platform, named]) => Object.entries(named).filter(([, one]) => one.enabled === true).map(([name]) => `${platform}:${name}`)),
          automations: automationsOn(db),
          missions: paused,
        },
        missing: missingPlaces(text),
        kept: input.kept,
        ...(elsewhere.length > 0 ? { keptElsewhere: elsewhere } : {}),
        live: false,
      };
      const state = new DaemonStateStore(db);
      // Commands a coding CLI had left running are the other machine's: no agent is told here that a restart stopped them.
      state.set("cli-left-running", "{}");
      recordImport(state, report);
    } finally {
      db.close();
    }
    moves.clear();
    removePath(staging);
    log.info("an export was imported", { from: manifest.version, agents: manifest.agents.length, secrets: manifest.secrets, kept: [input.kept, ...(report.keptElsewhere ?? [])] });
    return { ok: true, report };
  } catch (err) {
    const kept = moves?.keptIn() ?? [];
    const restored = moves?.putBack() ?? true;
    log.error(restored ? "an import failed, and this install was put back as it was" : "an import failed, and not everything could be put back", { error: String(err), restored, ...(restored ? {} : { kept }) });
    const error = err instanceof Error ? err.message : String(err);
    return { ok: false, error: restored ? error : `${error}. What this install held is in ${kept.join(", ")}.`, restored };
  }
}
