/**
 * What a mission is said to work on: the model of the tier its turns take, named to the person in the chat it reports
 * to as it starts and on its page while it is open, since the stronger model costs more than the agent's own. The
 * words are made from the same rule the turn is given its model by, so the two cannot part; where a coding CLI stayed
 * on the agent's own model, the page says that and names the stronger model it could not switch to.
 */

import { describe, expect, test } from "bun:test";
import { Hono } from "hono";
import type { MissionWorksOn } from "@nouride/wire";
import { startedNotice } from "@/modules/missions/notices.ts";
import { worksOnLine, worksOnOf, worksOnPort } from "@/modules/missions/works-on.ts";
import { registerMissionRoutes } from "@/modules/web/control/routes/missions.ts";
import { missionsHarness, NO_APPROVALS, STARTERS_CTX } from "./harness.ts";

const install = { provider: "main", highModel: "install-strong" };
const llm = { provider: "main", model: "own-model" };
const CLI = { name: "Claude Code", runsOn: "Opus 5.5", kept: null };

describe("the model a mission works on, as it is said", () => {
  test("an agent on a model: its stronger model where one is set, its own where none is", () => {
    expect(worksOnOf({ llm: { ...llm, highModel: "strong-model" } }, install, null)).toEqual({ model: "strong-model", stronger: true });
    // The install's, while it runs on the install's provider.
    expect(worksOnOf({ llm }, install, null)).toEqual({ model: "install-strong", stronger: true });
    expect(worksOnOf({ llm }, { provider: "main" }, null)).toEqual({ model: "own-model", stronger: false });
  });

  test("an agent a coding CLI answers: the CLI's stronger model, else the one it runs on, else what the CLI opens on", () => {
    expect(worksOnOf({ llm, external: { model: "sonnet", highModel: "opus" } }, install, CLI)).toEqual({ model: "opus", cli: "Claude Code", stronger: true });
    expect(worksOnOf({ llm, external: { model: "sonnet" } }, install, CLI)).toEqual({ model: "sonnet", cli: "Claude Code", stronger: false });
    // No model named at all: the CLI's own default, by the name its last session opened on, or none before its first.
    expect(worksOnOf({ llm, external: {} }, install, CLI)).toEqual({ model: "Opus 5.5", cli: "Claude Code", stronger: false });
    expect(worksOnOf({ llm, external: {} }, install, { ...CLI, runsOn: null })).toEqual({ cli: "Claude Code", stronger: false });
  });

  test("a coding CLI that stayed on the agent's own: that model, not the stronger one, which is named as kept", () => {
    const kept = { ...CLI, kept: "huge" };
    expect(worksOnOf({ llm, external: { model: "sonnet", highModel: "huge" } }, install, kept)).toEqual({ model: "sonnet", cli: "Claude Code", stronger: false, kept: "huge" });
    expect(worksOnOf({ llm, external: { highModel: "huge" } }, install, kept)).toEqual({ model: "Opus 5.5", cli: "Claude Code", stronger: false, kept: "huge" });
  });

  test("the daemon's port reads the agent as loaded now, asks of its CLI only where one answers it, and says nothing of one that is gone", () => {
    const asked: string[] = [];
    const agents: Record<string, { config: { llm: typeof llm & { highModel?: string }; external?: { model?: string; highModel?: string } } }> = {
      nova: { config: { llm: { ...llm, highModel: "strong-model" } } },
      nix: { config: { llm, external: { model: "sonnet", highModel: "opus" } } },
    };
    const chosen: Record<string, { model?: string; effort?: string }> = {};
    const port = worksOnPort({ agent: (id) => agents[id], install: () => install, cli: (agentId, missionId) => (asked.push(`${agentId}:${missionId}`), CLI), chosen: (_agentId, missionId) => chosen[missionId] ?? {} });
    expect(port({ id: "m1", agentId: "nova" })).toEqual({ model: "strong-model", stronger: true });
    expect(port({ id: "m2", agentId: "nix" })).toEqual({ model: "opus", cli: "Claude Code", stronger: true });
    expect(port({ id: "m3", agentId: "gone" })).toBeNull();
    expect(asked).toEqual(["nix:m2"]);
    // A stronger model set while a mission is open is its next turn's, and the next reading's.
    agents.nova!.config.llm.highModel = "stronger-still";
    expect(port({ id: "m1", agentId: "nova" })).toEqual({ model: "stronger-still", stronger: true });
    // A model a person chose for one mission is that mission's: the next reading says it, and another's stays.
    chosen.m1 = { model: "picked-model" };
    expect(port({ id: "m1", agentId: "nova" })).toEqual({ model: "picked-model", stronger: false, chosen: true, own: "stronger-still" });
    expect(port({ id: "m4", agentId: "nova" })).toEqual({ model: "stronger-still", stronger: true });
  });

  test("a model a person chose: that one, said as chosen, with the one it takes by itself for the picker", () => {
    expect(worksOnOf({ llm: { ...llm, highModel: "strong-model" } }, install, null, { model: "picked" })).toEqual({ model: "picked", stronger: false, chosen: true, own: "strong-model" });
    expect(worksOnOf({ llm, external: { model: "sonnet", highModel: "opus" } }, install, CLI, { model: "haiku" })).toEqual({ model: "haiku", cli: "Claude Code", stronger: false, chosen: true, own: "opus" });
    // No model named for its CLI: what it takes by itself is the one its last session opened on.
    expect(worksOnOf({ llm, external: {} }, install, CLI, { model: "haiku" })).toEqual({ model: "haiku", cli: "Claude Code", stronger: false, chosen: true, own: "Opus 5.5" });
    // Its CLI could not switch to the chosen one: it works on the agent's own, and the chosen one is named as kept.
    expect(worksOnOf({ llm, external: { model: "sonnet" } }, install, { ...CLI, kept: "haiku" }, { model: "haiku" })).toEqual({ model: "sonnet", cli: "Claude Code", stronger: false, kept: "haiku", chosen: true, own: "sonnet" });
  });
});

