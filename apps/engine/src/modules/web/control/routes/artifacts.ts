/**
 * An artifact's page on the dashboard, and editing its words there:
 *
 *   POST /artifacts/view      { agent, path, channel? }        its folder opened to run the page: the address its
 *                                                             frame loads, or its picture, player or reader where
 *                                                             the page is not HTML
 *   POST /artifacts/edit-view { agent, path, channel, shown? } the same for editing (only the engine's script runs)
 *   POST /artifacts/ids     { agent, path }                   ids given to text elements without one
 *   POST /artifacts/edit    { agent, path, edits: [{ id, before, after }] }   words saved into the file
 *   GET  /artifacts/picture?agent=&path=                      the picture on the page's card, `preview.png` beside it
 *
 * Who may open what is `artifact-place.ts`'s. The first two check that and serve nothing themselves: they open the
 * page's folder (`artifact-folder.ts`) and give the address its files are served at, the page and what it loads
 * alike. Both are asked by the dashboard's page with its session, never by the frame: the frame is given only that
 * address, which answers with no session at all, so it can be a frame that holds no cookie of the dashboard's. Every read of an artifact's files is the agent's own (`readUnder`), and every write
 * (`writeUnder` with the hash of what was read, so a write of the agent's in between is kept and the save refused).
 * A page answers only a frame (`Sec-Fetch-Dest: iframe`): opened in a tab, an agent's page would draw at the
 * dashboard's address, where a sign-in form it draws reads as the dashboard's. A save
 * appends a line per changed element to `changes.jsonl` beside the page, written as the agent, which the agent reads
 * before it changes the page again.
 */

import { createHash, readUnder, statFile, writeUnder, type ReadOne } from "@nouride/runtime";
import type { ArtifactFrame, ArtifactIds, ArtifactSaved } from "@nouride/wire";
import { atLeast, callerLater, type Principal } from "@/modules/users/auth.ts";
import type { ControlApp, ControlDeps } from "../types.ts";
import { jsonBody } from "../payloads.ts";
import { artifactPlace, type ArtifactPlace } from "../artifact-place.ts";
import { giveIds, spliceEdits, type Edit } from "../artifact-edit.ts";
import { agentFolder, fileAddress, openFolder, PAGE_MAX } from "../artifact-folder.ts";
import { CHANNEL } from "../artifact-script.ts";
import { hidden } from "./system-files.ts";
import { helperBehindSaid } from "@/service/helper-drift.ts";
import { HELPER_BEHIND } from "../plain.ts";

/** Giving ids, editing words in place and saving them are an HTML page's: any other page is drawn from its file as it is. */
const NOT_HTML = { error: "not an HTML page", plain: "Only an HTML page's words are edited on the page. Ask in the chat for a change to this one." } as const;

/** An artifact is read whole: at most this, a choice, as a preview is. */
const ARTIFACT_MAX = 2 * 1024 * 1024;
/** `changes.jsonl` is read whole to append to it: past this it is the agent's to trim, and a save says so. */
const CHANGES_MAX = 4 * 1024 * 1024;
/**
 * The picture a skill draws of a page, beside it in its own folder of `artifacts/`: the page's card shows it. A PNG
 * alone, by its first bytes: served from the dashboard's address, anything else could be a page or a script. Past
 * `PICTURE_MAX` bytes, or `PIXELS_MAX` pixels by its own header (a small file that says 30000 by 30000 decodes to
 * gigabytes in the tab that draws the card), the card draws its mark. Both choices.
 */
const PICTURE = "preview.png";
const PICTURE_MAX = 4 * 1024 * 1024;
const PIXELS_MAX = 4096 * 4096;
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

type Placed = Extract<ArtifactPlace, { ok: true }>;

/** One save at a time per file: the read, the splice and the write of one are not mixed with another's. */
const saving = new Map<string, Promise<unknown>>();
export async function oneAtATime<T>(key: string, work: () => Promise<T>): Promise<T> {
  const before = saving.get(key) ?? Promise.resolve();
  const mine = before.then(work, work);
  saving.set(key, mine);
  try {
    return await mine;
  } finally {
    if (saving.get(key) === mine) saving.delete(key);
  }
}

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const text = (bytes: Uint8Array) => new TextDecoder("utf-8", { fatal: false }).decode(bytes);

