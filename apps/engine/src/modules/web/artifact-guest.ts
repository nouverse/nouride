/**
 * A guest link, as whoever has its address opens it. No account, and nothing of the dashboard's session:
 *
 *   GET  /s/artifacts/<id>                    the page around the artifact, or the page that asks for its password
 *   POST /s/artifacts/<id>   password=…       the password given: a visit begun, and sent back to the page
 *   GET  /s/artifacts/<id>/<visit>/<file>     a file of the link's copy: the page and what it loads; with `?drawn`,
 *                                             a page that is markdown or a table, drawn for the frame
 *
 * Mounted outside `/api`, beside the webhooks, so it is never behind the session's check and never reads its cookie.
 *
 * A **visit** is what the copy's files are asked with: a token in the address that says until when, signed with a key
 * this daemon makes when it starts and keeps nowhere (a restart ends every visit; the link itself still opens). A link
 * with no password gives one to whoever opens it; a link with one gives it for the password, and keeps it in a cookie
 * of that link's own path so a reload does not ask again. Every file is checked again against the link's row, so a
 * revoke or the link's end stops a frame that is already open. The files are served by the folder's one handler
 * (`control/artifact-folder.ts`) under a guest's policy: the page runs with no origin of its own and loads only its
 * own folder.
 *
 * An unknown, an ended and a revoked link get one answer, the same in status, words and headers, and no cookie. The
 * id is never written to a log.
 */

import type { Context, Hono } from "hono";
import { base64Url, deriveKey, join, linkTarget, randomBytes, randomHex, readFileBytes, statFile, timingSafeEqual, verifyPassword, type ReadOne } from "@nouride/runtime";
import { createLogger } from "@nouride/shared";
import { backoff } from "@nouride/rate-limit";
import { DRAWN, GONE_PAGE, GUEST_PATH, passwordPage, shellPage, shellPolicy } from "./artifact-guest-page.ts";
import { guestSources } from "./artifact-guest-sources.ts";
import { markdownPage, notDrawnPage, tablePage, wordsPolicy } from "./artifact-guest-words.ts";
import { pageKind, type PageKind } from "./artifact-pages.ts";
import { bodyOf } from "./body.ts";
import { folderSources } from "./control/artifact-policy.ts";
import { PAGE_MAX, partsOf, restOf, serveFile, type Folder } from "./control/artifact-folder.ts";
import type { ArtifactShareStore, ShareRow } from "./control/artifact-share.store.ts";
import { secureCookies } from "./control/guard.ts";

const log = createLogger("artifact-guest");

/** A link's id as it is made: 128 bits in base64url. Anything else is not looked up. */
const ID = /^[A-Za-z0-9_-]{22}$/;
/** A visit: when it ends (base 36) and eight characters of its own, then its signature. Letters, digits, `-` and `_` only: it is part of a policy's path. */
const VISIT = /^([0-9a-z]{8,11}[0-9a-f]{8})([A-Za-z0-9_-]{43})$/;
const VISIT_MS = 12 * 60 * 60 * 1000;
const VISIT_COOKIE = "nouride_visit";
/**
 * A password is checked for at most two guests at once, with this many more waiting, and for one link two at a time:
 * past either the answer is "busy". A link's own slow-down is waited out before a place is taken, so the guesses at
 * one link keep nobody from another.
 */
const CHECKS_AT_ONCE = 2;
const CHECKS_WAITING = 8;
const CHECKS_A_LINK = 2;
/** What the files being sent to guests may hold in memory together: past it a file answers "busy" until one is sent. */
const HELD_MOST = 64 * 1024 * 1024;
/** After a wrong password a link's next check waits, from a quarter second doubling up to this: slowed, never locked. */
const SLOWEST_MS = 4000;

/** What every page here carries, whatever it is. The policy is each answer's own. */
const PAGE_HEADERS: Record<string, string> = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Robots-Tag": "noindex, nofollow",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Permissions-Policy": "accelerometer=(), ambient-light-sensor=(), autoplay=(), bluetooth=(), camera=(), clipboard-read=(), clipboard-write=(), display-capture=(), encrypted-media=(), fullscreen=(), geolocation=(), gyroscope=(), hid=(), idle-detection=(), magnetometer=(), microphone=(), midi=(), payment=(), publickey-credentials-get=(), screen-wake-lock=(), serial=(), usb=(), xr-spatial-tracking=()",
};