describe("the effort a mission works at, as it is said", () => {
  test("its stronger model's effort: the pack's own, else the install's, else the agent's own effort, else none", () => {
    expect(worksOnOf({ llm: { ...llm, effort: "low", highEffort: "xhigh" } }, { ...install, highEffort: "high" }, null)).toMatchObject({ effort: "xhigh" });
    expect(worksOnOf({ llm: { ...llm, effort: "low" } }, { ...install, highEffort: "high" }, null)).toMatchObject({ effort: "high" });
    expect(worksOnOf({ llm: { ...llm, effort: "low" } }, install, null)).toMatchObject({ effort: "low" });
    expect(worksOnOf({ llm }, install, null)).toEqual({ model: "install-strong", stronger: true });
  });

  test("an agent a coding CLI answers: a level its CLI names itself counts, for its stronger model first and its own after", () => {
    expect(worksOnOf({ llm: { ...llm, highEffort: "ultra" }, external: { model: "sonnet", effort: "turbo" } }, install, CLI)).toMatchObject({ effort: "ultra" });
    expect(worksOnOf({ llm, external: { model: "sonnet", effort: "turbo" } }, install, CLI)).toMatchObject({ effort: "turbo" });
  });

  test("one chosen for this mission: that level, said as chosen, with the one it takes by itself for the picker", () => {
    expect(worksOnOf({ llm: { ...llm, highEffort: "xhigh" } }, install, null, { effort: "max" })).toEqual({ model: "install-strong", stronger: true, effort: "max", effortChosen: true, ownEffort: "xhigh" });
    // Nothing it would ask for by itself: none is offered back by name.
    expect(worksOnOf({ llm }, install, null, { effort: "max" })).toEqual({ model: "install-strong", stronger: true, effort: "max", effortChosen: true });
  });

  test("the start notice says the level after the model's name, and that it was chosen where only the level was", () => {
    expect(worksOnLine({ model: "strong", stronger: true, effort: "xhigh" })).toBe("Works on its stronger model, `strong` at xhigh, which costs more than its own.");
    expect(worksOnLine({ model: "strong", stronger: true, effort: "max", effortChosen: true })).toBe("Works on its stronger model, `strong` at max (chosen for this mission), which costs more than its own.");
    expect(worksOnLine({ model: "picked", stronger: false, chosen: true, effort: "max", effortChosen: true })).toBe("Works on `picked` at max, chosen for this mission.");
    expect(worksOnLine({ cli: "Claude Code", stronger: false, effort: "high" })).toBe("Works on its own model, Claude Code's default at high: no stronger model is set.");
    expect(worksOnLine({ model: "own", stronger: false })).toBe("Works on its own model, `own`: no stronger model is set.");
  });
});

