/**
 * A guest link's own things: its row, and the copy of the artifact's folder it opens.
 *
 * - **The row** (`artifact_shares`): the link's id, which artifact, when it ends, its password's hash, whether it was
 *   revoked and by whom, how often it was opened. The id is 128 random bits and is kept as it is, so the artifact's
 *   page can show the link again to copy; whoever reads the database reads the dashboard's sessions too.
 * - **The copy**: every file of the artifact's folder as it was when the link was made, in a folder of the daemon's
 *   own data, named by a hash of the id. A later change to the artifact does not change it. Each file is read as the
 *   agent (`readUnder`), so a copy never holds more than the agent could read; a link in the folder, a file whose
 *   name starts with a dot, a file the files listing hides, a file of a kind a page is not given and what a check of
 *   the page wrote there (`CHECK_DREW`) are left where they are. Where agents run as the daemon's own user (an install with no helper), an agent can write the daemon's
 *   data, the copy with it: the copy is out of an agent's reach only where the agents have users of their own.
 * - **Nothing a guest reads is hidden for them.** The dashboard hides a stored secret in what it shows a member; a
 *   copy is checked when it is made: a stored secret found in any file, as it is or encoded (base64, hex, a URL's
 *   escapes), refuses the link and names the file. It is checked again for every value the secret store comes to
 *   hold after (`hideStored`): the value is hidden in the copy's own files, and a link whose copy cannot be cleared
 *   of it is revoked.
 */

import { base64Url, dirname, ensureDir, hashPassword, join, linkTarget, listDir, randomBytes, readFileBytes, readUnder, removePath, renamePath, sha256Text, statFile, writeBytesSync, writeFileAtomic, type SqliteDb } from "@nouride/runtime";
import { maskSecrets } from "@nouride/secrets";
import { createLogger } from "@nouride/shared";
import { egressValues } from "@/commons/egress.ts";
import { CARD_PICTURE, pageKind } from "../artifact-pages.ts";
import type { ArtifactPlace } from "./artifact-place.ts";
import { FILE_MAX, holdsWords, PAGE_MAX, servedType } from "./artifact-folder.ts";
import { leftOut } from "./system-files.ts";

type Placed = Extract<ArtifactPlace, { ok: true }>;

const log = createLogger("artifact-shares");

/** How long a link may last, in days: the server takes no other, and works out the end itself. */
export const SHARE_DAYS = [1, 7, 14] as const;
/**
 * What a copy holds at most (`copyBytes`, in `files` files), what every live link's copy holds together (`allBytes`),
 * and how many links are live in an install (`live`) and of one artifact (`each`). Choices.
 */
export const SHARE_CAPS = { copyBytes: 100 * 1024 * 1024, files: 2000, allBytes: 1024 * 1024 * 1024, live: 200, each: 20 };
const MB = 1024 * 1024;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface ShareRow {
  id: string;
  agent: string;
  path: string;
  title: string;
  createdAt: number;
  createdBy: string;
  expiresAt: number;
  passwordHash: string | null;
  passwordGen: number;
  copyBytes: number;
  fileCount: number;
  revokedAt: number | null;
  revokedBy: string | null;
  opened: number;
  lastOpenedAt: number | null;
}

interface Stored {
  id: string;
  agent_id: string;
  path: string;
  title: string;
  created_at: number;
  created_by: string;
  expires_at: number;
  password_hash: string | null;
  password_gen: number;
  copy_bytes: number;
  file_count: number;
  revoked_at: number | null;
  revoked_by: string | null;
  opened: number;
  last_opened_at: number | null;
}

const rowOf = (one: Stored): ShareRow => ({
  id: one.id,
  agent: one.agent_id,
  path: one.path,
  title: one.title,
  createdAt: one.created_at,
  createdBy: one.created_by,
  expiresAt: one.expires_at,
  passwordHash: one.password_hash,
  passwordGen: one.password_gen,
  copyBytes: one.copy_bytes,
  fileCount: one.file_count,
  revokedAt: one.revoked_at,
  revokedBy: one.revoked_by,
  opened: one.opened,
  lastOpenedAt: one.last_opened_at,
});

/** One file that goes into a copy, by its path in the artifact's folder. */
export interface Going {
  path: string;
  bytes: number;
}

/** What a link of this artifact would carry: the files that go, and the ones that stay with why. */
export interface Goes {
  files: Going[];
  bytes: number;
  left: { path: string; why: string }[];
}

