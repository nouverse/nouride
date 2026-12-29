/**
 * An agent's side of its artifacts, through Nouride's command line (`nouride artifact link|check`), and the check the
 * artifact's page shows on opening:
 *
 *   POST /artifacts/link   { agent?, path }     the page's link (and its path), its ids given, the check's findings
 *   GET  /artifacts/check?agent=&path=          the engine's check (`artifact-check.ts`)
 *   GET  /artifacts/about?agent=&path=          its title, what it is drawn as, its artifact's pages, a hash that
 *                                               changes with a write: the chat's card, and its page's reload
 *
 * The agent is the one the `nouride` tool names (`NOURIDE_AGENT_ID`, set from the turn, never by the agent); there is
 * no flag for another. Its path is held here to its own folder, on the real path: a path in another agent's folder, or
 * reached by a link out of its own, is refused. From a terminal, with no agent named, the path is an absolute one in an
 * agent's folder, and that is the agent.
 */

import { createHash, isAbsolute, readUnder, realPathStrict, sha256Text, statFile } from "@nouride/runtime";
import { sessionId } from "@nouride/shared";
import type { ArtifactAbout, ArtifactChecked, ArtifactLink } from "@nouride/wire";
import { headingIn } from "@/commons/text.ts";
import { pagesWith } from "@/modules/web/artifact-pages.ts";
import { dashboardLink, pagePath } from "@/modules/web/links.ts";
import type { ControlApp, ControlDeps } from "../types.ts";
import { jsonBody } from "../payloads.ts";
import { artifactPlace, type ArtifactPlace } from "../artifact-place.ts";
import { checkArtifact } from "../artifact-check.ts";
import { sourcesProblems } from "../artifact-sources.ts";
import { FILE_MAX, servedType } from "../artifact-folder.ts";
import { filesRoot, leftOut } from "../system-files.ts";
import { idsFor, pictureOf, readPage } from "./artifacts.ts";
import { HELPER_BEHIND } from "../plain.ts";

type Placed = Extract<ArtifactPlace, { ok: true }>;
type Refused = { ok: false; status: 400 | 403 | 404; plain: string };

