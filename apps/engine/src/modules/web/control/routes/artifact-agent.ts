/**
 * An agent's side of its artifacts, through Nouride's command line (`nouride artifact link|check`), and the check the
 * artifact's page shows on opening:
 *
 *   POST /artifacts/link   { agent?, path }     the page's link (and its path), its ids given, the check's findings
 *   GET  /artifacts/check?agent=&path=          the engine's check (`artifact-check.ts`)
 *   GET  /artifacts/about?agent=&path=          its title and a hash of its bytes: the chat's card, and its page's reload
 *
 * The agent is the one the `nouride` tool names (`NOURIDE_AGENT_ID`, set from the turn, never by the agent); there is
 * no flag for another. Its path is held here to its own folder, on the real path: a path in another agent's folder, or
 * reached by a link out of its own, is refused. From a terminal, with no agent named, the path is an absolute one in an
 * agent's folder, and that is the agent.
 */

import { createHash, isAbsolute, readUnder, realPathStrict } from "@nouride/runtime";
import { sessionId } from "@nouride/shared";
import type { ArtifactAbout, ArtifactChecked, ArtifactLink } from "@nouride/wire";
import { dashboardLink, pagePath } from "@/modules/web/links.ts";
import type { ControlApp, ControlDeps } from "../types.ts";
import { jsonBody } from "../payloads.ts";
import { artifactPlace, type ArtifactPlace } from "../artifact-place.ts";
import { checkArtifact } from "../artifact-check.ts";
import { filesRoot } from "../system-files.ts";
import { idsFor, readPage } from "./artifacts.ts";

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

/** The check's findings, and the scripts `data-computed` names looked for in the agent's folder, as the agent. */
async function checked(place: Placed, html: string): Promise<{ textElements: number; findings: string[] }> {
  const check = checkArtifact(html, place.folder);
  const findings = [...check.findings];
  for (const one of check.computed) {
    const read = await readUnder(place.agent, { under: place.under, paths: one.paths, maxBytes: 1024 * 1024 });
    if (!read.some((found) => "bytes" in found)) findings.push(`data-computed names ${one.named}, which is not in the folder.`);
  }
  return { textElements: check.textElements, findings };
}

/** A page's `<title>`, its words as a person reads them: the few entities a title holds written out, its spaces one. */
function titleOf(html: string): string | null {
  const raw = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1];
  const words = raw?.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, " ").trim();
  return words ? words.slice(0, 120) : null;
}

const said = (findings: string[]) => (findings.length === 0 ? "The page is what an artifact is: one file, its words its own." : `${findings.length === 1 ? "One thing" : `${findings.length} things`} to look at: ${findings.join(" ")}`);

export function registerArtifactAgentRoutes(control: ControlApp, deps: ControlDeps): void {
  control.post("/artifacts/link", async (c) => {
    const body = ((await jsonBody(c)) ?? {}) as Record<string, unknown>;
    const asked = agentPath(deps, typeof body.agent === "string" ? body.agent : "", typeof body.path === "string" ? body.path : "");
    if ("ok" in asked) return c.json({ error: asked.plain, plain: asked.plain }, asked.status);
    const place = artifactPlace(deps, c.get("principal"), asked.agent, asked.path);
    if (!place.ok) return c.json({ error: place.plain, plain: place.plain }, place.status);
    const ids = await idsFor(place);
    if ("status" in ids) return c.json({ error: "no ids given", plain: ids.status === 409 ? "The page changed while its words were given ids. Run it again." : ids.status === 413 ? "This page is too large to open on the dashboard." : "That page is not there." }, ids.status);
    // Run in a conversation (the tool's `NOURIDE_GATEWAY_ID` and `NOURIDE_CHAT_ID`, set from the turn): it points there.
    if (typeof body.gateway === "string" && typeof body.chat === "string" && body.gateway && body.chat) deps.sessions?.setArtifact(sessionId(place.agent, body.gateway, body.chat), place.path);
    const page = { kind: "artifact" as const, agentId: place.agent, path: place.path };
    const link = dashboardLink(deps.ctx.config.dashboard, page);
    const check = await checked(place, ids.html);
    const where = link ?? `the dashboard's ${pagePath(page)} (no public address is set, so there is no link to send)`;
    return c.json({ ok: true, link, page: pagePath(page), agent: place.agent, path: place.path, given: ids.given, ...check, note: link ? "linked" : "no public_url", plain: `Its page: ${where}. ${said(check.findings)}` } satisfies ArtifactLink);
  });

  control.get("/artifacts/check", async (c) => {
    const asked = agentPath(deps, c.req.query("agent") ?? "", c.req.query("path") ?? "");
    if ("ok" in asked) return c.json({ error: asked.plain, plain: asked.plain }, asked.status);
    const place = artifactPlace(deps, c.get("principal"), asked.agent, asked.path);
    if (!place.ok) return c.json({ error: place.plain, plain: place.plain }, place.status);
    const read = await readPage(place);
    if ("status" in read) return c.json({ error: read.plain, plain: read.plain }, read.status);
    const check = await checked(place, new TextDecoder("utf-8", { fatal: false }).decode(read.bytes));
    return c.json({ ok: true, ...check, note: `${check.findings.length} findings`, plain: said(check.findings) } satisfies ArtifactChecked);
  });

  // Read as the agent, as every read of its pages is, by whoever may open the page: polled by a page open beside a chat.
  control.get("/artifacts/about", async (c) => {
    const asked = agentPath(deps, c.req.query("agent") ?? "", c.req.query("path") ?? "");
    if ("ok" in asked) return c.json({ error: asked.plain, plain: asked.plain }, asked.status);
    const place = artifactPlace(deps, c.get("principal"), asked.agent, asked.path);
    if (!place.ok) return c.json({ error: place.plain, plain: place.plain }, place.status);
    const read = await readPage(place);
    if ("status" in read) return c.json({ error: read.plain, plain: read.plain }, read.status);
    return c.json({ ok: true, title: titleOf(new TextDecoder("utf-8", { fatal: false }).decode(read.bytes)), sha256: createHash("sha256").update(read.bytes).digest("hex") } satisfies ArtifactAbout);
  });
}
