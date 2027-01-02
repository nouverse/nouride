/**
 * What an install holds moved aside and an export's put in its place, whatever disk each part lies on.
 *
 * What is here is only ever renamed, on the disk it lies on: never copied, and never removed. What comes was unpacked
 * on the install's own disk, and what belongs on another is copied there first, beside its place, and read back. Until
 * all of that stands ready nothing of this install was touched, so a copy that runs out of room, or is stopped halfway,
 * leaves everything as it was. From then on there are only renames.
 *
 * Three ways, by where a part lies (`wayOf`). On the install's disk: into the folder that keeps what was here. On
 * another: into a folder of that name on its own disk, one for all that lies there. And where the part itself cannot be
 * renamed, being a disk of its own or under a folder closed to this account: what is in it, into a folder inside it.
 * One that lies in another part goes as that one does, which is moved before it and takes it along.
 *
 * A look that fails is no answer. Putting back removes what stands where nothing was, so a folder that could not be
 * looked at for a moment, and was taken for none, was deleted with all that was in it.
 */

import { basename, copyChecked, dirExists, dirname, ensureDir, entriesIn, isThere, isWritableDir, join, lackingRoom, linkAt, listDir, namesIn, removeEmptyDir, removePath, renamePath, renamesInto, roomTaken } from "@nouride/runtime";
import { createLogger, formatBytes } from "@nouride/shared";
import { keptByImport } from "@/commons/kept-by-import.ts";

const log = createLogger("transfer");

/** One thing an import puts something else in the place of: where it is, and its name in the export and where it is kept. */
export interface Part {
  name: string;
  path: string;
}

/** A disk with too little room for what comes to it: a folder on it, what is wanted there, and what is free. */
export interface LacksRoom {
  at: string;
  wanted: string;
  free: string;
}

interface Way extends Part {
  /** The folder it is kept in, and the one the import's waits in, each by `name`. */
  kept: string;
  ready: string;
  /** Not itself but what is in it is moved: each entry kept by its own name, right in `kept`. */
  inside: boolean;
  /** Whether the import brings one. */
  arrives: boolean;
}

/** What is at `path` is the import's from here on. `kept`: where what stood there is now, or null where nothing did. */
interface Moved {
  path: string;
  kept: string | null;
}

/**
 * A part that others lie in before them, as a memory folder kept in the shared workspace does. Moved aside, it takes
 * along what is in it: moved after them, that was what the import had just put there.
 */
export const outerFirst = <T extends Part>(parts: readonly T[]): T[] => [...parts].sort((a, b) => a.path.length - b.path.length);

/** The name of a folder in which copies wait, beside the one of this name that keeps what was here. */
const arriving = (kept: string): string => `${kept}.arriving`;

/**
 * What stays in a part that is emptied from the inside. A folder an import keeps something in: an earlier one's is where
 * its report says, and this one's are what the entries are moved into. And what a disk has at its root by itself.
 */
const stays = (entry: string): boolean => keptByImport(entry) || entry === "lost+found";

/** Whether something may stand at `path`, for whoever is told where to look for what was kept: a look that fails is a yes. */
export function mayStand(path: string): boolean {
  try {
    return isThere(path);
  } catch {
    return true;
  }
}

/** The nearest folder above `path` that is there. */
function folderAbove(path: string): string {
  const above = dirname(path);
  return dirExists(above) || above === path ? above : folderAbove(above);
}

/** `folder` and the folders in it removed, and no file: one that still holds something stays. */
function removeEmpty(folder: string): void {
  for (const entry of listDir(folder)) if (entry.isDirectory) removeEmpty(join(folder, entry.name));
  removeEmptyDir(folder);
}

export class Moves {
  private readonly ways = new Map<string, Way>();
  private readonly moved: Moved[] = [];

  /**
   * `kept`: a new folder for what is here, on the install's own disk. `staging`: where the import was unpacked. Nothing
   * is copied or moved yet; throws where a part cannot be replaced by this account at all. `renames`: whether one folder
   * is renamed into another, for a test that has no disk to mount.
   */
  constructor(private readonly at: { kept: string; staging: string }, parts: readonly Part[], renames = renamesInto) {
    const tried = new Map<string, boolean | null>();
    const into = (from: string, to: string): boolean | null => {
      const key = `${from}\0${to}`;
      if (!tried.has(key)) tried.set(key, renames(from, to));
      return tried.get(key) ?? null;
    };
    const bases: string[] = [];
    for (const part of outerFirst(parts)) this.ways.set(part.name, { ...this.wayOf(part, into, bases), arrives: isThere(join(at.staging, part.name)) });
  }

