/**
 * `/llm/tiers` and `/agents/:id/tiers` over HTTP — what the Models page and an agent's Brain tab send (0.8.0). The
 * install's tiers are an admin's, as the spend cap is; an agent's own pair an operator's, as its budgets are. The
 * settings service is a recorder here — what it does with a value is `config/settings-tiers.test.ts`.
 */

import { describe, expect, test } from "bun:test";
import { Hono } from "hono";
import { registerTierRoutes } from "@/modules/web/control/routes/tiers.ts";

const VIEW = { defaults: { provider: "main", model: "m", smallModel: "", highModel: "", effort: "medium", smallEffort: "", highEffort: "" }, helpers: { summaryModel: "", passModel: "", steerReplyModel: "", imageModel: "", learningModel: "" }, passProvider: "" };

/** Three agents: two on the install's default pair, one on a model of its own. */
const AGENTS = [
  { dir: "/packs/nouva", config: { id: "nouva", llm: { provider: "main", model: "m", effort: "medium" } } },
  { dir: "/packs/nox", config: { id: "nox", llm: { provider: "main", model: "m", effort: "xhigh" } } },
  { dir: "/packs/nexa", config: { id: "nexa", llm: { provider: "main", model: "nexa-own", effort: "medium" } } },
  // One a coding CLI answers, whose CLI listed the efforts its model offers.
  { dir: "/packs/claude", config: { id: "claude", llm: { provider: "", model: "" }, external: { cli: "claude-code" } } },
];