/** The page's picture's path, for a page in a folder of its own under `artifacts/`; null for any other page. */
const picturePath = (place: Placed) => (place.folder.startsWith("artifacts/") ? `${place.folder}/${PICTURE}` : null);

/** What was read at the picture's path, where it is a PNG no larger than `PICTURE_MAX`, nor than `PIXELS_MAX` drawn. */
function pictureIn(read: ReadOne | undefined): Uint8Array | null {
  if (!read || !("bytes" in read) || read.bytes.length > PICTURE_MAX || read.bytes.length < 24) return null;
  const bytes = read.bytes;
  if (!PNG.every((byte, i) => bytes[i] === byte) || new TextDecoder().decode(bytes.subarray(12, 16)) !== "IHDR") return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const [width, height] = [view.getUint32(16), view.getUint32(20)];
  return width > 0 && height > 0 && width * height <= PIXELS_MAX ? bytes : null;
}

/**
 * A page that could not be read. Refused by a root helper that is older than this daemon, it is that, and the way out:
 * said as "not there", a page the agent had just written read as one it never made.
 */
function notRead(why: string | undefined): { status: 404 | 424; plain: string } {
  return why === "refused" && helperBehindSaid() ? { status: 424, plain: HELPER_BEHIND } : { status: 404, plain: "That artifact is not there." };
}

/** The page and, read with it, `changes.jsonl` beside it, and its picture where asked: one read as the agent. */
export async function readPage(place: Placed, withPicture = false): Promise<{ bytes: Uint8Array; changes: Uint8Array | null; picture: Uint8Array | null } | { status: 404 | 413 | 424; plain: string }> {
  const changesPath = place.folder ? `${place.folder}/changes.jsonl` : "changes.jsonl";
  const picture = withPicture ? picturePath(place) : null;
  const paths = [place.path, changesPath, ...(picture ? [picture] : [])];
  const [page, changes, pictured] = await readUnder(place.agent, { under: place.under, paths, maxBytes: ARTIFACT_MAX + CHANGES_MAX + (picture ? PICTURE_MAX : 0) });
  if (!page || "why" in page) return page && page.why === "too-large" ? { status: 413, plain: "This page is too large to open here." } : notRead(page?.why);
  if (page.bytes.length > ARTIFACT_MAX) return { status: 413, plain: "This page is too large to open here." };
  return { bytes: page.bytes, changes: changes && "bytes" in changes ? changes.bytes : null, picture: pictureIn(pictured) };
}

/** The page's picture alone, as the agent reads it; or null. */
export async function pictureOf(place: Placed): Promise<Uint8Array | null> {
  const path = picturePath(place);
  return path ? pictureIn((await readUnder(place.agent, { under: place.under, paths: [path], maxBytes: PICTURE_MAX }))[0]) : null;
}

/** A file of the agent's, replaced as the agent if it is still the one read (`ifSha256`), or made where there was none. */
export async function writeAsAgent(place: Placed, path: string, bytes: Uint8Array, readSha: string | null): Promise<"written" | "changed" | "failed"> {
  const parts = path.split("/");
  const mode = (statFile(`${place.under}/${path}`)?.mode ?? 0o644) & 0o777;
  const written = await writeUnder(
    place.agent,
    { under: place.under, at: parts.slice(0, -1).join("/"), name: parts.at(-1)!, mode, replace: readSha !== null, maxBytes: bytes.length, ...(readSha ? { ifSha256: readSha } : {}) },
    new Blob([bytes]).stream(),
  );
  if ("written" in written) return "written";
  return "changed" in written || "exists" in written ? "changed" : "failed";
}

/** Each text element given an id where it had none, written as the agent; or why not. One at a time per file. */
export async function idsFor(place: Placed): Promise<{ given: number; html: string } | { status: 404 | 409 | 413 | 424; plain: string }> {
  return await oneAtATime(`${place.under}/${place.path}`, async () => {
    const read = await readPage(place);
    if ("status" in read) return read;
    const ids = giveIds(text(read.bytes));
    if (ids.given === 0) return ids;
    const written = await writeAsAgent(place, place.path, new TextEncoder().encode(ids.html), sha256(read.bytes));
    if (written !== "written") return { status: 409, plain: "The agent changed the page just now. Open it again." };
    return ids;
  });
}