describe("the start notice names the model", () => {
  const BASE = { id: "msn_0123456789abcdef", title: "The login bug", goal: "Fix the login bug", checks: ["bun test"], reviewOn: false, accept: true, jobId: null };

  test("the stronger model, with what it costs; the agent's own, with why", () => {
    expect(worksOnLine({ model: "strong-model", stronger: true })).toBe("Works on its stronger model, `strong-model`, which costs more than its own.");
    expect(worksOnLine({ model: "own-model", stronger: false })).toBe("Works on its own model, `own-model`: no stronger model is set.");
    // A coding CLI's own default it has not named yet is said as that.
    expect(worksOnLine({ cli: "Claude Code", stronger: false })).toBe("Works on its own model, Claude Code's default: no stronger model is set.");
    expect(worksOnLine({ model: "sonnet", cli: "Claude Code", stronger: false, kept: "huge" })).toBe("Works on its own model, `sonnet`: Claude Code could not switch to its stronger model, `huge`.");
  });

  test("a model chosen for the mission is said as chosen, and one its CLI could not switch to as that", () => {
    expect(worksOnLine({ model: "picked", stronger: false, chosen: true, own: "strong-model" })).toBe("Works on `picked`, chosen for this mission.");
    expect(worksOnLine({ model: "sonnet", cli: "Claude Code", stronger: false, kept: "haiku", chosen: true })).toBe("Works on its own model, `sonnet`: Claude Code could not switch to `haiku`, chosen for this mission.");
    expect(startedNotice(BASE, { model: "picked", stronger: false, chosen: true })).toContain("\n\nWorks on `picked`, chosen for this mission.\n1 check + you accept");
  });

  test("on a line of its own above how it is judged, and absent where the daemon cannot say", () => {
    expect(startedNotice(BASE, { model: "strong-model", stronger: true })).toBe(
      "▶ The login bug (msn_012345)\n\nFix the login bug\n\nWorks on its stronger model, `strong-model`, which costs more than its own.\n1 check + you accept · stop: /mission stop msn_012345",
    );
    expect(startedNotice(BASE, null)).toBe("▶ The login bug (msn_012345)\n\nFix the login bug\n\n1 check + you accept · stop: /mission stop msn_012345");
  });

  test("a mission that starts tells its chat the model, as the daemon says it for that mission", async () => {
    const h = await missionsHarness({ worksOn: (mission) => (mission.agentId === "nova" ? { model: "strong-model", stronger: true } : { model: "own-model", stronger: false }) });
    const strong = await h.start("on the stronger model");
    const own = await h.start("on its own", { agentId: "nox" });
    expect(h.told.find((said) => said.mission === strong.id)?.text).toContain("\n\nWorks on its stronger model, `strong-model`, which costs more than its own.\n");
    expect(h.told.find((said) => said.mission === own.id)?.text).toContain("\n\nWorks on its own model, `own-model`: no stronger model is set.\n");
  });
});

describe("the mission's page reads the model", () => {
  /** The routes over a harness whose daemon says what each mission works on. */
  async function routes(worksOn: (agentId: string) => MissionWorksOn | null) {
    const h = await missionsHarness({ worksOn: (mission) => worksOn(mission.agentId), settings: { perAgent: 2, maxRunning: 4 } });
    const control = new Hono<{ Variables: { principal: unknown } }>();
    control.use("*", async (c, next) => {
      c.set("principal", { kind: "user", actor: "operator", role: "operator", user: { id: "usr_1", username: "op", displayName: "op" } });
      await next();
    });
    registerMissionRoutes(control as never, { ctx: STARTERS_CTX, missions: h.missions, notes: h.notes, approvals: NO_APPROVALS, audit: { record: () => {} } } as never);
    const read = async (id: string) => ((await (await control.request(`/missions/${id}`)).json()) as { mission: { worksOn?: MissionWorksOn } }).mission.worksOn;
    const listed = async () => Object.fromEntries(((await (await control.request("/missions")).json()) as { missions: { id: string; worksOn?: MissionWorksOn }[] }).missions.map((one) => [one.id, one.worksOn]));
    return { h, read, listed };
  }

  test("an open mission carries it, on its page and in the list: the stronger model, or the one its coding CLI kept", async () => {
    const kept: MissionWorksOn = { model: "sonnet", cli: "Claude Code", stronger: false, kept: "huge" };
    const { h, read, listed } = await routes((agentId) => (agentId === "nova" ? { model: "strong-model", stronger: true } : kept));
    const strong = await h.start("on the stronger model");
    const stayed = await h.start("its CLI stayed on its own", { agentId: "nox" });
    expect(await read(strong.id)).toEqual({ model: "strong-model", stronger: true });
    expect(await read(stayed.id)).toEqual(kept);
    expect(await listed()).toEqual({ [strong.id]: { model: "strong-model", stronger: true }, [stayed.id]: kept });
  });

  test("an ended mission carries none: its agent as set up now says nothing of what its turns ran on", async () => {
    const { h, read } = await routes(() => ({ model: "strong-model", stronger: true }));
    const mission = await h.start();
    expect(await read(mission.id)).toEqual({ model: "strong-model", stronger: true });
    h.missions.stop(mission.id, "Gading");
    expect(await read(mission.id)).toBeUndefined();
  });

  test("and a daemon that cannot say (an agent that is gone) leaves the field out", async () => {
    const { h, read } = await routes(() => null);
    const mission = await h.start();
    expect(await read(mission.id)).toBeUndefined();
  });
});
