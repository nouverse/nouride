/**
 * An artifact's page on the dashboard, and editing its words there:
 *
 *   GET  /preview/artifact?agent=&path=                       the page, in the preview's frame, its scripts running
 *   GET  /preview/artifact/edit?agent=&path=&channel=         the page for editing: only the engine's script runs
 *   POST /artifacts/ids     { agent, path }                   ids given to text elements without one
 *   POST /artifacts/edit    { agent, path, edits: [{ id, before, after }] }   words saved into the file
 *
 * Who may open what is `artifact-place.ts`'s. Every read of an artifact's files, its pictures too, is the agent's own
 * (`readUnder`), and every write (`writeUnder` with the hash of what was read, so a write of the agent's in between
 * is kept and the save refused). Both previews answer only a frame (`Sec-Fetch-Dest: iframe`): opened in a tab, an
 * agent's page would draw at the dashboard's address, where a sign-in form it draws reads as the dashboard's. A save
 * appends a line per changed element to `changes.jsonl` beside the page, written as the agent, which the agent reads
 * before it changes the page again.
 */

import { createHash, randomHex, readUnder, statFile, writeUnder } from "@nouride/runtime";
import type { ArtifactIds, ArtifactSaved } from "@nouride/wire";
import { atLeast } from "@/modules/users/auth.ts";
import type { ControlApp, ControlDeps } from "../types.ts";
import { jsonBody } from "../payloads.ts";
import { artifactPlace, type ArtifactPlace } from "../artifact-place.ts";
import { forEdit, giveIds, picturesIn, spliceEdits, withPictures, PAGE_WITH_PICTURES_MAX, type Edit } from "../artifact-edit.ts";
import { CHANNEL, editScript } from "../artifact-script.ts";
import { hidden } from "./system-files.ts";
import { ARTIFACT_EDIT_PATH, asPage, framedOnly, PAGE, PREVIEW_PATH, PREVIEW_CSP, said } from "./preview.ts";

/** An artifact is read whole: at most this, a choice, as a preview is. */
const ARTIFACT_MAX = 2 * 1024 * 1024;
/** `changes.jsonl` is read whole to append to it: past this it is the agent's to trim, and a save says so. */
const CHANGES_MAX = 4 * 1024 * 1024;

type Placed = Extract<ArtifactPlace, { ok: true }>;

