/**
 * A path looked up without holding the process: a folder on a drive that does not answer (a hard NFS mount gone, a USB
 * disk half unplugged) hangs `realpath` until it does, and a lookup made on the daemon's own thread held every
 * conversation that long. Asked of the system's own threads instead, and given up on after a time.
 */

import { readFileSync, readlinkSync } from "node:fs";
import { realpath } from "node:fs/promises";
import { dirname, resolve } from "node:path";

/**
 * The places (`placeOf`) whose lookup was given up on and still hangs. Each holds one of the runtime's threads until its
 * drive answers: an agent naming several paths under a hung mount used the pool up, and every file operation of the
 * daemon's waited.
 */
const hung = new Set<string>();
/** Each place's lookup on its way, waited on by every path asked under it meanwhile: twenty paths, one lookup. */
const asking = new Map<string, Promise<boolean>>();
/** The places that answered a lookup: still asked once others hang, as they hold no thread for long. */
const answered = new Set<string>();
/** At most this many places left hanging: past it a place never seen to answer is not asked, and said not to answer. */
export const MOST_HANGING = 2;

/** The mount table's text, read once a second at most: every path a call names is placed by it. */
let read: { at: number; text: string } | null = null;
function mountTable(): string {
  if (!read || Date.now() - read.at > 1_000) read = { at: Date.now(), text: readFileSync("/proc/self/mountinfo", "utf8") };
  return read.text;
}

/** The mount points of the table last read, the longest first: every call an agent makes is placed by them. */
let points: { of: string; found: string[] } = { of: "", found: [] };
function mountPoints(table: string): string[] {
  if (points.of !== table) {
    // The fifth field, its spaces and the like written as octal escapes.
    const found = table.split("\n").flatMap((line) => {
      const point = line.split(" ")[4];
      return point ? [point.replace(/\\([0-7]{3})/g, (_, code: string) => String.fromCharCode(parseInt(code, 8)))] : [];
    });
    points = { of: table, found: found.sort((a, b) => b.length - a.length) };
  }
  return points.found;
}

/**
 * The mount `path` is under, by the text of the mount table alone (no mount point is touched, so a hung one holds
 * nothing here): a lookup under the same mount as one still hanging would hang beside it. Its first two folders where
 * there is no mount table to read (a Mac).
 */
export function placeOf(path: string, table: () => string = mountTable): string {
  const at = resolve(path);
  let mounts: string[] = [];
  try {
    mounts = mountPoints(table());
  } catch {
    // No table to read.
  }
  return mounts.find((point) => point === "/" || at === point || at.startsWith(`${point}/`)) ?? at.split("/").slice(0, 3).join("/");
}

/** So many links the system follows on one path. */
const MOST_LINKS = 40;

/**
 * The mount `path` leads to: the one it is under, or where that is the system's own and a link on the way leads to
 * another, that one. Only names on the system's own are read for it, so nothing waits here. A link to a drive that hung
 * had the system's own taken for the one that hangs, and with it every other folder.
 */
function leadsTo(path: string, table: () => string): string {
  let at = resolve(path);
  for (let links = 0; links < MOST_LINKS; links++) {
    const place = placeOf(at, table);
    const past = place === "/" ? pastItsFirstLink(at) : null;
    if (past === null) return place;
    at = past;
  }
  return "/";
}

/** `path` with the first link on it replaced by what that points to, or null where there is none. */
function pastItsFirstLink(path: string): string | null {
  const names = path.split("/");
  for (let upTo = 2; upTo <= names.length; upTo++) {
    const at = names.slice(0, upTo).join("/");
    try {
      return resolve(dirname(at), readlinkSync(at), names.slice(upTo).join("/"));
    } catch (err) {
      // It is there and is no link. Past one that is not there, nothing is.
      if ((err as { code?: string }).code !== "EINVAL") return null;
    }
  }
  return null;
}

/** Whether `path` leads to a mount that is neither the system's own nor the one `dir` is on: a drive that may be away while this runs. */
export function onAnotherDrive(path: string, dir: string, table: () => string = mountTable): boolean {
  const place = leadsTo(path, table);
  return place !== "/" && place !== leadsTo(dir, table);
}

/**
 * Whether `path`, or the nearest folder above it that is there, answered a lookup (`lookUp`) within `ms`. False at once,
 * not asked, under a place whose lookup still hangs, and under a place never seen to answer once `MOST_HANGING` hang;
 * a path under a place being looked up waits for that lookup first. Two hung mounts refused every file tool of every
 * agent, in their own folders too; and one call naming twenty paths under a hung mount started twenty lookups.
 */
export async function lookedUpWithin(path: string, ms: number, lookUp: (path: string) => Promise<unknown> = realpath, table: () => string = mountTable): Promise<boolean> {
  const place = leadsTo(path, table);
  const ahead = asking.get(place);
  if (hung.has(place) || (ahead && !(await ahead)) || hung.has(place)) return false;
  if (hung.size >= MOST_HANGING && !answered.has(place)) return false;
  const look = (async () => {
    for (let at = resolve(path); ; at = dirname(at)) {
      try {
        await lookUp(at);
        return true;
      } catch (err) {
        const code = (err as { code?: string }).code;
        // Not there: the folder above it is what a lookup reaches. Anything else answered, which is all this asks.
        if ((code !== "ENOENT" && code !== "ENOTDIR") || at === dirname(at)) return true;
      }
    }
  })();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<boolean>((done) => {
    timer = setTimeout(() => done(false), ms);
  });
  const within = Promise.race([look, late]);
  if (!asking.has(place)) asking.set(place, within);
  try {
    const said = await within;
    if (said) answered.add(place);
    else {
      // Given up on: its place kept as hanging until it answers, whenever that is.
      hung.add(place);
      void look.finally(() => {
        hung.delete(place);
        answered.add(place);
      });
    }
    return said;
  } finally {
    clearTimeout(timer);
    if (asking.get(place) === within) asking.delete(place);
  }
}
