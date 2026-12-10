/**
 * The active artifact of a conversation, as the dashboard's chat shows and changes it:
 *
 *   GET /sessions/:id/artifact                      the one it points at, and the agent's artifacts to switch to
 *   PUT /sessions/:id/artifact  { path | null }     switch to another, or clear
 *
 * For whoever may open the conversation; a change for whoever may write in it. The rules are the pointer's
 * (`pipeline/active-artifact.ts`): the agent's own folder, the real path under `artifacts/`, an `.html` file there.
 * Someone who is not an admin sees and picks only an agent's that is on, as its artifacts' pages let them open.
 */

import { listDir } from "@nouride/runtime";
import { privateWorkspace } from "@nouride/persona";
import { sessionIdFor } from "@nouride/shared";
import type { ActiveArtifact } from "@nouride/wire";
import { atLeast, type Principal } from "@/modules/users/auth.ts";
import { artifactIn } from "@/modules/pipeline/active-artifact.ts";
import { pagePath } from "@/modules/web/links.ts";
import type { ControlApp, ControlDeps } from "../types.ts";
import { jsonBody } from "../payloads.ts";
import { conversationFor } from "../conversation.ts";
import { readerOf } from "../whose.ts";

const NOT_THERE = { error: "no such conversation", plain: "That conversation is not there any more. Reload the page." };
/** The most pages listed to switch to: a choice, past what a menu reads. */
const LISTED = 100;

/** An artifact's name: its folder's under `artifacts/`, else the file's. */
const nameOf = (path: string) => {
  const parts = path.split("/");
  return parts.length > 2 ? parts[1]! : parts.at(-1)!;
};

/** The agent's `.html` files under `artifacts/`, three folders deep at most, no link followed. */
function artifactsOf(workspaceDir: string, agentId: string): string[] {
  const found: string[] = [];
  const walk = (dir: string, rel: string, depth: number) => {
    for (const entry of listDir(`${dir}/${rel}`)) {
      if (found.length >= LISTED) return;
      const path = `${rel}/${entry.name}`;
      if (entry.isDirectory && depth < 3 && !entry.name.startsWith(".")) walk(dir, path, depth + 1);
      else if (entry.isFile && /\.html?$/i.test(entry.name)) found.push(path);
    }
  };
  walk(privateWorkspace(workspaceDir, agentId), "artifacts", 1);
  return found.sort();
}

export function registerActiveArtifactRoutes(control: ControlApp, deps: ControlDeps): void {
  const workspaceDir = () => deps.ctx.config.daemon.workspaceDir;
  /** Whether this person may open the agent's artifacts at all: an admin any agent's, anyone else an agent that is on. */
  const mayOpenOf = (principal: Principal, agentId: string) => atLeast(principal, "admin") || deps.registry.get(agentId)?.config.enabled === true;
  const answer = (principal: Principal, agentId: string, id: string): ActiveArtifact => {
    const path = deps.sessions?.activeArtifact(id) ?? null;
    const open = mayOpenOf(principal, agentId);
    const choices = open ? artifactsOf(workspaceDir(), agentId).map((one) => ({ path: one, name: nameOf(one) })) : [];
    if (!path || !open) return { path: null, name: null, page: null, choices };
    return { path, name: nameOf(path), page: `/dashboard${pagePath({ kind: "artifact", agentId, path })}`, choices };
  };

  control.get("/sessions/:id/artifact", (c) => {
    const session = conversationFor(deps, readerOf(c.get("principal"), deps.ctx.config.people), c.req.param("id"));
    if (!session) return c.json(NOT_THERE, 404);
    return c.json(answer(c.get("principal"), session.agentId, sessionIdFor(session)) satisfies ActiveArtifact);
  });

  control.put("/sessions/:id/artifact", async (c) => {
    const principal = c.get("principal");
    if (!atLeast(principal, "operator")) return c.json({ error: "operator only", plain: "Changing this takes a member's account." }, 403);
    const session = conversationFor(deps, readerOf(principal, deps.ctx.config.people), c.req.param("id"));
    if (!session) return c.json(NOT_THERE, 404);
    const body = ((await jsonBody(c)) ?? {}) as Record<string, unknown>;
    const asked = body.path === null ? null : typeof body.path === "string" ? body.path : undefined;
    if (asked === undefined) return c.json({ error: "path: a page, or null", plain: "Pick a page, or clear it." }, 400);
    if (asked !== null && (!mayOpenOf(principal, session.agentId) || artifactIn(workspaceDir(), session.agentId, asked) !== asked)) {
      return c.json({ error: "not one of the agent's artifacts", plain: "That is not one of this agent's pages in its artifacts folder." }, 400);
    }
    const id = sessionIdFor(session);
    deps.sessions?.setArtifact(id, asked);
    return c.json(answer(principal, session.agentId, id) satisfies ActiveArtifact);
  });
}
