/**
 * Skills from elsewhere: a search of Nouverse's catalog or the hubs, and an install of one into the pending queue.
 *
 * Install never writes the pool — it raises drafts, decided on the same Pending tab as everything
 * else. So the bar here is the one for raising a draft by hand (operator), not for publishing.
 * Registered before `registerSkillRoutes`, whose `/skills/:name` would otherwise take `hub`.
 */

import type { SkillHubInstall, SkillHubPopular, SkillHubSearch } from "@nouride/wire";
import { atLeast } from "@/modules/users/auth.ts";
import { hubErrorMessage, SOURCE_IDS, type InstallResult, type SourceId } from "@/modules/skills-hub/index.ts";
import type { ControlApp, ControlDeps } from "../types.ts";
import { jsonBody } from "../payloads.ts";

/**
 * What an install from a hub came to, said on the Explore page (0.8.23), worded here from what it found: what waits in
 * Pending, how many were left out, whether its source's scan found something. The hub's own words (a skill's missing
 * file, its scan's verdict, a path that would take the rest) go under Details there, and stay the CLI's.
 */
function installedPlain(result: InstallResult): string {
  const [first] = result.drafts;
  const added = !first ? "Nothing was added to Pending." : result.drafts.length === 1 ? `“${first.name}” is waiting for your approval in Pending.` : `${result.drafts.length} skills are waiting for your approval in Pending.`;
  const left = result.refused.length === 0 ? "" : result.refused.length === 1 ? " One was left out." : ` ${result.refused.length} were left out.`;
  const rest = result.notes.length === 0 ? "" : " Not everything there was taken.";
  const scan = result.drafts.some((draft) => draft.flagged) ? " A scan of where it came from found something: read what it does before you approve it." : "";
  const why = result.refused.length + result.notes.length === 0 ? "" : " Why is under Details.";
  return `${added}${left}${rest}${scan}${why}`;
}

/** A list that did not answer, as the Connectors page's is said: the page shows this and nothing in its place. */
const unreachable = (err: unknown) => ({ error: hubErrorMessage(err), plain: "The list of skills could not be reached. Try again in a moment. Skills you already have are not affected." });

export function registerSkillHubRoutes(control: ControlApp, deps: ControlDeps): void {
  control.get("/skills/hub/search", async (c) => {
    if (!deps.skillHub) return c.json({ error: "the skills hub is not available" }, 501);
    if (!atLeast(c.get("principal"), "operator")) return c.json({ error: "operator only" }, 403);
    const query = (c.req.query("q") ?? "").trim();
    if (!query) return c.json({ error: "`q` is required" }, 400);
    const sources = (c.req.query("source") ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter((s): s is SourceId => (SOURCE_IDS as string[]).includes(s));
    const limit = Number(c.req.query("limit") ?? 8) || 8;
    try {
      const result = await deps.skillHub.search(query, { sources, limit });
      return c.json({ ...result, sources: SOURCE_IDS } satisfies SkillHubSearch);
    } catch (err) {
      return c.json(unreachable(err), 424);
    }
  });

  /** Nouverse's own list, or the most used skills where the catalog is off, for Explore before anything is typed. */
  control.get("/skills/hub/popular", async (c) => {
    if (!deps.skillHub) return c.json({ error: "the skills hub is not available" }, 501);
    if (!atLeast(c.get("principal"), "operator")) return c.json({ error: "operator only" }, 403);
    try {
      const { hits, from, total, syncedAt } = await deps.skillHub.popular();
      return c.json({ hits, from, ...(total !== undefined ? { total } : {}), ...(syncedAt !== undefined ? { syncedAt } : {}) } satisfies SkillHubPopular);
    } catch (err) {
      return c.json(unreachable(err), 424);
    }
  });

  control.post("/skills/hub/install", async (c) => {
    if (!deps.skillHub) return c.json({ error: "the skills hub is not available" }, 501);
    const principal = c.get("principal");
    if (!atLeast(principal, "operator")) return c.json({ error: "operator only" }, 403);
    const body = ((await jsonBody(c)) ?? {}) as Record<string, unknown>;
    if (typeof body.ref !== "string" || !body.ref.trim()) return c.json({ error: "`ref` is required" }, 400);
    // An agent installing through its `nouride` tool names itself, and is then treated as the agent
    // it is: credited, capped, and answered in its own conversation. A name that is not an agent is
    // ignored rather than trusted.
    const asAgent = typeof body.agentId === "string" && deps.registry.get(body.agentId) ? body.agentId : undefined;
    const who = asAgent
      ? {
          agentId: asAgent,
          byAgent: true,
          ...(typeof body.gatewayId === "string" && body.gatewayId ? { gatewayId: body.gatewayId } : {}),
          ...(typeof body.chatId === "string" && body.chatId ? { chatId: body.chatId } : {}),
        }
      : { agentId: principal.actor ?? "operator", byAgent: false };
    try {
      const result = await deps.skillHub.install(body.ref, who);
      return c.json({ ok: result.drafts.length > 0, drafts: result.drafts, refused: result.refused, notes: result.notes, plain: installedPlain(result) } satisfies SkillHubInstall);
    } catch (err) {
      return c.json({ ok: false, error: hubErrorMessage(err), plain: "The skill was not installed. Check where it is from, and try again." }, 400);
    }
  });
}