function app(role: "admin" | "operator" | "viewer") {
  const calls: { what: string; args: Record<string, unknown> }[] = [];
  const reloaded: string[] = [];
  let view = VIEW;
  const control = new Hono<{ Variables: { principal: unknown } }>();
  control.use("*", async (c, next) => {
    c.set("principal", { kind: "user", actor: role, role, user: { username: role } });
    await next();
  });
  registerTierRoutes(control as never, {
    files: {},
    registry: { get: (id: string) => AGENTS.find((agent) => agent.config.id === id), all: () => AGENTS.filter((agent) => agent.config.llm.provider), reload: async (id: string) => void reloaded.push(id) },
    externalAgents: { efforts: { of: (id: string) => (id === "claude" ? ["low", "medium", "high", "xhigh"].map((value) => ({ value })) : []) } },
    settings: {
      modelTiers: () => view,
      setModelTiers: async (args: { patch: Record<string, string> }) => {
        calls.push({ what: "install", args });
        if (args.patch.model) view = { ...view, defaults: { ...view.defaults, model: args.patch.model } };
        if (args.patch.effort !== undefined) view = { ...view, defaults: { ...view.defaults, effort: args.patch.effort } };
        return { ok: true, restartRequired: false };
      },
      saveAgentTiers: async (args: Record<string, unknown>) => (calls.push({ what: "agent", args }), { ok: true, restartRequired: false }),
    },
  } as never);
  const post = (path: string, body: unknown) => control.request(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { control, calls, reloaded, post };
}

describe("the install's tiers", () => {
  test("read by anyone signed in, with whether this daemon can change them", async () => {
    const response = await app("viewer").control.request("/llm/tiers");
    expect(await response.json()).toEqual({ ...VIEW, editable: true });
  });

  test("changed by an admin only — which model the install's work runs on is what it spends", async () => {
    const admin = app("admin");
    expect((await admin.post("/llm/tiers", { smallModel: "m-small", summaryModel: "small" })).status).toBe(200);
    expect(admin.calls).toEqual([{ what: "install", args: { patch: { smallModel: "m-small", summaryModel: "small" }, actor: "admin" } }]);
    for (const role of ["operator", "viewer"] as const) {
      const other = app(role);
      expect((await other.post("/llm/tiers", { smallModel: "m-small" })).status, role).toBe(403);
      expect(other.calls, role).toEqual([]);
    }
  });

  test("a new default model reloads each agent that took the old one, so it answers on the new one", async () => {
    const admin = app("admin");
    expect((await admin.post("/llm/tiers", { model: "m-new" })).status).toBe(200);
    expect(admin.reloaded).toEqual(["nouva", "nox"]);
  });

  test("a new default effort reloads each agent that took the old one, and none that names its own", async () => {
    const admin = app("admin");
    expect((await admin.post("/llm/tiers", { effort: "high" })).status).toBe(200);
    // Nox thinks at its own xhigh: the install's was never its, and it is left as it is.
    expect(admin.reloaded).toEqual(["nouva", "nexa"]);
    // A tier's effort is read where it is used: no agent is reloaded for one.
    const other = app("admin");
    await other.post("/llm/tiers", { highEffort: "xhigh" });
    expect(other.reloaded).toEqual([]);
  });

  test("a save that leaves the default model as it was reloads no agent", async () => {
    const admin = app("admin");
    await admin.post("/llm/tiers", { smallModel: "m-small" });
    await admin.post("/llm/tiers", { model: "m" });
    expect(admin.reloaded).toEqual([]);
  });

  test("a body that is not an object is refused before the service sees it", async () => {
    const admin = app("admin");
    expect((await admin.post("/llm/tiers", ["small"])).status).toBe(400);
    expect((await admin.post("/llm/tiers", null)).status).toBe(400);
    expect(admin.calls).toEqual([]);
  });
});

describe("one agent's own pair", () => {
  test("an operator's: a model id, or null to inherit, into that agent's own file", async () => {
    const operator = app("operator");
    expect((await operator.post("/agents/nox/tiers", { small: "nox-small", high: null })).status).toBe(200);
    expect(operator.calls).toEqual([{ what: "agent", args: expect.objectContaining({ agentConfigPath: "/packs/nox/config.toml", tiers: { small: "nox-small", high: null }, agentId: "nox" }) }]);
    expect((await app("viewer").post("/agents/nox/tiers", { small: "x" })).status).toBe(403);
  });

  test("each tier's effort: a level, or null or default to inherit, into that agent's own file", async () => {
    const operator = app("operator");
    expect((await operator.post("/agents/nox/tiers", { smallEffort: "low", highEffort: "XHigh" })).status).toBe(200);
    expect((await operator.post("/agents/nox/tiers", { smallEffort: null, highEffort: "Default" })).status).toBe(200);
    expect(operator.calls.map((call) => call.args.tiers)).toEqual([{ smallEffort: "low", highEffort: "xhigh" }, { smallEffort: null, highEffort: null }]);
  });

  test("a level that is none refused with the levels named; one an agent's CLI does not offer, with what it offers; nothing written", async () => {
    const operator = app("operator");
    const refused = async (agent: string, body: Record<string, unknown>) => {
      const response = await operator.post(`/agents/${agent}/tiers`, body);
      return { status: response.status, ...((await response.json()) as { error: string; plain: string }) };
    };
    expect(await refused("nox", { highEffort: "turbo" })).toEqual({ status: 400, error: "highEffort: `turbo` is not a level: low, medium, high, xhigh, max, or default", plain: "That is not a level. Pick one of the levels shown." });
    expect(await refused("claude", { highEffort: "max" })).toEqual({ status: 400, error: "highEffort: its CLI does not offer `max` for the model it is on (it offers: low, medium, high, xhigh)", plain: "max is not offered for the model it is on: it offers low, medium, high, xhigh." });
    expect(await refused("nox", { smallEffort: 3 })).toMatchObject({ status: 400 });
    expect(operator.calls).toEqual([]);
    // What the CLI offers is taken, and an agent on a model takes any level: its model sends none it refuses.
    expect((await operator.post("/agents/claude/tiers", { highEffort: "xhigh" })).status).toBe(200);
    expect((await operator.post("/agents/nox/tiers", { highEffort: "max" })).status).toBe(200);
  });

  test("anything but text or null, or an agent that is not there, is refused and nothing is written", async () => {
    const operator = app("operator");
    expect((await operator.post("/agents/nox/tiers", { small: 5 })).status).toBe(400);
    expect((await operator.post("/agents/ghost/tiers", { small: "x" })).status).toBe(404);
    expect(operator.calls).toEqual([]);
  });
});