/** An agent's path as the command line gives it, as the agent and the path in its folder; or why not. */
function agentPath(deps: ControlDeps, agent: string, asked: string): { agent: string; path: string } | Refused {
  const workspace = realPathStrict(`${filesRoot(deps.ctx.configSource, deps.ctx.config.daemon.dataDir)}/workspace`);
  if (!workspace) return { ok: false, status: 404, plain: "There is no workspace folder here, so no agent has a page to open." };
  if (!isAbsolute(asked)) {
    if (!agent) return { ok: false, status: 400, plain: "Name the page by its whole path, in an agent's folder." };
    return { agent, path: asked.replace(/^\.\//, "") };
  }
  const real = realPathStrict(asked);
  const inside = real?.startsWith(`${workspace}/private/`) ? real.slice(`${workspace}/private/`.length) : null;
  const [owner, ...rest] = inside?.split("/") ?? [];
  if (!real || !owner || rest.length === 0) return { ok: false, status: 404, plain: "That page is not in an agent's folder." };
  if (agent && owner !== agent) return { ok: false, status: 403, plain: "That page is in another agent's folder: an artifact is your own folder's." };
  return { agent: owner, path: rest.join("/") };
}

/**
 * The check's findings, with what is looked for in the agent's folder, as the agent: the scripts `data-computed`
 * names, and each file the page loads, which is there and no larger than a file of an artifact may be.
 */
async function checked(place: Placed, html: string): Promise<{ textElements: number; findings: string[] }> {
  const check = checkArtifact(html, place.folder);
  const findings = [...check.findings];
  for (const one of check.computed) {
    const read = await readUnder(place.agent, { under: place.under, paths: one.paths, maxBytes: 1024 * 1024 });
    if (!read.some((found) => "bytes" in found)) findings.push(`data-computed names ${one.named}, which is not in the folder.`);
  }
  const loads = [...new Map(check.loads.map((one) => [one.path, one])).values()];
  // Asked for with room for nothing: a file that is there says it is too large, and only one that is not says so.
  const read = await readUnder(place.agent, { under: place.under, paths: loads.map((one) => one.path), maxBytes: 0 });
  for (const [i, one] of loads.entries()) {
    const found = read[i];
    const there = found && ("bytes" in found || found.why === "too-large");
    if (leftOut(`workspace/private/${place.agent}/${one.path}`)) findings.push(`${one.named} is never given to a page: its name says a key, a password or a token is kept in it. Give the file another name, and load it by that.`);
    else if (!there) findings.push(`The page loads ${one.named}, which is not in its folder: nothing is loaded there.`);
    else if (!servedType(one.path)) findings.push(`${one.named} is a kind of file a page is not given (its name says no type a page uses): it is not loaded.`);
    else if ((statFile(`${place.under}/${one.path}`)?.size ?? 0) > FILE_MAX) findings.push(`${one.named} is larger than 25 MB, the most a file of an artifact may be: it is not loaded.`);
  }
  findings.push(...(await sourcesProblems(place)));
  return { textElements: check.textElements, findings };
}

/** A page's `<title>`, its words as a person reads them: the few entities a title holds written out, its spaces one. */
function titleOf(html: string): string | null {
  const open = /<title[^<>]*>/i.exec(html);
  const rest = open ? html.slice(open.index + open[0].length) : "";
  const ends = rest.search(/<\/title>/i);
  const words = ends < 0 ? "" : rest.slice(0, ends).replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, " ").trim();
  return words ? words.slice(0, 120) : null;
}

/** A markdown file's first heading, as a title's words: its marks left out, cut as a title is. */
function headingOf(words: string): string | null {
  const line = /^ {0,3}#{1,6}[ \t]+\S.*$/m.exec(words)?.[0] ?? "";
  const heading = headingIn(line)?.words.replace(/[*_`]/g, "").replace(/\s+/g, " ").trim();
  return heading ? heading.slice(0, 120) : null;
}

/**
 * A page as it is now, for its card, its open page and a link's title. A page of words (HTML, markdown) is read whole,
 * as it is drawn: its title, and a hash of its bytes. Any other is not read: its hash is of its size and when it was
 * written, which a write changes as surely, and a video is not held in memory to be asked about every few seconds.
 * Markdown too large to read whole is told of the same way.
 */
export async function pageNow(place: Placed): Promise<{ title: string | null; sha256: string; bytes: number; picture: Uint8Array | null } | { status: 404 | 413 | 424; plain: string }> {
  if (place.kind === "html" || place.kind === "markdown") {
    const read = await readPage(place, true);
    if ("bytes" in read) {
      const words = new TextDecoder("utf-8", { fatal: false }).decode(read.bytes);
      return { title: place.kind === "html" ? titleOf(words) : headingOf(words), sha256: createHash("sha256").update(read.bytes).digest("hex"), bytes: read.bytes.length, picture: read.picture };
    }
    if (place.kind === "html" || read.status !== 413) return read;
  }
  const stat = statFile(`${place.under}/${place.path}`);
  if (!stat || stat.isDirectory) return { status: 404, plain: "That artifact is not there." };
  return { title: null, sha256: sha256Text(`${stat.size}:${stat.mtimeMs}`), bytes: stat.size, picture: await pictureOf(place) };
}

const said = (findings: string[], kind: Placed["kind"] = "html") => {
  if (findings.length > 0) return `${findings.length === 1 ? "One thing" : `${findings.length} things`} to look at: ${findings.join(" ")}`;
  return kind === "html" ? "The check found nothing: what the page loads is in its folder." : "The check found nothing: a page that is not HTML loads no file.";
};

export function registerArtifactAgentRoutes(control: ControlApp, deps: ControlDeps): void {
  control.post("/artifacts/link", async (c) => {
    const body = ((await jsonBody(c)) ?? {}) as Record<string, unknown>;
    const asked = agentPath(deps, typeof body.agent === "string" ? body.agent : "", typeof body.path === "string" ? body.path : "");
    if ("ok" in asked) return c.json({ error: asked.plain, plain: asked.plain }, asked.status);
    const place = artifactPlace(deps, c.get("principal"), asked.agent, asked.path);
    if (!place.ok) return c.json({ error: place.plain, plain: place.plain }, place.status);
    // An HTML page's text elements are given ids to be edited by. A page of another kind has none: it is there, or not.
    const ids = place.kind === "html" ? await idsFor(place) : statFile(`${place.under}/${place.path}`) ? { given: 0, html: null } : { status: 404 as const, plain: "" };
    if ("status" in ids) return c.json({ error: "no ids given", plain: ids.status === 409 ? "The page changed while its words were given ids. Run it again." : ids.status === 413 ? "This page is too large to open on the dashboard." : ids.status === 424 ? HELPER_BEHIND : "That page is not there." }, ids.status);
    // Run in a conversation (the tool's `NOURIDE_GATEWAY_ID` and `NOURIDE_CHAT_ID`, set from the turn): it points there.
    if (typeof body.gateway === "string" && typeof body.chat === "string" && body.gateway && body.chat) deps.sessions?.setArtifact(sessionId(place.agent, body.gateway, body.chat), place.path);
    const page = { kind: "artifact" as const, agentId: place.agent, path: place.path };
    const link = dashboardLink(deps.ctx.config.dashboard, page);
    const check = ids.html === null ? { textElements: 0, findings: await sourcesProblems(place) } : await checked(place, ids.html);
    const where = link ?? `the dashboard's ${pagePath(page)} (no public address is set, so there is no link to send)`;
    return c.json({ ok: true, link, page: pagePath(page), agent: place.agent, path: place.path, given: ids.given, ...check, note: link ? "linked" : "no public_url", plain: `Its page: ${where}. ${said(check.findings, place.kind)}` } satisfies ArtifactLink);
  });

  control.get("/artifacts/check", async (c) => {
    const asked = agentPath(deps, c.req.query("agent") ?? "", c.req.query("path") ?? "");
    if ("ok" in asked) return c.json({ error: asked.plain, plain: asked.plain }, asked.status);
    const place = artifactPlace(deps, c.get("principal"), asked.agent, asked.path);
    if (!place.ok) return c.json({ error: place.plain, plain: place.plain }, place.status);
    // A page that is not HTML loads no file: only what its artifact says of its sources is looked at.
    const read = place.kind === "html" ? await readPage(place) : null;
    if (read && "status" in read) return c.json({ error: read.plain, plain: read.plain }, read.status);
    const check = read ? await checked(place, new TextDecoder("utf-8", { fatal: false }).decode(read.bytes)) : { textElements: 0, findings: await sourcesProblems(place) };
    return c.json({ ok: true, ...check, note: `${check.findings.length} findings`, plain: said(check.findings, place.kind) } satisfies ArtifactChecked);
  });

  // Read as the agent, as every read of its pages is, by whoever may open the page: polled by a page open beside a chat.
  control.get("/artifacts/about", async (c) => {
    const asked = agentPath(deps, c.req.query("agent") ?? "", c.req.query("path") ?? "");
    if ("ok" in asked) return c.json({ error: asked.plain, plain: asked.plain }, asked.status);
    const place = artifactPlace(deps, c.get("principal"), asked.agent, asked.path);
    if (!place.ok) return c.json({ error: place.plain, plain: place.plain }, place.status);
    const now = await pageNow(place);
    if ("status" in now) return c.json({ error: now.plain, plain: now.plain }, now.status);
    // The pages of its artifact, itself among them whatever a listing holds: an admin's page outside `artifacts/` is alone.
    const listed = pagesWith(place.under, place.path).map(({ path, kind }) => ({ path, kind }));
    const pages = listed.some((one) => one.path === place.path) ? listed : [{ path: place.path, kind: place.kind }];
    const picture = now.picture ? createHash("sha256").update(now.picture).digest("hex") : null;
    return c.json({ ok: true, title: now.title, kind: place.kind, bytes: now.bytes, pages, sha256: now.sha256, picture } satisfies ArtifactAbout);
  });
}
