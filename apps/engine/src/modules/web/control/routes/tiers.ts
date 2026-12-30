/**
 * The model tiers (0.8.0) — the dashboard's way to `[llm.defaults] model`/`small_model`/`high_model`, each helper key's tier,
 * and one agent's own pair. The shape of the budgets beside them: admin for the install's, operator for an agent's,
 * `null` on an agent meaning "inherit the install's". What each answers is `settings/tiers.ts`.
 */

import type { ModelTiersView } from "@nouride/wire";
import { join } from "@nouride/runtime";
import { createLogger, effortRefusal, LLM_EFFORTS, type LoadedAgent } from "@nouride/shared";
import { atLeast } from "@/modules/users/auth.ts";
import type { TierField } from "@/modules/config/settings/tiers.ts";
import type { ControlApp, ControlDeps } from "../types.ts";
import { jsonBody } from "../payloads.ts";
import { INCOMPLETE, NO_SETTINGS, notSaved } from "../plain.ts";

const log = createLogger("control.tiers");

/** Each model a tiers' save can be refused for, as the Models page and an agent's Brain tab name it. */
const TIER_FIELDS: Record<TierField, string> = {
  model: "the default model",
  smallModel: "the small model",
  highModel: "the high model",
  effort: "the effort",
  smallEffort: "the small tier's effort",
  highEffort: "the high tier's effort",
  summaryModel: "the model for compacting a long conversation",
  passModel: "the model for the nightly memory pass",
  steerReplyModel: "the model for the reply under a steered message",
  imageModel: "the model for reading an image",
  learningModel: "the model for skill learning",
};

/**
 * A pack that names no model took the install's when it loaded, so a new default model reaches it by a reload: each
 * agent that follows the old default is reloaded. One that wrote the same itself reloads to what it was.
 */
async function reloadFollowers(registry: ControlDeps["registry"], follows: (agent: LoadedAgent) => boolean): Promise<void> {
  for (const agent of registry.all()) {
    if (!follows(agent)) continue;
    await registry.reload(agent.config.id).catch((err: unknown) => log.warn("an agent on the install's default did not reload onto the new one", { agent_id: agent.config.id, error: String(err) }));
  }
}

/**
 * A tier's effort as sent: a level, or null (empty, `default`) to inherit. One its coding CLI does not offer for the
 * model it is on is refused with the ones it does, as `/effort` and the chat's picker refuse it; an agent on a model
 * takes any of Nouride's levels, and its model sends none it refuses.
 */
function tierEffortOf(deps: ControlDeps, agent: LoadedAgent, value: unknown): { level: string | null } | { error: string; plain: string } {
  if (value !== null && typeof value !== "string") return { error: "a level, or null to inherit", plain: INCOMPLETE };
  const level = (value ?? "").trim();
  if (level === "" || level.toLowerCase() === "default") return { level: null };
  const offered = agent.config.external ? (deps.externalAgents?.efforts.of(agent.config.id).map((entry) => entry.value) ?? []) : [];
  const named = offered.find((one) => one.toLowerCase() === level.toLowerCase()) ?? level.toLowerCase();
  const refusal = effortRefusal(named, offered);
  if (refusal === "no-level") return { error: `\`${level}\` is not a level: ${LLM_EFFORTS.join(", ")}, or default`, plain: "That is not a level. Pick one of the levels shown." };
  if (refusal === "not-offered") return { error: `its CLI does not offer \`${level}\` for the model it is on (it offers: ${offered.join(", ")})`, plain: `${level} is not offered for the model it is on: it offers ${offered.join(", ")}.` };
  return { level: named };
}

export function registerTierRoutes(control: ControlApp, deps: ControlDeps): void {
  control.get("/llm/tiers", (c) => {
    if (!deps.settings) return c.json({ error: "config editing is not available", plain: NO_SETTINGS }, 501);
    return c.json({ ...deps.settings.modelTiers(), editable: true } satisfies ModelTiersView);
  });

  /** Admin: which model the install's work runs on is what it spends. */
  control.post("/llm/tiers", async (c) => {
    if (!deps.settings) return c.json({ error: "config editing is not available", plain: NO_SETTINGS }, 501);
    const principal = c.get("principal");
    if (!atLeast(principal, "admin")) return c.json({ error: "admin only" }, 403);

    const body = await jsonBody(c);
    if (!body) return c.json({ error: "send the settings to change, as an object" }, 400);
    const was = deps.settings.modelTiers().defaults;
    const result = await deps.settings.setModelTiers({ patch: body as Record<string, string>, actor: principal.actor });
    if (!result.ok) return c.json({ error: result.error, plain: notSaved(result.field && TIER_FIELDS[result.field]) }, 400);
    const now = deps.settings.modelTiers().defaults;
    // The effort the same way: a pack that names none took the install's when it loaded. The two tiers' are read
    // where they are used, and need no reload.
    const moved = (agent: LoadedAgent) =>
      (now.model !== was.model && agent.config.llm.provider === was.provider && agent.config.llm.model === was.model) || (now.effort !== was.effort && (agent.config.llm.effort ?? "") === was.effort);
    if (now.model !== was.model || now.effort !== was.effort) await reloadFollowers(deps.registry, moved);
    return c.json({ ok: true, ...deps.settings.modelTiers() } satisfies { ok: true } & Omit<ModelTiersView, "editable">);
  });

  control.post("/agents/:id/tiers", async (c) => {
    if (!deps.settings || !deps.files) return c.json({ error: "config editing is not available", plain: NO_SETTINGS }, 501);
    const principal = c.get("principal");
    if (!atLeast(principal, "operator")) return c.json({ error: "operator only" }, 403);

    const id = c.req.param("id");
    const agent = deps.registry.get(id);
    if (!agent) return c.json({ error: `no agent "${id}"` }, 404);

    const body = ((await jsonBody(c)) ?? {}) as Record<string, unknown>;
    const tiers: { small?: string | null; high?: string | null; smallEffort?: string | null; highEffort?: string | null } = {};
    for (const tier of ["small", "high"] as const) {
      const raw = body[tier];
      if (raw === undefined) continue;
      if (raw !== null && typeof raw !== "string") return c.json({ error: `${tier} must be a model id, or null to inherit the install's`, plain: INCOMPLETE }, 400);
      tiers[tier] = raw;
    }
    for (const key of ["smallEffort", "highEffort"] as const) {
      if (body[key] === undefined) continue;
      const read = tierEffortOf(deps, agent, body[key]);
      if ("error" in read) return c.json({ error: `${key}: ${read.error}`, plain: read.plain }, 400);
      tiers[key] = read.level;
    }

    const result = await deps.settings.saveAgentTiers({
      agentConfigPath: join(agent.dir, "config.toml"),
      reload: () => deps.registry.reload(id),
      tiers,
      actor: principal.actor,
      agentId: id,
    });
    if (!result.ok) return c.json({ error: result.error, plain: notSaved(result.field && TIER_FIELDS[result.field]) }, 400);
    return c.json({ ok: true } satisfies { ok: true });
  });
}
