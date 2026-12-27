/**
 * As many missions at once for one agent as a person sets: from the install's file or the agent's own, or from either
 * page of the dashboard, to the missions at work. What holds them all is the machine's number, `max_running`: as many
 * as it has room for, until a person sets it.
 */

import { describe, expect, test } from "bun:test";
import { Hono } from "hono";
import { atOnceBy, type Machine } from "@/commons/machine.ts";
import { SettingsService } from "@/modules/config/settings/index.ts";
import { inForceFor } from "@/modules/missions/slots.ts";
import { registerMissionSettingsRoutes } from "@/modules/web/control/routes/mission-settings.ts";
import { INSTALL, settingsBench } from "../config/settings-bench.ts";
import { missionsHarness } from "./harness.ts";

/** Room for four missions at once, the most a machine is given. */
const MACHINE: Machine = { cores: 6, memoryBytes: 8 * 1024 ** 3 };

/** An install on disk with these lines in `[missions]` of its file and of nix's, its missions, and the two pages. */
async function box(lines: { install?: string; nix?: string } = {}) {
  const bench = await settingsBench({ install: INSTALL.replace(/max_running = 3.*/, lines.install ?? ""), nix: `[llm]\nmodel = "m-2"\n\n[missions]\n${lines.nix ?? ""}\n`, machine: MACHINE });
  const { config, configPath, registry } = bench;
  const h = await missionsHarness({ agents: ["nix", "nouva"], ports: { settings: () => inForceFor(config.missions, atOnceBy(MACHINE), registry) } });
  const app = new Hono<{ Variables: { principal: unknown } }>();
  app.use("*", async (c, next) => {
    c.set("principal", { kind: "user", actor: "oli", role: "operator", user: { username: "oli" } });
    await next();
  });
  registerMissionSettingsRoutes(app as never, { ctx: { config, machine: MACHINE }, registry, files: {}, settings: new SettingsService({ config, configPath, registry } as never) } as never);
  const save = async (page: string, body: unknown) => (await app.request(page, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).status;

  const made: string[] = [];
  return {
    bench,
    h,
    /** The Missions page's Limits, and nix's own Settings page. */
    limits: (body: unknown) => save("/policy/missions", body),
    own: (body: unknown) => save("/agents/nix/missions", body),
    /** `count` more of nix's, started one after another. */
    start: async (count: number) => {
      for (let i = 0; i < count; i += 1) made.push((await h.start(`part ${made.length + 1}`, { agentId: "nix" })).id);
    },
    /** How many of them are at work, and what the first that waits was said to wait for. */
    atWork: () => made.filter((id) => h.store.get(id)!.status === "running").length,
    waitsFor: () => made.map((id) => h.missions.queuedFor(id)).find((why) => why !== null) ?? null,
  };
}

describe("ten missions at once for one agent", () => {
  test("in its own file, and the machine's number as high: the fifth starts, and the eleventh is the first to wait", async () => {
    const { start, atWork, waitsFor } = await box({ install: "max_running = 10", nix: "per_agent = 10" });
    await start(5);
    expect(atWork()).toBe(5);
    await start(6);
    expect(atWork()).toBe(10);
    // It names a few of the ten it waits for, and counts the rest.
    expect(waitsFor()).toMatch(/^Nix works on 10 missions at a time and is on "part \d+", "part \d+", "part \d+" and 7 more$/);
  });

  test("in the install's file, for every agent with no number of its own", async () => {
    const { start, atWork, bench } = await box({ install: "per_agent = 10\nmax_running = 10" });
    expect(bench.registry.get("nix")!.config.missionsPerAgent).toBeUndefined();
    await start(10);
    expect(atWork()).toBe(10);
  });

  test("on its Settings page alone: the machine's four are at work and the fifth waits; raised on the Missions page, it starts by itself", async () => {
    const { start, atWork, waitsFor, own, limits, h, bench } = await box();
    expect(await own({ perAgent: 10 })).toBe(200);
    expect(bench.pack()).toContain("per_agent = 10");
    await start(5);
    expect(atWork()).toBe(4);
    expect(waitsFor()).toStartWith("this machine runs 4 missions at a time and is running ");
    expect(await limits({ maxRunning: 10 })).toBe(200);
    h.missions.tick();
    expect([atWork(), waitsFor()]).toEqual([5, null]);
  });

  test("on the Missions page, every agent's, in the one save that raises the machine's", async () => {
    const { start, atWork, limits, bench } = await box();
    expect(await limits({ perAgent: 10, maxRunning: 20 })).toBe(200);
    expect(bench.config.missions).toMatchObject({ perAgent: 10, maxRunning: 20 });
    await start(10);
    expect(atWork()).toBe(10);
  });

  test("none, or a part of one, is refused on both pages, and neither file is touched", async () => {
    const { own, limits, bench } = await box({ install: "max_running = 2", nix: "per_agent = 2" });
    const before = [bench.file(), bench.pack()];
    for (const perAgent of [0, 1.5, -1]) expect([perAgent, await own({ perAgent }), await limits({ perAgent })]).toEqual([perAgent, 400, 400]);
    expect([bench.file(), bench.pack()]).toEqual(before);
  });
});