const gone = () => new Response(GONE_PAGE, { status: 404, headers: { ...PAGE_HEADERS, "Content-Security-Policy": shellPolicy("0", [], false) } });

export interface GuestDeps {
  shares: ArtifactShareStore;
  publicUrl: () => string;
  /** Whether an agent is still there: a removed agent's links open nothing. */
  agentThere: (agent: string) => boolean;
  now?: () => number;
  /** The password's check: a test gives a cheap one. */
  verify?: (password: string, hash: string) => Promise<boolean>;
  /** How a slowed check waits: a test gives one that does not. */
  wait?: (ms: number) => Promise<void>;
  /** What guests' files may hold at once, in bytes: a test gives a small one. */
  heldMost?: number;
}

/** No room for one more file just now. */
class Busy extends Error {
  override name = "Busy";
}
const BUSY = () => new Response("Too many people are opening shared pages just now. Try again in a moment.", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "Retry-After": "5" } });

/**
 * A link's copy as a folder: regular files only, read from the daemon's own data. `take` is asked for a file's size
 * before it is read, and throws `Busy` where there is no room for it.
 */
function copyFolder(dir: string, take?: (bytes: number) => void): Folder {
  return {
    read: async (parts, maxBytes): Promise<ReadOne> => {
      const path = join(dir, ...parts);
      const stat = linkTarget(path) === null ? statFile(path) : null;
      if (!stat) return { why: "missing" };
      if (stat.isDirectory) return { why: "not-a-file" };
      if (stat.size > maxBytes) return { why: "too-large" };
      take?.(stat.size);
      return { bytes: await readFileBytes(path) };
    },
  };
}

/** The page a link shares, by its file's name in the copy, and what it is drawn as. A row is made only of a page. */
const pageOf = (row: ShareRow): { name: string; kind: PageKind } => {
  const name = row.path.split("/").at(-1)!;
  return { name, kind: pageKind(name) ?? "html" };
};

/**
 * A page that is markdown or a table, drawn for the guest's frame from the file in the copy: a page that is too large
 * to draw, or cannot be read, says so and leaves the band's Download.
 */
async function drawnPage(folder: Folder, row: ShareRow): Promise<Response> {
  const { name, kind } = pageOf(row);
  const nonce = randomHex(16);
  const read = await folder.read([name], PAGE_MAX);
  const words = "bytes" in read ? new TextDecoder("utf-8", { fatal: false }).decode(read.bytes) : null;
  const large = "why" in read && read.why === "too-large";
  const html = words === null ? notDrawnPage(nonce, row.title, large ? "This file is too large to show here. Download it to read it." : "This file could not be read.") : kind === "table" ? tablePage(nonce, row.title, words) : markdownPage(nonce, row.title, words);
  return new Response(html, { status: words !== null ? 200 : large ? 413 : 404, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "private, no-store", "Content-Security-Policy": wordsPolicy(nonce) } });
}

/** An answer whose body says when it has been sent or given up: until then its bytes are held. */
function sentThen(answer: Response, done: () => void): Response {
  if (!answer.body) {
    done();
    return answer;
  }
  const reader = answer.body.getReader();
  const body = new ReadableStream<Uint8Array>({
    async pull(to) {
      const { done: over, value } = await reader.read();
      if (!over) return to.enqueue(value);
      done();
      to.close();
    },
    cancel(why) {
      done();
      return reader.cancel(why);
    },
  });
  return new Response(body, { status: answer.status, headers: answer.headers });
}

type Checked = "right" | "wrong" | "busy";

/**
 * How a link's password is checked: after what the link's wrong answers have earned it in waiting, and `busy` where
 * too many wait. The waiting is the link's own: it is done before a shared place is taken, and a link has few checks
 * in hand.
 */