function editsOf(raw: unknown): Edit[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 200) return null;
  const words = (list: unknown): list is string[] => Array.isArray(list) && list.length <= 500 && list.every((part) => typeof part === "string" && part.length <= 100_000);
  const edits = raw.filter((one): one is Edit => typeof one?.id === "string" && /^[0-9a-z]{6}$/.test(one.id) && words(one.before) && words(one.after));
  return edits.length === raw.length ? edits : null;
}

export function registerArtifactRoutes(control: ControlApp, deps: ControlDeps): void {
  const known = () => deps.secrets.knownValues();
  const masked = (words: string) => hidden(words, known()) !== words;
  const placeOf = (c: { get(key: "principal"): Parameters<typeof artifactPlace>[1] }, agent: unknown, path: unknown) => artifactPlace(deps, c.get("principal"), String(agent ?? ""), String(path ?? ""));

  /**
   * The page's folder opened this way, and the frame sent on to the page's address in it. The folder stays open only
   * while its opener still may open the page this way: asked again at every file, of who they are then.
   */
  const opened = (c: { get(key: "principal"): Principal; req: { header(name: string): string | undefined } }, place: Placed, how: "preview" | "edit", channel?: string, shown?: string) => {
    const caller = callerLater(c.get("principal"), c.req.header("cookie"), deps.users);
    const still = () => {
      const now = caller.now();
      return now !== null && (how !== "edit" || atLeast(now, "operator")) && artifactPlace(deps, now, place.agent, place.path).ok;
    };
    const ticket = openFolder({ folder: agentFolder(place), how, by: caller.key, still, known, ...(channel ? { channel } : {}), ...(shown === undefined ? {} : { shown: { name: place.name, html: shown } }) });
    return fileAddress(ticket, place.name);
  };

  // The address the frame loads to run the page. With a channel, the page carries the engine's script that tells the
  // dashboard's page which page is shown.
  control.post("/artifacts/view", async (c) => {
    const body = ((await jsonBody(c)) ?? {}) as Record<string, unknown>;
    if (body.channel !== undefined && !(typeof body.channel === "string" && CHANNEL.test(body.channel))) return c.json({ error: "channel", plain: "Open this from the artifact's page." }, 400);
    const place = placeOf(c, body.agent, body.path);
    if (!place.ok) return c.json({ error: place.plain, plain: place.plain }, place.status);
    return c.json({ src: opened(c, place, "preview", body.channel as string | undefined) } satisfies ArtifactFrame);
  });

  // The address the frame for editing loads. A POST: it may carry the page as it is drawn now, and a frame is given
  // only the address that answers, never one it can be sent to by a link.
  control.post("/artifacts/edit-view", async (c) => {
    if (!atLeast(c.get("principal"), "operator")) return c.json({ error: "operator", plain: "Editing an artifact takes a member's account." }, 403);
    if (Number(c.req.header("content-length") ?? 0) > 3 * PAGE_MAX) return c.json({ error: "too large", plain: "This page is too large to open here." }, 413);
    const body = ((await jsonBody(c)) ?? {}) as Record<string, unknown>;
    const channel = typeof body.channel === "string" ? body.channel : "";
    if (!CHANNEL.test(channel)) return c.json({ error: "channel", plain: "Open this from the artifact's page." }, 400);
    if (body.shown !== undefined && typeof body.shown !== "string") return c.json({ error: "shown", plain: "Open this from the artifact's page." }, 400);
    if (typeof body.shown === "string" && Buffer.byteLength(body.shown) > PAGE_MAX) return c.json({ error: "shown", plain: "This page is too large to open here." }, 413);
    const place = placeOf(c, body.agent, body.path);
    if (!place.ok) return c.json({ error: place.plain, plain: place.plain }, place.status);
    if (place.kind !== "html") return c.json(NOT_HTML, 400);
    return c.json({ src: opened(c, place, "edit", channel, body.shown as string | undefined) } satisfies ArtifactFrame);
  });

  // Read as the agent, by whoever may open the page. Kept by no cache: a private page's picture stays in no browser
  // after its person signs out.
  control.get("/artifacts/picture", async (c) => {
    const place = placeOf(c, c.req.query("agent"), c.req.query("path"));
    if (!place.ok) return c.json({ error: place.plain, plain: place.plain }, place.status);
    const picture = await pictureOf(place);
    if (!picture) return c.json({ error: "no picture", plain: "This page has no picture." }, 404);
    return c.body(new Uint8Array(picture), 200, { "Content-Type": "image/png", "Cache-Control": "private, no-store" });
  });

  control.post("/artifacts/ids", async (c) => {
    const body = ((await jsonBody(c)) ?? {}) as Record<string, unknown>;
    const place = placeOf(c, body.agent, body.path);
    if (!place.ok) return c.json({ error: place.plain, plain: place.plain }, place.status);
    if (place.kind !== "html") return c.json(NOT_HTML, 400);
    const ids = await idsFor(place);
    if ("status" in ids) return c.json({ error: "no ids given", plain: ids.status === 409 ? "The agent changed the page just now. Open it again." : ids.status === 413 ? "This page is too large to open here." : ids.status === 424 ? HELPER_BEHIND : "That artifact is not there." }, ids.status);
    return c.json({ ok: true, given: ids.given, note: ids.given === 0 ? "every element had its id" : `${ids.given} ids given`, plain: "Ready to edit." } satisfies ArtifactIds);
  });

  control.post("/artifacts/edit", async (c) => {
    const principal = c.get("principal");
    const body = ((await jsonBody(c)) ?? {}) as Record<string, unknown>;
    const edits = editsOf(body.edits);
    if (!edits) return c.json({ error: "edits: [{ id, before, after }]", plain: "Nothing to save." }, 400);
    const place = placeOf(c, body.agent, body.path);
    if (!place.ok) return c.json({ error: place.plain, plain: place.plain }, place.status);
    if (place.kind !== "html") return c.json(NOT_HTML, 400);
    return await oneAtATime(`${place.under}/${place.path}`, async () => {
      const read = await readPage(place);
      if ("status" in read) return c.json({ error: read.plain, plain: read.plain }, read.status);
      const spliced = spliceEdits(text(read.bytes), edits, masked);
      if (!spliced.ok && "conflicts" in spliced) return c.json({ error: "changed meanwhile", conflicts: spliced.conflicts, plain: "The agent changed these words meanwhile. Here is what the page says now." }, 409);
      if (!spliced.ok) return c.json({ error: spliced.refused, plain: spliced.refused }, 422);
      const bytes = new TextEncoder().encode(spliced.html);
      const written = await writeAsAgent(place, place.path, bytes, sha256(read.bytes));
      if (written === "changed") return c.json({ error: "the page changed while it was saved", plain: "The agent changed the page just now. Nothing was saved: open it again." }, 409);
      if (written === "failed") return c.json({ error: "not written", plain: "It was not saved. Try again; if it fails again, whoever runs the server can see why." }, 500);
      const who = principal.user?.displayName?.trim() || principal.user?.username || "the operator";
      const when = new Date().toISOString();
      const lines = spliced.changed.map((one) => JSON.stringify({ file: place.name, id: one.id, before: one.before, after: one.after, who, when, computed: one.computed })).join("\n");
      const before = read.changes ? text(read.changes) : "";
      const changes = new TextEncoder().encode(`${before}${before && !before.endsWith("\n") ? "\n" : ""}${lines}\n`);
      const changesPath = place.folder ? `${place.folder}/changes.jsonl` : "changes.jsonl";
      const logged = await writeAsAgent(place, changesPath, changes, read.changes ? sha256(read.changes) : null);
      deps.audit.record({ action: "artifact_edited", actor: principal.actor, details: { agent: place.agent, path: place.path, ids: spliced.changed.map((one) => one.id), logged: logged === "written" } });
      const plain = logged === "written" ? `Saved ${spliced.changed.length}.` : `Saved ${spliced.changed.length}, but changes.jsonl was not written, so the agent will not see what changed unless you tell it.`;
      return c.json({ ok: true, saved: spliced.changed.map((one) => one.id), sha256: sha256(bytes), logged: logged === "written", note: `${spliced.changed.length} saved`, plain } satisfies ArtifactSaved);
    });
  });
}
