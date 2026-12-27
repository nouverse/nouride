/**
 * The limits of a mission under way, changed by a person on its page. In force at the next check, with nothing at work
 * cut; never at or under what is spent; the wait at a limit ended by the change itself; and no agent's to do. Each asked
 * of the service or of the page's own route, on the missions' real store.
 */

import { describe, expect, test } from "bun:test";
import { Hono } from "hono";
import type { ToolContext } from "@nouride/shared";
import { createMissionTools } from "@/modules/tools/builtins/mission.ts";
import { registerMissionRoutes } from "@/modules/web/control/routes/missions.ts";
import { missionsHarness, NO_APPROVALS } from "./harness.ts";

const HOUR = 3_600_000;
const cli = (agentId: string) => agentId === "nova";

type Harness = Awaited<ReturnType<typeof missionsHarness>>;
type Answer = { status: number; body: { limits?: Record<string, number>; goesOn?: boolean; note?: string; plain?: string; error?: string } };

/** The page's route over `h`, for an account by its id: `usr_1` holds the chat the harness starts missions from. */
function page(h: Harness) {
  const audited: { action: string; actor: string; details?: Record<string, unknown> }[] = [];
  const PEOPLE = [{ key: "one", name: "One", ids: ["web:usr_1", "telegram:8142"] }, { key: "two", name: "Two", ids: ["web:usr_2"] }];
  let principal: unknown;
  const control = new Hono<{ Variables: { principal: unknown } }>();
  control.use("*", async (c, next) => (c.set("principal", principal), await next()));
  registerMissionRoutes(control as never, {
    ctx: { config: { people: PEOPLE } },
    missions: h.missions,
    notes: h.notes,
    approvals: NO_APPROVALS,
    audit: { record: (entry: (typeof audited)[number]) => audited.push(entry) },
  } as never);
  const change = async (id: string, body: unknown, as = "usr_1", role = "operator"): Promise<Answer> => {
    principal = { kind: "user", actor: as, role, user: { id: as, username: as, displayName: as === "usr_1" ? "One" : "Two", role } };
    const response = await control.request(`/missions/${id}/limits`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { status: response.status, body: (await response.json()) as Answer["body"] };
  };
  return { change, audited };
}

describe("a mission at work", () => {
  test("takes the new number at the next check, its turn not cut and none added", async () => {
    const h = await missionsHarness({ settings: { limitTurns: 2 } });
    const mission = await h.start();
    const queued = h.queued.length;
    const { change, audited } = page(h);
    const answer = await change(mission.id, { turns: 3 });
    expect(answer).toEqual({ status: 200, body: { limits: { hours: 8, turns: 3, tokens: 50_000_000 }, goesOn: false, note: "Its limits are changed.", plain: "Saved. It holds from now on, and what it is doing goes on." } });
    expect(h.stopped).toEqual([]);
    expect(h.queued).toHaveLength(queued);
    expect(audited).toEqual([{ action: "mission_limits", actor: "usr_1", agentId: "nova", details: { mission: mission.id, from: { hours: 8, turns: 2, tokens: 50_000_000 }, to: { hours: 8, turns: 3, tokens: 50_000_000 } } }] as never);
    h.turn(mission);
    h.turn(mission);
    expect(h.store.get(mission.id)!.status).toBe("running");
    h.turn(mission);
    expect(h.store.get(mission.id)).toMatchObject({ waitKind: "limit", reason: "its turn limit (3 turns)" });
  });

  test("a lower one stops it sooner: a coding CLI's turn, hours long, at the minute's check", async () => {
    const h = await missionsHarness({ runsOnCli: cli });
    const mission = await h.start();
    h.missions.shapeFor("nova", h.queued.at(-1)!);
    h.tick(HOUR);
    expect((await page(h).change(mission.id, { hours: 1.5 })).status).toBe(200);
    h.missions.tick();
    expect(h.stopped).toEqual([]);
    h.tick(0.6 * HOUR);
    h.missions.tick();
    expect(h.store.get(mission.id)).toMatchObject({ waitKind: "limit", reason: "its time limit (1h30m of work)" });
  });

  test("the settings and the other missions keep theirs, and it is kept across a restart", async () => {
    const h = await missionsHarness({ settings: { perAgent: 2 } });
    const [one, two] = [await h.start("one"), await h.start("two")];
    await page(h).change(one.id, { hours: 20, tokens: 90_000_000 });
    h.restart();
    expect(h.missions.get(one.id)!.limits).toEqual({ hours: 20, turns: 50, tokens: 90_000_000 });
    expect(h.missions.get(two.id)!.limits).toEqual({ hours: 8, turns: 50, tokens: 50_000_000 });
    expect(h.settings).toMatchObject({ limitHours: 8, limitTokens: 50_000_000 });
  });

  test("its chat hears of 80% again, by the new number, and once", async () => {
    const h = await missionsHarness({ settings: { limitTurns: 5 } });
    const mission = await h.start();
    const warned = () => h.told.filter((one) => one.text.includes("used 80%")).map((one) => /its \d+ turns/.exec(one.text)?.[0]);
    for (let i = 0; i < 4; i += 1) h.turn(mission);
    expect(warned()).toEqual(["its 5 turns"]);
    await page(h).change(mission.id, { turns: 10 });
    for (let i = 0; i < 3; i += 1) h.turn(mission);
    expect(warned()).toEqual(["its 5 turns"]);
    h.turn(mission);
    h.turn(mission);
    expect(warned()).toEqual(["its 5 turns", "its 10 turns"]);
  });
});

describe("queued, paused, or waiting for something else", () => {
  test("each takes it and stays as it is", async () => {
    const h = await missionsHarness();
    const first = await h.start("the first");
    const second = await h.start("the second");
    const { change } = page(h);
    expect((await change(second.id, { hours: 3 })).body).toMatchObject({ goesOn: false, plain: "Saved. It holds from now on." });
    expect(h.store.get(second.id)).toMatchObject({ status: "queued", limits: { hours: 3 } });
    h.missions.pause(first.id, "One");
    const ofFirst = () => h.queued.filter((one) => one.chatId === first.id).length;
    const queued = ofFirst();
    expect((await change(first.id, { hours: 3 })).body).toMatchObject({ goesOn: false, plain: "Saved. It stays paused until you press Resume." });
    expect(h.store.get(first.id)).toMatchObject({ status: "waiting", waitKind: "paused", limits: { hours: 3 } });
    expect(ofFirst()).toBe(queued);
  });

  test("a question it waits on stays open: a limit is no answer to it", async () => {
    const h = await missionsHarness();
    const mission = await h.start();
    h.turn(mission, {}, () => h.missions.ask(mission.id, { question: "Which one?" }));
    expect((await page(h).change(mission.id, { turns: 70 })).body.goesOn).toBe(false);
    expect(h.store.get(mission.id)).toMatchObject({ status: "waiting", waitKind: "input", limits: { turns: 70 } });
  });

  test("while its checks run it is kept too: what the checks end with does not put the old one back", async () => {
    const h = await missionsHarness();
    let passed = (_: { passed: true; failed: null }) => {};
    h.setChecks(() => new Promise((done) => (passed = done)));
    h.reviewerDown();
    const mission = await h.start("ship it", { checks: ["test -s out.md"] });
    h.turn(mission, {}, () => h.missions.claim(mission.id, { kind: "done", summary: "Done.", report: "wrote out.md", files: [] }));
    expect(h.store.get(mission.id)!.status).toBe("checking");
    expect((await page(h).change(mission.id, { hours: 30 })).status).toBe(200);
    passed({ passed: true, failed: null });
    await h.settle();
    expect(h.store.get(mission.id)).toMatchObject({ waitKind: "accept", limits: { hours: 30 } });
  });
});

describe("one waiting at a limit", () => {
  async function atLimit(settings: Record<string, number>, tokens = 1000) {
    const h = await missionsHarness({ settings });
    const mission = await h.start();
    h.turn(mission, { tokens });
    expect(h.store.get(mission.id)).toMatchObject({ waitKind: "limit", reason: "its turn limit (1 turn)" });
    return { h, mission, ...page(h) };
  }

  test("goes on by itself, with the number given and nothing of the settings added", async () => {
    const { h, mission, change, audited } = await atLimit({ limitTurns: 1 });
    const queued = h.queued.length;
    expect((await change(mission.id, { turns: 7 })).body).toEqual({ limits: { hours: 8, turns: 7, tokens: 50_000_000 }, goesOn: true, note: "Its limits are changed, and it goes on.", plain: "Saved. It goes on now." });
    expect(h.store.get(mission.id)).toMatchObject({ status: "running", waitKind: null, reason: null });
    expect(h.queued).toHaveLength(queued + 1);
    expect(h.queued.at(-1)).toMatchObject({ chatId: mission.id, text: "One raised your limits. Go on from your checklist." });
    expect(audited[0]!.details).toMatchObject({ goesOn: true });
    h.turn(mission);
    expect(h.store.get(mission.id)!.status).toBe("running");
  });

  test("at two at once: the first raised leaves it waiting at the other, by name; the second lets it go", async () => {
    const { h, mission, change } = await atLimit({ limitTurns: 1, limitTokens: 200_000 }, 250_000);
    const queued = h.queued.length;
    expect((await change(mission.id, { turns: 9 })).body).toMatchObject({ goesOn: false, plain: "Saved. It still waits for you, since it has reached its token limit (200k tokens)." });
    expect(h.store.get(mission.id)).toMatchObject({ status: "waiting", waitKind: "limit", reason: "its token limit (200k tokens)", limits: { turns: 9 } });
    expect(h.queued).toHaveLength(queued);
    expect((await change(mission.id, { tokens: 900_000 })).body.goesOn).toBe(true);
    expect(h.store.get(mission.id)!.status).toBe("running");
  });

  test("the hours it waited are not counted against the ones it is given", async () => {
    const h = await missionsHarness({ settings: { limitHours: 1 } });
    const mission = await h.start();
    h.tick(HOUR);
    h.turn(mission);
    h.tick(40 * HOUR);
    expect((await page(h).change(mission.id, { hours: 2 })).body.goesOn).toBe(true);
    h.tick(0.9 * HOUR);
    h.missions.tick();
    expect(h.store.get(mission.id)!.status).toBe("running");
    // An hour of work before the wait and one after it: the two it was given, the wait in neither.
    h.tick(0.2 * HOUR);
    h.missions.tick();
    expect(h.store.get(mission.id)).toMatchObject({ waitKind: "limit", reason: "its time limit (2h of work)" });
  });
});

describe("refused, with every limit left as it was", () => {
  test("at or under what is spent, with the least it can be from there", async () => {
    const h = await missionsHarness({ helperTokens: () => 1_000_000 });
    const mission = await h.start();
    h.tick(2 * HOUR + 14 * 60_000);
    h.turn(mission, { tokens: 6_630_000 });
    h.turn(mission);
    const { change, audited } = page(h);
    const least = async (body: unknown) => {
      const answer = await change(mission.id, body);
      expect(answer.status).toBe(409);
      return answer.body.plain;
    };
    expect(await least({ turns: 2 })).toBe("Nothing was changed. The mission has used that much already: The turns can be 3 at least.");
    expect(await least({ hours: 2 })).toBe("Nothing was changed. The mission has used that much already: The hours can be 2.24 at least.");
    // Its count, and a million of its helpers' at each turn's end and since: 9.631 million.
    expect(await least({ tokens: 9_600_000 })).toBe("Nothing was changed. The mission has used that much already: The limit on model use can be 9.7M at least.");
    // One good and one not: neither is kept.
    await least({ hours: 20, turns: 1 });
    expect(h.store.get(mission.id)!.limits).toEqual({ hours: 8, turns: 50, tokens: 50_000_000 });
    expect(audited).toEqual([]);
    // And the least it named is taken.
    expect((await change(mission.id, { hours: 2.24, turns: 3, tokens: 9_700_000 })).status).toBe(200);
  });

  test("under what a coding CLI's turn at work has spent so far, which is in no count yet", async () => {
    const h = await missionsHarness({ runsOnCli: cli, runningTokens: () => 30_000_000 });
    const mission = await h.start();
    expect((await page(h).change(mission.id, { tokens: 20_000_000 })).body.plain).toContain("The limit on model use can be 30.1M at least.");
  });

  test("outside what the settings can be, or no number at all", async () => {
    const h = await missionsHarness();
    const mission = await h.start();
    const { change } = page(h);
    for (const [body, plain] of [
      [{ hours: 169 }, "Nothing was changed. The hours can be from 0.25 to 168."],
      [{ turns: 100_001 }, "Nothing was changed. The turns can be from 1 to 100000, a whole number."],
      [{ turns: 2.5 }, "Nothing was changed. The turns can be from 1 to 100000, a whole number."],
      [{ turns: "many" }, "Nothing was changed. The turns can be from 1 to 100000, a whole number."],
      [{ tokens: null }, "Nothing was changed. The limit on model use can be 0.1M or more."],
      [{}, "Nothing was changed: these are its limits already."],
      [{ hours: 8 }, "Nothing was changed: these are its limits already."],
    ] as const) {
      expect((await change(mission.id, body)) as unknown).toMatchObject({ status: 400, body: { plain } });
    }
    expect((await change(mission.id, { turns: 100_000 })).status).toBe(200);
  });

  test("one Continue left past the most a limit can be is not judged when another changes; past it itself, Continue is named", async () => {
    const h = await missionsHarness();
    const mission = await h.start();
    h.tick(170 * HOUR);
    h.store.save({ ...h.store.get(mission.id)!, limits: { hours: 180, turns: 50, tokens: 50_000_000 } });
    const { change } = page(h);
    expect((await change(mission.id, { hours: 180, turns: 60 })).body.limits).toEqual({ hours: 180, turns: 60, tokens: 50_000_000 });
    expect((await change(mission.id, { hours: 168 })).body.plain).toBe("Nothing was changed. The mission is past the most this limit can be set to. Once it stops at its limit, Continue gives it more.");
  });

  test("turns, for a mission a coding CLI does", async () => {
    const h = await missionsHarness({ runsOnCli: cli });
    const mission = await h.start();
    expect(await page(h).change(mission.id, { turns: 60 })).toMatchObject({ status: 400, body: { plain: "This mission is not held to a number of turns. Change its hours instead." } });
    expect(h.store.get(mission.id)!.limits.turns).toBe(50);
  });

  test("a draft, whose own form has them, and one that has ended", async () => {
    const h = await missionsHarness();
    const draft = await h.start("tidy the logs", { byAgent: "nova", proposed: true });
    const ended = await h.start();
    h.missions.stop(ended.id, "One");
    const { change } = page(h);
    expect(await change(draft.id, { hours: 3 })).toMatchObject({ status: 409, body: { plain: "This mission has not started. Change its limits with the rest of the draft." } });
    expect(await change(ended.id, { hours: 3 })).toMatchObject({ status: 409, body: { plain: "This mission has already ended, so its limits are not changed." } });
  });
});

describe("whose it is to change", () => {
  test("its person's and an admin's: not another's, nor one who only reads", async () => {
    const h = await missionsHarness();
    const mission = await h.start();
    const { change } = page(h);
    expect((await change(mission.id, { hours: 3 }, "usr_2")).status).toBe(404);
    expect((await change(mission.id, { hours: 3 }, "usr_1", "viewer")).status).toBe(403);
    expect(h.store.get(mission.id)!.limits.hours).toBe(8);
    expect((await change(mission.id, { hours: 3 }, "usr_2", "admin")).status).toBe(200);
  });

  test("no agent's: neither in the chat it was started from nor in the mission's own turn", async () => {
    const h = await missionsHarness({ settings: { limitTurns: 2 } });
    const mission = await h.start();
    const { chat, inside } = createMissionTools(h.missions);
    const at = [
      [chat, { agentId: "nova", chatId: "8142", gatewayId: "telegram:nova", senderId: "8142" }],
      [inside, { agentId: "nova", chatId: mission.id, gatewayId: "web:mission", senderId: "nouride:system" }],
    ] as const;
    for (const [tool, who] of at) {
      for (const action of ["edit", "limits", "continue"]) {
        const answer = await tool.execute({ action, id: mission.id, limit_turns: 90, limit_hours: 90 }, who as unknown as ToolContext);
        expect(answer.isError).toBe(true);
      }
    }
    expect(h.store.get(mission.id)!.limits).toEqual({ hours: 8, turns: 2, tokens: 50_000_000 });
  });
});