function passwordChecks(how: { now: () => number; verify: (password: string, hash: string) => Promise<boolean>; wait: (ms: number) => Promise<void> }): (row: ShareRow, password: string) => Promise<Checked> {
  const { now, verify, wait } = how;
  const wrongs = backoff({ first: 250, most: SLOWEST_MS, forget: "10m", now });
  const inHand = new Map<string, number>();
  let checking = 0;
  let waiting = 0;
  const queue: (() => void)[] = [];
  /** The check itself, in one of the places all links share. */
  const verified = async (row: ShareRow, password: string): Promise<Checked> => {
    if (waiting >= CHECKS_AT_ONCE + CHECKS_WAITING) return "busy";
    waiting++;
    try {
      while (checking >= CHECKS_AT_ONCE) await new Promise<void>((next) => queue.push(next));
      checking++;
      try {
        const right = await verify(password, row.passwordHash ?? "");
        if (right) wrongs.cleared(row.id);
        else wrongs.failed(row.id);
        return right ? "right" : "wrong";
      } finally {
        checking--;
        queue.shift()?.();
      }
    } finally {
      waiting--;
    }
  };
  return async (row, password) => {
    const mine = inHand.get(row.id) ?? 0;
    if (mine >= CHECKS_A_LINK) return "busy";
    inHand.set(row.id, mine + 1);
    try {
      const earned = wrongs.delay(row.id);
      if (earned > 0) await wait(earned);
      return await verified(row, password);
    } finally {
      const left = (inHand.get(row.id) ?? 1) - 1;
      if (left > 0) inHand.set(row.id, left);
      else inHand.delete(row.id);
    }
  };
}

