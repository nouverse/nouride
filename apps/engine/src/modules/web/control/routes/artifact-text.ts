/**
 * An artifact's page that is words and not HTML (a markdown file, a table), as its own text:
 *
 *   GET  /artifacts/text?agent=&path=                  the file's text, and the hash a save of it names
 *   POST /artifacts/text  { agent, path, text, sha256 }  a markdown page's text, saved over the file that was read
 *
 * The dashboard draws the text itself (`MarkdownPreview`'s reader, its table), so nothing here is a page: it is read
 * as the agent by whoever may open the page (`artifact-place.ts`), with every stored credential hidden as a file's
 * words are. A save is a member's, written as the agent, and only over the bytes its person read (`sha256`): a write
 * of the agent's in between is kept and the save refused. A file that holds something hidden is not saved from here,
 * since what its person edited was the hidden form. The lines a save changed go to `changes.jsonl` beside the page,
 * as an HTML page's edited words do, which the agent reads before it writes the page again.
 */

import { createHash } from "@nouride/runtime";
import { plural } from "@nouride/shared";
import type { ArtifactText, ArtifactTextSaved } from "@nouride/wire";
import { atLeast } from "@/modules/users/auth.ts";
import type { ControlApp, ControlDeps } from "../types.ts";
import { jsonBody } from "../payloads.ts";
import { artifactPlace } from "../artifact-place.ts";
import { PAGE_MAX } from "../artifact-folder.ts";
import { oneAtATime, readPage, writeAsAgent } from "./artifacts.ts";
import { hidden } from "./system-files.ts";

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const text = (bytes: Uint8Array) => new TextDecoder("utf-8", { fatal: false }).decode(bytes);

const NOT_WORDS = { error: "not a page of words", plain: "Only a markdown page and a table are read as text here." } as const;
const NOT_MARKDOWN = { error: "not a markdown page", plain: "Only a markdown page's text is saved here. Ask in the chat for a change to this one." } as const;

/** The lines a save changed, as one run: the line it begins at, and what stood there before and after. Null for no change. */
export function changedLines(before: string, after: string): { line: number; before: string[]; after: string[] } | null {
  const [was, now] = [before.split("\n"), after.split("\n")];
  let head = 0;
  while (head < was.length && head < now.length && was[head] === now[head]) head++;
  if (head === was.length && head === now.length) return null;
  let tail = 0;
  while (tail < was.length - head && tail < now.length - head && was[was.length - 1 - tail] === now[now.length - 1 - tail]) tail++;
  return { line: head + 1, before: was.slice(head, was.length - tail), after: now.slice(head, now.length - tail) };
}

export function registerArtifactTextRoutes(control: ControlApp, deps: ControlDeps): void {
  const known = () => deps.secrets.knownValues();

  control.get("/artifacts/text", async (c) => {
    const place = artifactPlace(deps, c.get("principal"), c.req.query("agent") ?? "", c.req.query("path") ?? "");
    if (!place.ok) return c.json({ error: place.plain, plain: place.plain }, place.status);
    if (place.kind !== "markdown" && place.kind !== "table") return c.json(NOT_WORDS, 400);
    const read = await readPage(place);
    if ("status" in read) return c.json({ error: read.plain, plain: read.status === 413 ? "This file is too large to show here. Download it to read it." : read.plain }, read.status);
    const words = text(read.bytes);
    const shown = hidden(words, known());
    return c.json({ ok: true, text: shown, sha256: sha256(read.bytes), masked: shown !== words } satisfies ArtifactText);
  });

  control.post("/artifacts/text", async (c) => {
    const principal = c.get("principal");
    if (!atLeast(principal, "operator")) return c.json({ error: "operator", plain: "Editing an artifact takes a member's account." }, 403);
    if (Number(c.req.header("content-length") ?? 0) > 2 * PAGE_MAX) return c.json({ error: "too large", plain: "This text is too large to save here." }, 413);
    const body = ((await jsonBody(c)) ?? {}) as Record<string, unknown>;
    const { text: given, sha256: readSha } = body;
    if (typeof given !== "string" || typeof readSha !== "string" || !/^[0-9a-f]{64}$/.test(readSha)) return c.json({ error: "{ agent, path, text, sha256 }", plain: "Nothing to save." }, 400);
    if (Buffer.byteLength(given) > PAGE_MAX) return c.json({ error: "too large", plain: "This text is too large to save here." }, 413);
    const place = artifactPlace(deps, principal, String(body.agent ?? ""), String(body.path ?? ""));
    if (!place.ok) return c.json({ error: place.plain, plain: place.plain }, place.status);
    if (place.kind !== "markdown") return c.json(NOT_MARKDOWN, 400);
    return await oneAtATime(`${place.under}/${place.path}`, async () => {
      const read = await readPage(place);
      if ("status" in read) return c.json({ error: read.plain, plain: read.plain }, read.status);
      const before = text(read.bytes);
      if (sha256(read.bytes) !== readSha) return c.json({ error: "changed meanwhile", plain: "The agent changed this page meanwhile. Nothing was saved: discard to see what it says now." }, 409);
      if (hidden(before, known()) !== before) return c.json({ error: "holds a hidden value", plain: "This page holds a stored secret, hidden here, which a save from here would lose. Ask in the chat for the change." }, 422);
      // A text field hands every line break back as one character: a file written with two keeps its own.
      const after = before.includes("\r\n") ? given.replace(/\r?\n/g, "\r\n") : given;
      const changed = changedLines(before, after);
      if (!changed) return c.json({ ok: true, sha256: readSha, logged: true, note: "nothing changed", plain: "Nothing changed." } satisfies ArtifactTextSaved);
      const bytes = new TextEncoder().encode(after);
      const written = await writeAsAgent(place, place.path, bytes, readSha);
      if (written === "changed") return c.json({ error: "the page changed while it was saved", plain: "The agent changed this page just now. Nothing was saved: discard to see what it says now." }, 409);
      if (written === "failed") return c.json({ error: "not written", plain: "It was not saved. Try again; if it fails again, whoever runs the server can see why." }, 500);
      const who = principal.user?.displayName?.trim() || principal.user?.username || "the operator";
      const line = JSON.stringify({ file: place.name, ...changed, who, when: new Date().toISOString() });
      const log = read.changes ? text(read.changes) : "";
      const changesPath = place.folder ? `${place.folder}/changes.jsonl` : "changes.jsonl";
      const logged = (await writeAsAgent(place, changesPath, new TextEncoder().encode(`${log}${log && !log.endsWith("\n") ? "\n" : ""}${line}\n`), read.changes ? sha256(read.changes) : null)) === "written";
      deps.audit.record({ action: "artifact_edited", actor: principal.actor, details: { agent: place.agent, path: place.path, line: changed.line, logged } });
      const plain = logged ? "Saved." : "Saved, but changes.jsonl was not written, so the agent will not see what changed unless you tell it.";
      return c.json({ ok: true, sha256: sha256(bytes), logged, note: `${changed.after.length} ${plural(changed.after.length, "line")} from line ${changed.line}`, plain } satisfies ArtifactTextSaved);
    });
  });
}