/**
 * Why no link was made, as a kind and its number or file: the route says it in a person's words.
 * `days`: not a length a link may have. `live`, `each`: as many live links as there may be, on the install or of this
 * artifact. `page`: the page itself does not go. `files`, `large`, `all`: more files, megabytes, or megabytes with the
 * other live links, than may be kept. `unread`, `secret`: a file that could not be read, or that holds a stored secret.
 */
export type NotMade =
  | { ok: false; status: 422; why: "days" | "page" }
  | { ok: false; status: 409; why: "live" | "each"; most: number }
  | { ok: false; status: 413; why: "files" | "large" | "all"; most: number }
  | { ok: false; status: 422; why: "unread" | "secret"; file: string };

export type Made = { ok: true; row: ShareRow } | NotMade;

/**
 * What a skill's check of a page writes, where an agent had it write into the artifact's folder: its findings
 * (`check.json`) and, by the names its scripts give them, the pictures it drew to be read (a screen at a width, whole,
 * window by window, with its findings outlined, in a device; a deck's or a carousel's slides, their sheet, their PDF
 * and their notes). They are the agent's working files, and went to a guest with the page.
 */
const CHECK_FOUND = "check.json";
const CHECK_DREW = /(?:-(?:desktop|mobile|tablet)(?:-dark)?(?:-\d+|-check)?|-(?:phone|laptop|devices)|^(?:slide|check)-\d+|^sheet)\.png$|^(?:deck|carousel)\.pdf$|^notes\.md$/;
const CHECKS = "written by a check of the page, not part of it";
/** The picture of the page on its card in the dashboard (`routes/artifacts.ts`), beside the pages: the dashboard's, not the page's. */
const CARDS = "the picture on the page's card in the dashboard, not part of the page";

/**
 * The files of an artifact's folder, as the daemon lists them: regular files only, no link followed, nothing whose
 * name starts with a dot, nothing the files listing hides. A page outside a folder of its own is a folder of that one
 * page, as it is when it is opened on the dashboard. A check's own files stay, and are named with why: a folder under
 * the artifact's that holds a check's findings is the check's, all of it; beside the pages themselves, where a page's
 * own files are too, only the findings and the pictures named as a check names them, and only where its findings are.
 */
export function goesOf(place: Placed): Goes {
  const goes: Goes = { files: [], bytes: 0, left: [] };
  const own = place.folder.startsWith("artifacts/");
  const root = place.folder ? join(place.under, place.folder) : place.under;
  const take = (rel: string, checks = false) => {
    const stat = linkTarget(join(root, rel)) === null ? statFile(join(root, rel)) : null;
    if (!stat || stat.isDirectory) return;
    const isPage = pageKind(rel) === "html";
    if (checks) goes.left.push({ path: rel, why: CHECKS });
    else if (rel === CARD_PICTURE) goes.left.push({ path: rel, why: CARDS });
    else if (!servedType(rel)) goes.left.push({ path: rel, why: "not a kind of file a page uses" });
    else if (stat.size > (isPage ? PAGE_MAX : FILE_MAX)) goes.left.push({ path: rel, why: isPage ? "a page larger than 2 MB" : "larger than 25 MB" });
    else {
      goes.files.push({ path: rel, bytes: stat.size });
      goes.bytes += stat.size;
    }
  };
  const walk = (dir: string, depth: number, checks: boolean) => {
    if (depth > 16) return;
    const entries = listDir(join(root, dir)).sort((a, b) => a.name.localeCompare(b.name));
    const found = entries.some((entry) => entry.isFile && entry.name === CHECK_FOUND);
    const all = checks || (found && dir !== "");
    for (const entry of entries) {
      const rel = dir ? `${dir}/${entry.name}` : entry.name;
      if (entry.name.startsWith(".") || leftOut(`workspace/private/${place.agent}/${place.folder}/${rel}`)) continue;
      if (entry.isDirectory) walk(rel, depth + 1, all);
      else if (entry.isFile) take(rel, all || (found && (entry.name === CHECK_FOUND || CHECK_DREW.test(entry.name))));
    }
  };
  if (own) walk("", 0, false);
  else take(place.name);
  return goes;
}