export function mountArtifactGuest(app: Hono, deps: GuestDeps): void {
  const key = randomBytes(32);
  const now = () => deps.now?.() ?? Date.now();
  const verify = deps.verify ?? verifyPassword;
  const wait = deps.wait ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)));

  // A keyed hash of what the visit says, by the key's own derivation (HKDF): 32 bytes, 43 characters.
  const signed = (row: ShareRow, said: string) => base64Url(deriveKey(key, `share-visit\0${row.id}\0${said}\0${row.passwordGen}`));
  // Its own characters beside its end: near a link's end every visit ends with the link, and all of them were one, counted once.
  const visitFor = (row: ShareRow) => {
    const said = `${Math.min(now() + VISIT_MS, row.expiresAt).toString(36).padStart(8, "0")}${randomHex(4)}`;
    return `${said}${signed(row, said)}`;
  };
  const visitHolds = (row: ShareRow, visit: string | undefined): boolean => {
    const parts = VISIT.exec(visit ?? "");
    if (!parts) return false;
    const [, said, mac] = parts as unknown as [string, string, string];
    const [given, wanted] = [Buffer.from(mac), Buffer.from(signed(row, said))];
    return given.length === wanted.length && timingSafeEqual(given, wanted) && parseInt(said.slice(0, -8), 36) > now();
  };
  /** The link by its id, while it opens: a live row whose agent is still there. */
  const liveOf = (id: string): ShareRow | null => {
    const row = ID.test(id) ? deps.shares.live(id) : null;
    return row && deps.agentThere(row.agent) ? row : null;
  };
  const cookieOf = (c: Context): string | undefined => new RegExp(`(?:^|;\\s*)${VISIT_COOKIE}=([^;]*)`).exec(c.req.header("cookie") ?? "")?.[1];

  // Counted once a visit, where the artifact's page is given to the frame: a link's preview fetched by a chat app
  // asks for the page around it and never for that.
  const counted = new Set<string>();
  const count = (row: ShareRow, visit: string) => {
    if (counted.has(visit)) return;
    if (counted.size >= 5000) counted.clear();
    counted.add(visit);
    deps.shares.countOpened(row.id);
  };

  const checked = passwordChecks({ now, verify, wait });

  let held = 0;
  const heldMost = deps.heldMost ?? HELD_MOST;

  // A copy changes only where a secret stored later is hidden in it (`rewritten`), so its Sources are made once: kept
  // for the links opened last, and made again after.
  const sourcesKept = new Map<string, { html: string; files: number } | null>();
  let keptAt = deps.shares.rewritten;
  const sourcesFor = async (row: ShareRow) => {
    if (keptAt !== deps.shares.rewritten) sourcesKept.clear();
    keptAt = deps.shares.rewritten;
    if (sourcesKept.has(row.id)) return sourcesKept.get(row.id) ?? null;
    const dir = deps.shares.copyDir(row.id);
    const made = await guestSources(copyFolder(dir), (path) => statFile(join(dir, path))?.size ?? 0).catch(() => null);
    if (sourcesKept.size >= 50) sourcesKept.clear();
    sourcesKept.set(row.id, made);
    return made;
  };

  const shell = async (c: Context, row: ShareRow, visit: string) => {
    const nonce = randomHex(16);
    const prefix = `${GUEST_PATH}/${row.id}/${visit}/`;
    const { name, kind } = pageOf(row);
    const sources = await sourcesFor(row);
    const html = shellPage({ nonce, title: row.title, expiresAt: row.expiresAt, frame: `${prefix}${encodeURIComponent(name)}`, kind, name, ...(sources ? { sources } : {}) });
    return new Response(html, { headers: { ...PAGE_HEADERS, "Content-Security-Policy": shellPolicy(nonce, folderSources(c.req.raw, deps.publicUrl(), prefix), false) } });
  };
  const asks = (id: string, wrong: boolean, status: 200 | 403) => {
    return new Response(passwordPage({ action: `${GUEST_PATH}/${id}`, wrong }), { status, headers: { ...PAGE_HEADERS, "Content-Security-Policy": shellPolicy(randomHex(16), [], true) } });
  };

  app.get(`${GUEST_PATH}/:id`, (c) => {
    const row = liveOf(c.req.param("id"));
    if (!row) return gone();
    if (!row.passwordHash) return shell(c, row, visitFor(row));
    const visit = cookieOf(c);
    return visitHolds(row, visit) ? shell(c, row, visit!) : asks(row.id, false, 200);
  });

  app.post(`${GUEST_PATH}/:id`, async (c) => {
    // Where the form came from is not asked: it carries no session, only the password in its body, and a browser sends
    // this page's own form with `Origin: null` (the page's referrer policy), as it would another site's hidden one.
    if (!(c.req.header("content-type") ?? "").toLowerCase().startsWith("application/x-www-form-urlencoded")) return gone();
    const body = await bodyOf(c.req.raw, 1024);
    if (typeof body !== "string") return gone();
    const row = liveOf(c.req.param("id"));
    if (!row) return gone();
    const here = `${GUEST_PATH}/${row.id}`;
    if (!row.passwordHash) return new Response(null, { status: 303, headers: { Location: here, "Cache-Control": "no-store" } });
    const answer = await checked(row, new URLSearchParams(body).get("password") ?? "");
    if (answer === "busy") return BUSY();
    if (answer === "wrong") {
      log.warn("a guest link's password was wrong");
      return asks(row.id, true, 403);
    }
    // The link may have been revoked while the password was checked.
    const still = liveOf(row.id);
    if (!still) return gone();
    const cookie = [`${VISIT_COOKIE}=${visitFor(still)}`, `Path=${here}`, "HttpOnly", "SameSite=Strict", ...(secureCookies(c) ? ["Secure"] : [])].join("; ");
    return new Response(null, { status: 303, headers: { Location: here, "Set-Cookie": cookie, "Cache-Control": "no-store" } });
  });

  app.get(`${GUEST_PATH}/:id/:visit/*`, async (c) => {
    const [id, visit] = [c.req.param("id"), c.req.param("visit")];
    const row = liveOf(id);
    const prefix = `${GUEST_PATH}/${id}/${visit}/`;
    const rest = restOf(c.req.url, prefix);
    const dest = c.req.header("sec-fetch-dest");
    // Nothing of a copy is given to a tab: its page is the frame's, and a file opened alone is a download from here.
    if (!row || rest === null || !visitHolds(row, visit) || dest === "document") return gone();
    // A file is read whole and held until it is sent, on a route anybody with the link may ask as often as they like.
    let took = 0;
    const take = (bytes: number) => {
      if (held + bytes > heldMost) throw new Busy();
      held += bytes;
      took += bytes;
    };
    const give = () => {
      held -= took;
      took = 0;
    };
    try {
      const folder = copyFolder(deps.shares.copyDir(row.id), take);
      const page = pageOf(row);
      const isPage = partsOf(rest)?.join("/") === page.name;
      const answer =
        isPage && c.req.query(DRAWN) !== undefined && (page.kind === "markdown" || page.kind === "table")
          ? await drawnPage(folder, row)
          : await serveFile({ folder, how: "guest", by: `share:${row.id}`, known: () => ({}) }, rest, folderSources(c.req.raw, deps.publicUrl(), prefix), { dest, site: c.req.header("sec-fetch-site"), range: c.req.header("range") });
      // The link's own page given, as what it is, or any HTML page of its copy: a visit that looked at the artifact.
      if ((answer.status === 200 || answer.status === 206) && (isPage || (answer.headers.get("content-type") ?? "").startsWith("text/html"))) count(row, visit);
      // What only asks for the headers is sent no body: nothing is held for it.
      if (c.req.method === "HEAD") {
        give();
        return new Response(null, { status: answer.status, headers: answer.headers });
      }
      return sentThen(answer, give);
    } catch (error) {
      give();
      if (error instanceof Busy) return BUSY();
      throw error;
    }
  });
}