/** One save at a time per file: the read, the splice and the write of one are not mixed with another's. */
const saving = new Map<string, Promise<unknown>>();
async function oneAtATime<T>(key: string, work: () => Promise<T>): Promise<T> {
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

/** The page and, read with it, `changes.jsonl` beside it; or why not. */
export async function readPage(place: Placed): Promise<{ bytes: Uint8Array; changes: Uint8Array | null } | { status: 404 | 413; plain: string }> {
  const changesPath = place.folder ? `${place.folder}/changes.jsonl` : "changes.jsonl";
  const [page, changes] = await readUnder(place.agent, { under: place.under, paths: [place.path, changesPath], maxBytes: ARTIFACT_MAX + CHANGES_MAX });
  if (!page || "why" in page) return page && page.why === "too-large" ? { status: 413, plain: "This page is too large to open here." } : { status: 404, plain: "That artifact is not there." };
  if (page.bytes.length > ARTIFACT_MAX) return { status: 413, plain: "This page is too large to open here." };
  return { bytes: page.bytes, changes: changes && "bytes" in changes ? changes.bytes : null };
}

/** Its pictures beside it, read as the agent, put into the page as `data:`. */
async function pictured(place: Placed, html: string): Promise<string> {
  const found = picturesIn(html, place.path);
  const paths = [...new Set(found.map((one) => one.path))];
  const read = await readUnder(place.agent, { under: place.under, paths, maxBytes: PAGE_WITH_PICTURES_MAX });
  const bytes = new Map<string, Uint8Array>();
  paths.forEach((path, i) => {
    const one = read[i];
    if (one && "bytes" in one) bytes.set(path, one.bytes);
  });
  return withPictures(html, found, bytes);
}

/** A file of the agent's, replaced as the agent if it is still the one read (`ifSha256`), or made where there was none. */
async function writeAsAgent(place: Placed, path: string, bytes: Uint8Array, readSha: string | null): Promise<"written" | "changed" | "failed"> {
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
export async function idsFor(place: Placed): Promise<{ given: number; html: string } | { status: 404 | 409 | 413; plain: string }> {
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
  const pageLink = (agent: string, path: string) => `/dashboard/artifacts/${encodeURIComponent(agent)}/${path.split("/").map(encodeURIComponent).join("/")}`;

  control.get(`${PREVIEW_PATH}/artifact`, async (c) => {
    const [agent, path] = [c.req.query("agent") ?? "", c.req.query("path") ?? ""];
    const away = framedOnly(c, pageLink(agent, path));
    if (away) return away;
    const place = placeOf(c, agent, path);
    if (!place.ok) return c.html(said(place.plain), place.status);
    const read = await readPage(place);
    if ("status" in read) return c.html(said(read.plain), read.status);
    return c.body(asPage(await pictured(place, hidden(text(read.bytes), known()))), 200, PAGE);
  });

  control.get(ARTIFACT_EDIT_PATH, async (c) => {
    const [agent, path, channel] = [c.req.query("agent") ?? "", c.req.query("path") ?? "", c.req.query("channel") ?? ""];
    // This path's answers take no policy from the server's table: each sets its own, the page's with its nonce.
    c.header("Content-Security-Policy", PREVIEW_CSP);
    const away = framedOnly(c, pageLink(agent, path));
    if (away) return away;
    if (!atLeast(c.get("principal"), "operator")) return c.html(said("Editing an artifact takes a member's account."), 403);
    if (!CHANNEL.test(channel)) return c.html(said("Open this from the artifact's page."), 400);
    const place = placeOf(c, agent, path);
    if (!place.ok) return c.html(said(place.plain), place.status);
    const read = await readPage(place);
    if ("status" in read) return c.html(said(read.plain), read.status);
    const nonce = randomHex(24);
    const page = forEdit(await pictured(place, text(read.bytes)), (rest) => `<script nonce="${nonce}">${editScript(channel)}</script>\n${hidden(rest, known())}`, masked);
    return c.body(page, 200, { ...PAGE, "Content-Security-Policy": PREVIEW_CSP.replace("script-src 'unsafe-inline'", `script-src 'nonce-${nonce}'`) });
  });

  control.post("/artifacts/ids", async (c) => {
    const body = ((await jsonBody(c)) ?? {}) as Record<string, unknown>;
    const place = placeOf(c, body.agent, body.path);
    if (!place.ok) return c.json({ error: place.plain, plain: place.plain }, place.status);
    const ids = await idsFor(place);
    if ("status" in ids) return c.json({ error: "no ids given", plain: ids.status === 409 ? "The agent changed the page just now. Open it again." : ids.status === 413 ? "This page is too large to open here." : "That artifact is not there." }, ids.status);
    return c.json({ ok: true, given: ids.given, note: ids.given === 0 ? "every element had its id" : `${ids.given} ids given`, plain: "Ready to edit." } satisfies ArtifactIds);
  });

  control.post("/artifacts/edit", async (c) => {
    const principal = c.get("principal");
    const body = ((await jsonBody(c)) ?? {}) as Record<string, unknown>;
    const edits = editsOf(body.edits);
    if (!edits) return c.json({ error: "edits: [{ id, before, after }]", plain: "Nothing to save." }, 400);
    const place = placeOf(c, body.agent, body.path);
    if (!place.ok) return c.json({ error: place.plain, plain: place.plain }, place.status);
    return await oneAtATime(`${place.under}/${place.path}`, async () => {
      const read = await readPage(place);
      if ("status" in read) return c.json({ error: read.plain, plain: read.plain }, read.status);
      const spliced = spliceEdits(text(read.bytes), edits, masked);
      if (!spliced.ok && "conflicts" in spliced) return c.json({ error: "changed meanwhile", conflicts: spliced.conflicts, plain: "The agent changed these words meanwhile. Here is what the page says now." }, 409);
      if (!spliced.ok) return c.json({ error: spliced.refused, plain: spliced.refused }, 422);
      const written = await writeAsAgent(place, place.path, new TextEncoder().encode(spliced.html), sha256(read.bytes));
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
      return c.json({ ok: true, saved: spliced.changed.map((one) => one.id), logged: logged === "written", note: `${spliced.changed.length} saved`, plain } satisfies ArtifactSaved);
    });
  });
}