/** Each way a value may be written in a file: as it is, in hex, with a URL's escapes, and in base64 at each of its three alignments. */
function needles(value: string): Buffer[] {
  const raw = Buffer.from(value);
  const out = [raw, Buffer.from(raw.toString("hex")), Buffer.from(raw.toString("hex").toUpperCase())];
  const escaped = encodeURIComponent(value);
  if (escaped !== value) out.push(Buffer.from(escaped));
  for (let lead = 0; lead < 3; lead++) {
    // With `lead` bytes before it, the value's own characters start after the ones that mix in what came before, and
    // stop before the ones that mix in what comes after.
    const whole = Buffer.concat([Buffer.alloc(lead), raw]).toString("base64").replace(/(?<!=)=+$/, "");
    const from = Math.ceil((lead * 8) / 6);
    const to = Math.floor(((lead + raw.length) * 8) / 6);
    const middle = whole.slice(from, to);
    if (middle.length >= 8) out.push(Buffer.from(middle), Buffer.from(middle.replace(/\+/g, "-").replace(/\//g, "_")));
  }
  return out;
}

/** Whether `bytes` holds one of the stored secrets, in any of the ways `needles` writes it. */
export function holdsSecret(bytes: Uint8Array, known: Record<string, string>): boolean {
  const hay = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return Object.values(egressValues(known)).some((value) => needles(value).some((needle) => hay.includes(needle)));
}

/** The name a link is given in a log or the audit: never the link itself. */
export const linkName = (id: string): string => sha256Text(id).slice(0, 12);

/** Who revoked a link whose copy holds a secret stored after it was made, where the value could not be hidden. */
export const REVOKED_FOR_SECRET = "a secret stored after the link was made";

/** Every file under `dir`, by its path there. A copy holds regular files only. */
function filesUnder(dir: string, under = ""): string[] {
  return listDir(join(dir, under)).flatMap((entry) => {
    const rel = under ? `${under}/${entry.name}` : entry.name;
    return entry.isDirectory ? filesUnder(dir, rel) : entry.isFile ? [rel] : [];
  });
}

/** What stands in a stored value's place in a copy, where the dashboard's mark for a member names the secret. */
const UNNAMED = "secret";

/**
 * A file of words with each of `known` hidden as the dashboard hides it for a member (`maskSecrets`, by the whole
 * value), but for the secret's name: a guest is nobody to learn what an install keeps, and a name says it
 * (`STRIPE_LIVE_KEY`). Null where the bytes are not the text they would be written back as.
 */
function wordsHidden(bytes: Uint8Array, known: Record<string, string>): Buffer | null {
  try {
    const words = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
    return Buffer.from(maskSecrets(words, known, { whole: true, as: UNNAMED }));
  } catch {
    return null;
  }
}

/** The values of `now` that `before` did not hold under that name. */
function storedSince(before: Record<string, string>, now: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(now).filter(([name, value]) => before[name] !== value));
}

export interface SharesOptions {
  db: SqliteDb;
  /** The daemon's data folder: the copies are in `shares/` there. */
  dataDir: string;
  now?: () => number;
  /** How a link's password is hashed: a test gives a cheap one. */
  hash?: (password: string) => Promise<string>;
  /** Smaller limits, for a test. */
  caps?: Partial<typeof SHARE_CAPS>;
}

export class ArtifactShareStore {
  /** The copies being written now, by their folder's name: a sweep leaves them alone. */
  private readonly making = new Set<string>();
  /** How often a live copy's files were written again: what was made from a copy and kept is made again after. */
  rewritten = 0;
  /** The look for stored secrets that runs now, and those behind it: each begins when the one before has ended. */
  private looking: Promise<unknown> = Promise.resolve();

  constructor(private readonly options: SharesOptions) {}

  private now(): number {
    return this.options.now?.() ?? Date.now();
  }

  private get root(): string {
    return join(this.options.dataDir, "shares");
  }

  /** Where a link's copy is: named by a hash of the id, so a listing of the folder gives no link away. */
  copyDir(id: string): string {
    return join(this.root, sha256Text(id).slice(0, 32));
  }

  byId(id: string): ShareRow | null {
    const row = this.options.db.prepare<Stored>("SELECT * FROM artifact_shares WHERE id = ?").get(id);
    return row ? rowOf(row) : null;
  }

  /** A link that still opens: not revoked, not ended. */
  live(id: string): ShareRow | null {
    const row = this.byId(id);
    return row && row.revokedAt === null && row.expiresAt > this.now() ? row : null;
  }

  /** The live links of one artifact, newest first; of every artifact with no agent named. */
  liveOf(agent?: string, path?: string): ShareRow[] {
    const all = this.options.db.prepare<Stored>("SELECT * FROM artifact_shares WHERE revoked_at IS NULL AND expires_at > ? ORDER BY created_at DESC").all(this.now()).map(rowOf);
    return agent === undefined ? all : all.filter((one) => one.agent === agent && one.path === path);
  }

  /**
   * A link made: the copy written beside the others under a name of its own, then moved into place, then its row. A
   * stored secret in any file, a copy past its size, or one link too many refuses it, with why.
   */
  async create(input: { place: Placed; title: string; days: number; password?: string; by: string; known: () => Record<string, string> }): Promise<Made> {
    const { place } = input;
    let known = input.known();
    if (!SHARE_DAYS.includes(input.days as (typeof SHARE_DAYS)[number])) return { ok: false, status: 422, why: "days" };
    const caps = { ...SHARE_CAPS, ...this.options.caps };
    const tooLarge: Made = { ok: false, status: 413, why: "large", most: Math.round(caps.copyBytes / MB) };
    const live = this.liveOf();
    if (live.length >= caps.live) return { ok: false, status: 409, why: "live", most: caps.live };
    if (live.filter((one) => one.agent === place.agent && one.path === place.path).length >= caps.each) return { ok: false, status: 409, why: "each", most: caps.each };
    const goes = goesOf(place);
    if (!goes.files.some((one) => one.path === place.name)) return { ok: false, status: 422, why: "page" };
    if (goes.files.length > caps.files) return { ok: false, status: 413, why: "files", most: caps.files };
    if (goes.bytes > caps.copyBytes) return tooLarge;
    const tooMuch: Made = { ok: false, status: 413, why: "all", most: Math.round(caps.allBytes / MB) };
    if (live.reduce((sum, one) => sum + one.copyBytes, 0) + goes.bytes > caps.allBytes) return tooMuch;

    const id = base64Url(randomBytes(16));
    const final = this.copyDir(id);
    const staging = `${final}.making`;
    const names = [sha256Text(id).slice(0, 32), `${sha256Text(id).slice(0, 32)}.making`];
    for (const name of names) this.making.add(name);
    ensureDir(staging, 0o700);
    try {
      let bytes = 0;
      for (const one of goes.files) {
        const path = place.folder ? `${place.folder}/${one.path}` : one.path;
        // A file is read up to the size it was listed at, so the copy holds no more than was weighed above: one that
        // grew since is not read, and nothing is shared.
        const [read] = await readUnder(place.agent, { under: place.under, paths: [path], maxBytes: one.bytes });
        if (!read || !("bytes" in read)) return { ok: false, status: 422, why: "unread", file: one.path };
        if (holdsSecret(read.bytes, known)) return { ok: false, status: 422, why: "secret", file: one.path };
        const to = join(staging, one.path);
        ensureDir(dirname(to), 0o700);
        writeBytesSync(to, read.bytes, 0o600);
        bytes += read.bytes.byteLength;
      }
      const hash = input.password ? await (this.options.hash ?? hashPassword)(input.password) : null;
      // A secret stored while the copy was written is looked for in it here, until none was stored during a look.
      // From the last look to the row nothing waits, and the store's own search (`hideStored`) reads the rows after.
      for (let since = storedSince(known, input.known()); Object.keys(since).length > 0; since = storedSince(known, input.known())) {
        known = { ...known, ...since };
        for (const one of goes.files) {
          if (holdsSecret(await readFileBytes(join(staging, one.path)), since)) return { ok: false, status: 422, why: "secret", file: one.path };
        }
      }
      // Another link may have been made while this one was copied: the counts are read again where its row is written.
      const now = this.now();
      const others = this.liveOf();
      if (others.length >= caps.live) return { ok: false, status: 409, why: "live", most: caps.live };
      if (others.filter((one) => one.agent === place.agent && one.path === place.path).length >= caps.each) return { ok: false, status: 409, why: "each", most: caps.each };
      if (others.reduce((sum, one) => sum + one.copyBytes, 0) + bytes > caps.allBytes) return tooMuch;
      renamePath(staging, final);
      this.options.db
        .prepare("INSERT INTO artifact_shares (id, agent_id, path, title, created_at, created_by, expires_at, password_hash, copy_bytes, file_count) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .run(id, place.agent, place.path, input.title, now, input.by, now + input.days * DAY_MS, hash, bytes, goes.files.length);
      return { ok: true, row: this.byId(id)! };
    } finally {
      removePath(staging);
      for (const name of names) this.making.delete(name);
    }
  }

  /** Revoked: the row is marked first, so nothing more is served, and the copy removed after. False where it was not live. */
  revoke(id: string, by: string): boolean {
    const done = this.options.db.prepare("UPDATE artifact_shares SET revoked_at = ?, revoked_by = ? WHERE id = ? AND revoked_at IS NULL AND expires_at > ?").run(this.now(), by, id, this.now());
    removePath(this.copyDir(id));
    return done.changes > 0;
  }

  /**
   * Values the secret store has come to hold (`values`, by name), looked for in every live copy as a link's files are
   * when it is made. In a file of words the value is replaced by what the dashboard shows a member in its place. A
   * link whose copy holds it still (encoded another way, or in a file that is no text) or could not be looked
   * through is revoked: it could not be made as it is now. The links whose copy changed, and the links revoked.
   *
   * One look after the other: two at once read a file that holds a value of each before either wrote it back, each
   * wrote it with its own value hidden, and the one written last put the other's value back.
   */
  hideStored(values: Record<string, string>): Promise<{ hidden: ShareRow[]; revoked: ShareRow[] }> {
    const look = this.looking.then(() => this.hideNow(values));
    this.looking = look.catch(() => undefined);
    return look;
  }

  private async hideNow(values: Record<string, string>): Promise<{ hidden: ShareRow[]; revoked: ShareRow[] }> {
    const known = egressValues(values);
    const found: { hidden: ShareRow[]; revoked: ShareRow[] } = { hidden: [], revoked: [] };
    if (Object.keys(known).length === 0) return found;
    for (const row of this.liveOf()) {
      const copy = await this.hideIn(row, known).catch((err: unknown) => {
        log.warn("a guest link's copy could not be looked through for a stored secret", { error: String(err) });
        return "holds" as const;
      });
      if (copy === "hidden") found.hidden.push(row);
      if (copy === "holds" && this.revoke(row.id, REVOKED_FOR_SECRET)) found.revoked.push(row);
    }
    if (found.hidden.length > 0) this.rewritten++;
    return found;
  }

  /** One live copy looked through for `known`: `clean` with none of them, `hidden` once each is, `holds` where one stays. */
  private async hideIn(row: ShareRow, known: Record<string, string>): Promise<"clean" | "hidden" | "holds"> {
    const dir = this.copyDir(row.id);
    const again: { path: string; bytes: Buffer; grew: number }[] = [];
    for (const path of filesUnder(dir)) {
      const bytes = await readFileBytes(join(dir, path));
      if (!holdsSecret(bytes, known)) continue;
      const hidden = holdsWords(path) ? wordsHidden(bytes, known) : null;
      if (!hidden || holdsSecret(hidden, known)) return "holds";
      again.push({ path, bytes: hidden, grew: hidden.byteLength - bytes.byteLength });
    }
    if (again.length === 0) return "clean";
    for (const one of again) await writeFileAtomic(join(dir, one.path), one.bytes, { mode: 0o600 });
    this.options.db.prepare("UPDATE artifact_shares SET copy_bytes = copy_bytes + ? WHERE id = ?").run(again.reduce((sum, one) => sum + one.grew, 0), row.id);
    return "hidden";
  }

  /** One more opening of a link, counted. */
  countOpened(id: string): void {
    this.options.db.prepare("UPDATE artifact_shares SET opened = opened + 1, last_opened_at = ? WHERE id = ?").run(this.now(), id);
  }

  /**
   * What is left behind, removed: the links of an agent that is no longer there are revoked, and every folder under
   * `shares/` that no live link names (an ended link's copy, a copy cut off while it was made) is deleted.
   *
   * No agent at all is a folder of agents that could not be read, not every agent removed: no link ends for it, since a
   * revoked one never comes back.
   */
  sweep(agentsThere: ReadonlySet<string>): { revoked: number; removed: number } {
    let revoked = 0;
    for (const one of this.liveOf()) if (agentsThere.size > 0 && !agentsThere.has(one.agent) && this.revoke(one.id, "the agent was removed")) revoked++;
    const kept = new Set(this.liveOf().map((one) => sha256Text(one.id).slice(0, 32)));
    let removed = 0;
    for (const entry of listDir(this.root)) {
      if (kept.has(entry.name) || this.making.has(entry.name)) continue;
      removePath(join(this.root, entry.name));
      removed++;
    }
    return { revoked, removed };
  }
}