  /**
   * `bases`: the folders on other disks that parts are kept under, this one's added to them. The first that will do is
   * taken: one for each disk, and never inside a part that is moved before this one, which would take it along.
   */
  private wayOf(part: Part, into: (from: string, to: string) => boolean | null, bases: string[]): Omit<Way, "arrives"> {
    const { kept, staging } = this.at;
    const above = folderAbove(part.path);
    // A link is moved as the link it is, wherever it leads.
    const itself = linkAt(part.path) === null && dirExists(part.path) ? into(part.path, above) : true;
    const outer = [...this.ways.values()].find((way) => part.path.startsWith(`${way.path}/`));
    if (outer) {
      // Moved along with that one, it would be back at the machine's next start, over what came.
      if (itself === false) throw new Error(`${part.path} cannot be replaced: it is a disk of its own inside ${outer.path}, which is replaced too`);
      // By now its place is in what came for that one: on the disk that lies on, wherever a link led before it.
      if (!outer.inside) return { ...part, kept: outer.kept, ready: outer.ready, inside: false };
      const within = join(outer.path, basename(kept));
      return { ...part, kept: within, ready: arriving(within), inside: false };
    }
    if (itself !== true) {
      if (into(part.path, part.path) !== true) throw new Error(`${part.path} cannot be replaced: this account may not write in it`);
      // A folder that goes to another is written in itself, and one that refuses it stopped the import halfway.
      const closed = (namesIn(part.path) ?? []).filter((entry) => !stays(entry)).map((entry) => join(part.path, entry)).find((path) => linkAt(path) === null && dirExists(path) && !isWritableDir(path));
      if (closed) throw new Error(`${closed} cannot be moved: this account may not write in it`);
      const own = join(part.path, `.${basename(kept)}`);
      return { ...part, kept: own, ready: arriving(own), inside: true };
    }
    const near = into(above, dirname(kept));
    if (near === null) throw new Error(`${part.path} cannot be replaced: this account may not write in ${above}`);
    if (near) return { ...part, kept, ready: staging, inside: false };
    const base = bases.find((one) => into(above, one) === true) ?? above;
    if (!bases.includes(base)) bases.push(base);
    const beside = join(base, basename(kept));
    return { ...part, kept: beside, ready: arriving(beside), inside: false };
  }

  /** The parts the import brings for another disk, which are copied there before anything is moved. */
  private copies(): Way[] {
    return [...this.ways.values()].filter((way) => way.arrives && way.ready !== this.at.staging);
  }

  /** The other disk with too little room for what comes to it, or null. */
  lacking(freeAt?: (folder: string) => number | null): LacksRoom | null {
    const lacks = lackingRoom(this.copies().map((way) => ({ at: folderAbove(way.ready), bytes: roomTaken(join(this.at.staging, way.name)) })), freeAt);
    return lacks && { at: lacks.at, wanted: formatBytes(lacks.wanted), free: formatBytes(lacks.free) };
  }

  /** The folders on other disks that copies wait in. None where everything lies on the install's own. */
  copiedTo(): string[] {
    return [...new Set(this.copies().map((way) => way.ready))];
  }

  /** The folders that keep what is here: the install's own, and each on another disk that has something to keep. */
  keptIn(): string[] {
    const elsewhere = [...this.ways.values()].filter((way) => mayStand(way.inside ? way.kept : join(way.kept, way.name)) || mayStand(way.path)).map((way) => way.kept);
    return [...new Set([this.at.kept, ...elsewhere])];
  }

  /** What comes to other disks copied there and read back. `each` is called before each part. */
  async copy(each: () => void): Promise<void> {
    for (const way of this.copies()) {
      each();
      const to = join(way.ready, way.name);
      ensureDir(dirname(to), 0o700);
      await copyChecked(join(this.at.staging, way.name), to);
    }
  }

  /**
   * What is at a part's place moved to where it is kept. Remembered once it is moved and not before: putting back
   * removes what is at the place, and where a rename was refused that is the only copy.
   */
  aside(name: string): void {
    const way = this.ways.get(name)!;
    const keep = (path: string, kept: string): void => {
      ensureDir(way.kept, 0o700);
      ensureDir(dirname(kept));
      renamePath(path, kept);
      this.moved.push({ path, kept });
    };
    if (!way.inside) {
      if (isThere(way.path)) keep(way.path, join(way.kept, way.name));
      else this.moved.push({ path: way.path, kept: null });
      return;
    }
    for (const { name: entry } of entriesIn(way.path)) if (!stays(entry)) keep(join(way.path, entry), join(way.kept, entry));
  }

  /** The import's put in a part's place, which `aside` left empty. False where it brings none. */
  bring(name: string): boolean {
    const way = this.ways.get(name)!;
    if (!way.arrives) return false;
    const from = join(way.ready, way.name);
    if (!isThere(from)) throw new Error(`what comes to ${way.path} is not there any more: it waited in ${from}`);
    ensureDir(dirname(way.path));
    if (!way.inside) renamePath(from, way.path);
    else
      for (const { name: entry } of entriesIn(from)) {
        const to = join(way.path, entry);
        if (stays(entry) && isThere(to)) continue;
        renamePath(join(from, entry), to);
        this.moved.push({ path: to, kept: null });
      }
    return true;
  }

  /** Everything as it was, the last move first. False where a part could not be: it is then where it was kept. */
  putBack(): boolean {
    let whole = true;
    for (const one of this.moved.reverse()) {
      try {
        // Looked for first: what is at the place is removed only for what is there to take it again.
        if (one.kept !== null && !isThere(one.kept)) throw new Error("it is not where it was kept");
        removePath(one.path);
        if (one.kept !== null) renamePath(one.kept, one.path);
      } catch (err) {
        whole = false;
        log.error("a part of this install could not be put back after a failed import", { path: one.path, kept: one.kept, error: String(err) });
      }
    }
    this.clear();
    // What is left of these is the empty folders things were moved through. A file in one was not put back, and stays.
    if (whole) for (const folder of new Set([this.at.kept, ...[...this.ways.values()].map((way) => way.kept)])) removeEmpty(folder);
    return whole;
  }

  /** The folders copies waited in, with what was not put in its place. */
  clear(): void {
    for (const folder of this.copiedTo()) {
      try {
        removePath(folder);
      } catch (err) {
        log.warn("a copy an import made on another disk could not be removed", { folder, error: String(err) });
      }
    }
  }
}

/** What is said where a disk has too little room for what comes to it. The page words it at its route. */
export const noRoomFor = ({ at, wanted, free }: LacksRoom): string => `There is not enough room on the disk that holds ${at}: this file needs ${wanted} there, and ${free} is free. Free some, then try again.`;
