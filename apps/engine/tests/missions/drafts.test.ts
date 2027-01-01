/**
 * Mission drafts (0.8.11, RFC MISSION_DRAFTS): a mission an agent starts from a chat is a draft first — its goal, its
 * brief, its checks and who signs it off shown with Start it and Drop it, changed before it runs, and run when the person
 * says so. On 2026-10-31 three RFC missions ran with a reviewer judging documents for a person who was in the chat, and
 * none could be changed once asked for; a fourth waited out the reviewer for the agent's one slot.
 */

import { describe, expect, test } from "bun:test";
import { Hono } from "hono";
import type { ButtonPress, ToolContext } from "@nouride/shared";
import { registerMissionRoutes } from "@/modules/web/control/routes/missions.ts";
import { ActionPresses } from "@/modules/missions/actions.ts";
import { MISSION_GATEWAY_ID } from "@/modules/missions/gateway.ts";
import { longTurnHelperNote } from "@/modules/llm/executor/nudges.ts";
import { SYSTEM_SENDER } from "@/modules/pipeline/deps.ts";
import { createMissionTools, OWN_LIMITS } from "@/modules/tools/builtins/mission.ts";
import { missionsHarness, NO_APPROVALS, STARTERS_CTX } from "./harness.ts";

type Audited = { action: string; actor: string; agentId?: string; details?: Record<string, unknown> };

/** 8142 drafted it in their DM; 777 is an admin; 555 is neither. */
const person = (extra: Partial<ToolContext> = {}) => ({ agentId: "nova", gatewayId: "telegram:nova", chatId: "8142", chatType: "dm", senderId: "8142", ...extra }) as ToolContext;

async function setup(settings: Parameters<typeof missionsHarness>[0] = {}) {
  const h = await missionsHarness({ settings: { perAgent: 5, maxRunning: 5 }, ...settings });
  const audited: Audited[] = [];
  const audit = { record: (entry: Audited) => void audited.push(entry) };
  const tools = createMissionTools(h.missions, {
    audit,
    speaker: (who) => ({ name: who.senderId === "8142" ? "Gading" : who.senderId === "777" ? "Sam" : undefined, admin: who.senderId === "777" }),
  });
  const work = tools.chat;
  const draft = async (args: Record<string, unknown> = {}, ctx: ToolContext = person()) => {
    const before = new Set(h.store.open().map((one) => one.id));
    const answer = await tools.chat.execute({ action: "start", title: "A test mission", goal: "Revise the RFC to the owner's answers", checks: ["test -s RFC.md"], ...args }, ctx);
    await h.settle();
    const made = h.store.open().find((one) => !before.has(one.id)) ?? null;
    return { answer, mission: made };
  };
  return { h, tools, work, draft, audited };
}

describe("D1 — a chat's mission is a draft", () => {
  test("waiting for the person's start, nothing queued, its notice with what they decide on and Start it / Drop it", async () => {
    const { h, draft } = await setup();
    const { answer, mission } = await draft({ no_review: true });
    expect(mission).toMatchObject({ status: "waiting", waitKind: "accept", startedAt: null });
    expect(h.queued).toHaveLength(0);
    const id = mission!.id.slice(0, 10);
    const notice = h.told.at(-1)!;
    expect(notice.text).toBe(`📝 Draft ${id} · Nova: A test mission\n\nRevise the RFC to the owner's answers\n\n1 check · signed off by: its checks · brief: none\n\nStart it: /mission accept ${id} · drop it: /mission stop ${id}`);
    expect(notice.buttons?.map((one) => one.label)).toEqual(["Start it", "Drop it"]);
    expect(answer.content).toStartWith(`Drafted mission ${id}, "A test mission": Revise the RFC`);
    expect(answer.content).toContain('Nothing runs until the person starts it: a tap on Start it here in the chat, /mission accept');
    expect(answer.content).toContain('their "go" passed on with action "run". Change it before then with action "edit".');
  });

  test("drafted while another mission holds its turn, the notice says a start waits for it and then runs by itself", async () => {
    // Two drafts were kept unstarted behind a mission at work, as questions on Work: nothing said a start was a place in the queue.
    const { h, draft } = await setup({ settings: { perAgent: 1, maxRunning: 5 } });
    const first = await h.start("the viewers");
    const { mission } = await draft({ goal: "the room" });
    const id = mission!.id.slice(0, 10);
    expect(h.told.at(-1)!.text).toBe(
      `📝 Draft ${id} · Nova: A test mission\n\nthe room\n\n1 check · signed off by: its checks · brief: none\n\nStart it: /mission accept ${id} · drop it: /mission stop ${id}\n\nStarted now, it waits its turn: Nova works on one mission at a time and is on "${first.title}". It then starts by itself.`,
    );
    // And it does: started, it is queued behind the first, and runs when that one ends.
    h.missions.accept(mission!.id, "Gading");
    expect(h.store.get(mission!.id)!.status).toBe("queued");
    h.missions.stop(first.id, "Gading");
    expect(h.store.get(mission!.id)!.status).toBe("running");
  });

  test("who signs it off is said as the person reads it", async () => {
    const { h, draft } = await setup();
    await draft({ review: "Each answer of the owner's is in the RFC." });
    expect(h.told.at(-1)!.text).toContain("signed off by: the reviewer ·");
    await draft();
    expect(h.told.at(-1)!.text).toContain("1 check · signed off by: its checks ·");
    await draft({ checks: [] });
    expect(h.told.at(-1)!.text).toContain("no checks · signed off by: the reviewer ·");
  });

  test("named by nobody, a draft is signed off by its checks, and by the reviewer where it has none; named, as named", async () => {
    // A model that fills no optional field drafted every long job for the person in the chat with the reviewer, the rule
    // in front of it.
    const { draft } = await setup();
    const { mission: unnamed, answer } = await draft();
    expect(unnamed).toMatchObject({ reviewOn: false });
    expect(answer.content).toContain("signed off by its checks.");
    for (const none of [{ checks: undefined }, { checks: [] }, { checks: ["  "] }]) expect((await draft(none)).mission).toMatchObject({ checks: [], reviewOn: true });
    expect((await draft({ review: "Each page reads as Javanese." })).mission).toMatchObject({ reviewOn: true, review: "Each page reads as Javanese." });
    expect((await draft({ no_review: false })).mission).toMatchObject({ reviewOn: true });
  });

  test("`no_review` with no checks is refused at the start and at an edit, and nothing changes: nothing would judge its result", async () => {
    const { h, tools, draft } = await setup();
    const why = "A mission with no checks needs the reviewer: nothing else would judge its result. Add a check, or keep the reviewer.";
    const { answer, mission } = await draft({ checks: [], no_review: true });
    expect(answer).toMatchObject({ isError: true, content: `No mission was drafted or started. ${why}` });
    expect(mission).toBeNull();
    // A line with nothing on it is no check.
    expect((await draft({ checks: ["  "], no_review: true })).answer).toMatchObject({ isError: true, content: `No mission was drafted or started. ${why}` });
    // Its checks taken away from one that has no reviewer, and its reviewer from one that has no checks.
    const checked = (await draft({ no_review: true })).mission!;
    expect(await tools.chat.execute({ action: "edit", id: checked.id, checks: [] }, person())).toMatchObject({ isError: true, content: `Nothing was changed. ${why}` });
    const judged = (await draft({ checks: [] })).mission!;
    expect(await tools.chat.execute({ action: "edit", id: judged.id, no_review: true }, person())).toMatchObject({ isError: true, content: `Nothing was changed. ${why}` });
    expect([h.store.get(checked.id), h.store.get(judged.id)]).toMatchObject([{ checks: ["test -s RFC.md"], reviewOn: false }, { checks: [], reviewOn: true }]);
    // Both at once is a change that leaves it judged.
    expect((await tools.chat.execute({ action: "edit", id: checked.id, checks: [], no_review: false }, person())).isError).toBe(false);
    expect(h.store.get(checked.id)).toMatchObject({ checks: [], reviewOn: true });
  });

  test("the field it is chosen with says the rule: no reviewer for the person following the work, and never without checks; no accept is offered", async () => {
    const { tools } = await setup();
    for (const tool of [tools.chat, tools.inside]) {
      const fields = (tool.definition.parameters as { properties: Record<string, { description: string }> }).properties;
      expect(fields.no_review!.description).toBe("No reviewer: the checks alone, for the person following the work in this chat. Never without `checks`.");
      expect(Object.keys(fields)).not.toContain("accept");
    }
  });
});

describe("every mission an agent starts is a draft first", () => {
  test("asked to start one at once, with `now` or `said`, the tool refuses, and nothing is made", async () => {
    const { h, draft } = await setup();
    for (const asked of [{ now: true }, { now: true, said: "do it now, I'm off to sleep" }, { said: "go" }]) {
      const { answer, mission } = await draft(asked);
      expect(answer).toMatchObject({ isError: true, content: expect.stringContaining("A mission you start is always a draft, which runs once the person starts it") });
      expect(mission).toBeNull();
    }
    expect(h.store.recent(5)).toHaveLength(0);
  });

  test("the tool offers no way to start one at once: no `now`, no `said`, and no word of it in what the agent reads", async () => {
    const { tools } = await setup();
    const definition = tools.chat.definition as unknown as { description: string; parameters: { properties: Record<string, { description: string }> } };
    expect(Object.keys(definition.parameters.properties)).not.toContain("now");
    expect(Object.keys(definition.parameters.properties)).not.toContain("said");
    const read = [definition.description, ...Object.values(definition.parameters.properties).map((field) => field.description)].join(" ");
    expect(read).not.toMatch(/at once|`said`|run now/);
    expect(read).toContain("drafted as a mission for the person to start");
    expect(read).toContain('"start" drafts one; "edit" changes it before it starts.');
  });

  test("a turn nobody typed proposes, as before — as a draft", async () => {
    const { draft } = await setup();
    const { mission } = await draft({}, person({ senderId: SYSTEM_SENDER }));
    expect(mission).toMatchObject({ status: "waiting", waitKind: "accept", startedAt: null });
  });
});

describe("D3 — what never stalls as a draft", () => {
  test("a sub-mission from a mission's own turn, and a job's run, run at once", async () => {
    const { h, tools } = await setup();
    const parent = await h.start("the parent", { byAgent: "nova" });
    const inside = { agentId: "nova", gatewayId: MISSION_GATEWAY_ID, chatId: parent.id, senderId: "8142" } as ToolContext;
    await tools.inside.execute({ action: "start", title: "A test mission", goal: "a piece of it", agent: "nox" }, inside);
    await h.settle();
    expect(h.store.recent(5).find((one) => one.goal === "a piece of it")!.status).toBe("running");
    const run = await h.start("the weekly report", { jobId: "cron_weekly" });
    expect(run.status).toBe("running");
  });
});

describe("D4 — a draft changed before it runs", () => {
  test("its agent changes the checks and who signs it off; the notice is sent again saying what changed", async () => {
    const { h, tools, draft } = await setup();
    const { mission } = await draft({ review: "Each answer of the owner's is in the RFC." });
    const answer = await tools.chat.execute({ action: "edit", id: mission!.id, checks: ["test -s RFC.md", "bun run check-paths"], no_review: true }, person());
    expect(answer.content).toBe(`Draft ${mission!.id.slice(0, 10)} changed: checks (2), no reviewer. Its notice in this chat says so now: it was rewritten where it stands, or one line was added under it.`);
    expect(h.store.get(mission!.id)).toMatchObject({ checks: ["test -s RFC.md", "bun run check-paths"], reviewOn: false, status: "waiting" });
    const notice = h.told.at(-1)!;
    expect(notice.text).toStartWith(`✎ Draft ${mission!.id.slice(0, 10)} changed: checks (2), no reviewer.\n\n📝 Draft`);
    expect(notice.buttons?.map((one) => one.label)).toEqual(["Start it", "Drop it"]);
  });

  test("refused once it has started, for another agent's draft, and for a change that is no change", async () => {
    const { h, tools, draft } = await setup();
    const { mission } = await draft();
    expect((await tools.chat.execute({ action: "edit", id: mission!.id, goal: "x" }, person({ agentId: "nox" }))).content).toBe(`Nothing was changed. No draft ${mission!.id} of yours.`);
    expect((await tools.chat.execute({ action: "edit", id: mission!.id, checks: ["test -s RFC.md"] }, person())).content).toBe("Nothing was changed. Nothing in the draft changes.");
    h.missions.accept(mission!.id, "Gading");
    await h.settle();
    const late = await tools.chat.execute({ action: "edit", id: mission!.id, checks: ["true"] }, person());
    expect(late.isError).toBe(true);
    expect(late.content).toContain("has started; a running mission's goal and checks stay as they are");
    expect(h.store.get(mission!.id)!.checks).toEqual(["test -s RFC.md"]);
  });

  test("changed in a turn that had read something from outside, it counts as having read it; by a person, or with nothing read, not", async () => {
    const { h, tools, draft } = await setup();
    const { mission } = await draft();
    const edit = (goal: string, extra: Partial<ToolContext> = {}) => tools.chat.execute({ action: "edit", id: mission!.id, goal }, person(extra));
    await edit("Revise the RFC to its answers");
    await h.missions.edit(mission!.id, { title: "The RFC" }, {});
    // Refused, it is as it was.
    expect((await edit("Revise the RFC to its answers", { untrustedRead: ["a web page"] })).isError).toBe(true);
    expect(h.store.get(mission!.id)!.untrusted).toBe(false);
    await edit("Revise the RFC to what the page says", { untrustedRead: ["a web page"] });
    expect(h.store.get(mission!.id)!).toMatchObject({ goal: "Revise the RFC to what the page says", untrusted: true });
  });

  test("changed on the dashboard: what changed and a brief's failure for the CLI, what it means in the page's words (0.8.23)", async () => {
    const { h, draft } = await setup();
    const { mission } = await draft();
    // A brief that could not be written, as a full disk or a folder it may not write would leave it.
    const failing = new Proxy(h.missions, {
      get: (target, key) => {
        if (key === "edit") return async (...args: Parameters<typeof target.edit>) => {
          const edited = await target.edit(...args);
          return "refused" in edited ? edited : { ...edited, briefFailed: "EACCES: permission denied, open '/work/missions/BRIEF.md'" };
        };
        const value = Reflect.get(target, key) as unknown;
        return typeof value === "function" ? (value as (...args: unknown[]) => unknown).bind(target) : value;
      },
    });
    const edit = async (missions: typeof h.missions, body: unknown) => {
      const control = new Hono<{ Variables: { principal: unknown } }>();
      control.use("*", async (c, next) => {
        c.set("principal", { kind: "user", actor: "gading", role: "operator", user: { id: "usr_1", username: "gading" } });
        await next();
      });
      registerMissionRoutes(control as never, {
      ctx: STARTERS_CTX, missions, notes: h.notes, approvals: NO_APPROVALS, audit: { record: () => {} } } as never);
      return (await (await control.request(`/missions/${mission!.id}/edit`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json()) as Record<string, unknown>;
    };
    expect(await edit(h.missions, { goal: "Revise the RFC to every answer" })).toMatchObject({ changed: ["goal"], plain: "Saved. The chat it began in is told what changed." });
    const broken = await edit(failing, { goal: "Revise the RFC to the last answers" });
    expect(broken).toMatchObject({ changed: ["goal"], briefFailed: expect.stringContaining("EACCES"), plain: "Saved, but its brief could not be written, so it has none for now. Whoever runs the server can see why." });
  });

  test("an agent's goal or brief is held to English as its start is; a person's on the dashboard is theirs", async () => {
    const { h, tools, draft } = await setup();
    const { mission } = await draft();
    expect((await tools.chat.execute({ action: "edit", id: mission!.id, goal: "Revisi RFC sesuai jawaban pemilik dan perbaiki semua tautan yang rusak" }, person())).isError).toBe(true);
    expect((await tools.chat.execute({ action: "edit", id: mission!.id, brief: "Revisi RFC sesuai jawaban pemilik dan perbaiki semua tautan yang rusak di dalamnya." }, person())).isError).toBe(true);
    const byPerson = await h.missions.edit(mission!.id, { goal: "Revisi RFC sesuai jawaban pemilik", limits: { hours: 2 } }, {});
    expect("refused" in byPerson).toBe(false);
    expect(h.store.get(mission!.id)).toMatchObject({ goal: "Revisi RFC sesuai jawaban pemilik", limits: { hours: 2 } });
  });

});

/**
 * One mission's own limits: the settings bound every mission the same, and work known to need more had the person
 * raise them for all. An agent names them on its draft, the person reads them in its notice, and their start is the yes.
 */
describe("a draft's own limits", () => {
  const usual = { hours: 8, turns: 50, tokens: 50_000_000 };

  test("left out, a draft follows the settings, and its notice and the agent's answer say nothing of limits", async () => {
    const { h, draft } = await setup();
    const { answer, mission } = await draft();
    expect(mission!.limits).toEqual(usual);
    expect(h.told.at(-1)!.text).not.toContain("limits");
    expect(answer.content).not.toContain("limits");
  });

  test("named, each is the mission's own, the rest follow the settings, and the notice shows them beside the usual ones", async () => {
    const { h, draft } = await setup();
    const { answer, mission } = await draft({ limit_hours: 24, limit_tokens: 400_000_000 });
    expect(mission!.limits).toEqual({ hours: 24, turns: 50, tokens: 400_000_000 });
    const line = "Its own limits before it asks you whether to go on: 24h of work (usually 8h) · 400M tokens (usually 50M)";
    // Between what it will do and how to start it: read before the yes.
    expect(h.told.at(-1)!.text).toContain(`brief: none\n\n${line}\n\nStart it: /mission accept`);
    expect(answer.content).toContain(`${line}. The person sees this in its notice.`);
    // The settings are as they were: one mission's limits are its own.
    expect(h.settings).toMatchObject({ limitHours: 8, limitTurns: 50, limitTokens: 50_000_000 });
  });

  test("all three named, turns among them; a number written as text is the number", async () => {
    const { h, draft } = await setup();
    const { mission } = await draft({ limit_hours: "0.5", limit_turns: 1, limit_tokens: 100_000 });
    expect(mission!.limits).toEqual({ hours: 0.5, turns: 1, tokens: 100_000 });
    expect(h.told.at(-1)!.text).toContain("Its own limits before it asks you whether to go on: 30m of work (usually 8h) · 1 turn (usually 50) · 100k tokens (usually 50M)");
  });

  test("started, the mission stops at its own limit and not the settings'", async () => {
    const { h, work, draft } = await setup();
    const { mission } = await draft({ limit_turns: 2, no_review: true });
    await work.execute({ action: "run", id: mission!.id, text: "go, start it" }, person());
    await h.settle();
    const running = h.store.get(mission!.id)!;
    expect(running).toMatchObject({ status: "running", limits: { hours: 8, turns: 2, tokens: 50_000_000 } });
    h.turn(running);
    expect(h.store.get(mission!.id)!.waitKind).toBeNull();
    h.turn(h.store.get(mission!.id)!);
    expect(h.store.get(mission!.id)).toMatchObject({ status: "waiting", waitKind: "limit" });
    expect(h.told.at(-1)!.text).toContain("reached its turn limit (2 turns)");
  });

  test("held to the bounds the settings keep, in words that say how to write it; nothing is made", async () => {
    const { h, draft } = await setup();
    const refused = async (args: Record<string, unknown>) => {
      const { answer, mission } = await draft(args);
      expect(mission).toBeNull();
      expect(answer.isError).toBe(true);
      return answer.content;
    };
    expect(await refused({ limit_tokens: 250 })).toBe("No mission was drafted or started. `limit_tokens` must be a whole number from 100000 up, got 250. It is in tokens, written whole: 250 million is 250000000.");
    expect(await refused({ limit_hours: 169 })).toBe("No mission was drafted or started. `limit_hours` must be a number from 0.25 to 168, got 169. It is in hours of work: 12, or 0.5 for half an hour.");
    expect(await refused({ limit_hours: 0.1 })).toContain("`limit_hours` must be a number from 0.25 to 168, got 0.1.");
    expect(await refused({ limit_turns: 100_001 })).toBe("No mission was drafted or started. `limit_turns` must be a whole number from 1 to 100000, got 100001.");
    expect(await refused({ limit_turns: 2.5 })).toContain("`limit_turns` must be a whole number from 1 to 100000, got 2.5.");
    expect(await refused({ limit_turns: "many" })).toContain('`limit_turns` must be a whole number from 1 to 100000, got "many".');
    expect(h.store.open()).toHaveLength(0);
  });

  test("the bounds are the settings' own, at both ends", async () => {
    const { draft } = await setup();
    expect((await draft({ limit_hours: 0.25, limit_turns: 100_000 })).mission!.limits).toMatchObject({ hours: 0.25, turns: 100_000 });
    expect((await draft({ limit_hours: 168, limit_turns: 1, limit_tokens: 100_000 })).mission!.limits).toEqual({ hours: 168, turns: 1, tokens: 100_000 });
  });

  test("its agent changes them before it starts, and the notice is sent again with them", async () => {
    const { h, tools, draft } = await setup();
    const { mission } = await draft();
    const edited = await tools.chat.execute({ action: "edit", id: mission!.id, limit_turns: 200 }, person());
    expect(edited.content).toStartWith(`Draft ${mission!.id.slice(0, 10)} changed: its turns limit.`);
    expect(h.store.get(mission!.id)!.limits).toEqual({ ...usual, turns: 200 });
    expect(h.told.at(-1)!.text).toContain("Its own limits before it asks you whether to go on: 200 turns (usually 50)");
    // Out of bounds, the draft stays as it was.
    const refused = await tools.chat.execute({ action: "edit", id: mission!.id, limit_hours: 500 }, person());
    expect(refused).toMatchObject({ isError: true, content: "Nothing was changed. Its hours limit must be a number from 0.25 to 168, got 500. It is in hours of work: 12, or 0.5 for half an hour." });
    expect(h.store.get(mission!.id)!.limits).toEqual({ ...usual, turns: 200 });
  });

  test("a person's change on the dashboard keeps the same bounds: 1000 hours was taken, where the settings refuse past 168", async () => {
    const { h, draft } = await setup();
    const { mission } = await draft();
    expect(await h.missions.edit(mission!.id, { limits: { hours: 1000 } }, {})).toEqual({ refused: "Its hours limit must be a number from 0.25 to 168, got 1000. It is in hours of work: 12, or 0.5 for half an hour." });
    expect(await h.missions.edit(mission!.id, { limits: { tokens: 0.5 } }, {})).toMatchObject({ refused: expect.stringContaining("Its tokens limit must be a whole number from 100000 up") });
    expect("refused" in (await h.missions.edit(mission!.id, { limits: { hours: 168, tokens: 900_000_000 } }, {}))).toBe(false);
    expect(h.store.get(mission!.id)!.limits).toEqual({ hours: 168, turns: 50, tokens: 900_000_000 });
  });

  test("a piece handed out inside a mission starts with nobody's yes, so it keeps the settings: named limits are refused, not dropped", async () => {
    const { h, tools } = await setup();
    const parent = await h.start("the parent", { byAgent: "nova" });
    const inside = { agentId: "nova", gatewayId: MISSION_GATEWAY_ID, chatId: parent.id, senderId: "8142" } as ToolContext;
    const refused = await tools.inside.execute({ action: "start", title: "A piece", goal: "a piece of it", agent: "nox", limit_tokens: 900_000_000 }, inside);
    expect(refused).toMatchObject({ isError: true, content: "No mission was drafted or started. `limit_tokens`: a mission's own limits are a draft's, which the person starts with them in front of them. This one starts without that, so it keeps the limits in the settings: call it again without them." });
    expect(h.store.recent(5).some((one) => one.goal === "a piece of it")).toBe(false);
    // And the tool does not offer them there.
    const offered = (tool: "chat" | "inside") => Object.keys((createMissionTools({} as never)[tool].definition.parameters as { properties: Record<string, unknown> }).properties);
    expect(offered("inside").filter((field) => field.startsWith("limit_"))).toEqual([]);
    expect(offered("chat").filter((field) => field.startsWith("limit_"))).toEqual(["limit_hours", "limit_turns", "limit_tokens"]);
  });

  test("what the agent reads carries the rule: left out is usual, and the person sees what it names", () => {
    const description = createMissionTools({} as never).chat.definition.description;
    expect(description).toContain(OWN_LIMITS);
    expect(OWN_LIMITS).toContain("Leave them out to follow the person's setting, right for most work");
    expect(OWN_LIMITS).toContain("The person sees them before they start it.");
    const fields = (createMissionTools({} as never).chat.definition.parameters as { properties: Record<string, { description: string }> }).properties;
    expect(fields.limit_tokens!.description).toContain("written whole: 250000000 is 250 million");
    // The bounds a draft is held to: an agent told less would never name more.
    expect(fields.limit_hours!.description).toContain("0.25 to 168.");
    expect(fields.limit_turns!.description).toContain("1 to 100000.");
    for (const field of ["limit_hours", "limit_turns", "limit_tokens"]) expect(fields[field]!.description).toContain("Left out: the setting.");
  });
});

describe("D5 — `work` start: a draft started on the person's word", () => {
  test("from the drafter's own turn: started, recorded with their words and who passed them on", async () => {
    const { h, work, draft, audited } = await setup();
    const { mission } = await draft();
    const answer = await work.execute({ action: "run", id: mission!.id, text: "go, start it" }, person());
    expect(answer.content).toBe(`Mission ${mission!.id.slice(0, 10)} started on Gading's word: "go, start it". It runs on its own and reports to this chat; do not do the work here as well.`);
    expect(h.store.get(mission!.id)!.status).toBe("running");
    expect(audited.at(-1)).toEqual({ action: "mission_started", actor: "Gading", agentId: "nova", details: { mission: mission!.id, via: "agent nova", said: "go, start it" } });
  });

  test("never from a mission's turn, another agent's ask, a run nobody watches or the system; never without words", async () => {
    const { h, work, draft } = await setup();
    const { mission } = await draft();
    for (const ctx of [person({ gatewayId: MISSION_GATEWAY_ID }), person({ askedBy: "nox" }), person({ unattended: { goal: "x", level: "balanced" } as never }), person({ senderId: SYSTEM_SENDER })]) {
      const answer = await work.execute({ action: "run", id: mission!.id, text: "go" }, ctx);
      expect(answer.content).toStartWith("Nothing was started. A draft starts on a person's word");
    }
    expect((await work.execute({ action: "run", id: mission!.id }, person())).content).toStartWith("Nothing was started. `run` needs `text`");
    expect(h.store.get(mission!.id)!.status).toBe("waiting");
  });

  test("in a room, the drafter or an admin; another person there is refused", async () => {
    const { h, work, draft } = await setup();
    const room = (senderId: string) => person({ chatId: "-100team", chatType: "group", senderId });
    const { mission } = await draft({}, room("8142"));
    expect((await work.execute({ action: "run", id: mission!.id, text: "go" }, room("555"))).content).toBe("Nothing was started. Only the person who started this mission, or an admin, can answer it.");
    expect((await work.execute({ action: "run", id: mission!.id, text: "go" }, room("777"))).isError).toBe(false);
    expect(h.store.get(mission!.id)!.status).toBe("running");
  });

  test("where nobody can say whose it is, only its own chat starts it", async () => {
    const { h, work, draft } = await setup();
    const { mission } = await draft();
    // No rule of its page here: a word from another chat starts nothing, the drafter's own included.
    const away = await work.execute({ action: "run", id: mission!.id, text: "go" }, person({ chatId: "web-1" }));
    expect(away.content).toBe("Nothing was started. Who is speaking cannot be told here. The person can use Start it, under its notice or on its page, or /mission accept where the draft is.");
    expect(h.store.get(mission!.id)!.status).toBe("waiting");
    expect((await work.execute({ action: "run", id: mission!.id, text: "go" }, person())).isError).toBe(false);
  });

  test("a mission already started is not a draft", async () => {
    const { h, work } = await setup();
    const running = await h.start("already going", { byAgent: "nova" });
    expect((await work.execute({ action: "run", id: running.id, text: "go" }, person())).content).toBe(`Nothing was started. Mission ${running.id.slice(0, 10)} is not a draft waiting to start: it is running.`);
  });
});

describe("D6 — its brief", () => {
  test("written at draft time, named by the notice, on each turn's page once it runs; no worktree before then", async () => {
    const { h, draft } = await setup();
    const { mission, answer } = await draft({ brief: "Read docs/rfc first. Done means every section answers the owner." });
    expect(h.briefs.get(mission!.id)).toBe("Read docs/rfc first. Done means every section answers the owner.");
    expect(h.folders).toEqual([mission!.id]);
    expect(h.told.at(-1)!.text).toContain("brief: BRIEF.md, the file below");
    expect(answer.content).toContain(`Its brief: /work/private/nova/missions/${mission!.id}/BRIEF.md. The person was sent it as BRIEF.md under the notice: do not paste it into the chat as well.`);
    expect(h.missions.brief(h.store.get(mission!.id)!)).toEqual({ path: `/work/private/nova/missions/${mission!.id}/BRIEF.md`, text: "Read docs/rfc first. Done means every section answers the owner." });
    h.missions.accept(mission!.id, "Gading");
    await h.settle();
    const shape = h.turn(h.store.get(mission!.id)!);
    expect(shape?.text).toContain(`\nBrief: /work/private/nova/missions/${mission!.id}/BRIEF.md (read it before you start, and again when you are unsure; it is part of the goal)\n`);
  });

  test("a draft dropped takes its folder with it; one started keeps it", async () => {
    const { h, draft } = await setup();
    const dropped = (await draft({ brief: "a" })).mission!;
    h.missions.stop(dropped.id, "Gading");
    await h.settle();
    expect(h.removed).toEqual([dropped.id]);
    const kept = (await draft({ brief: "b" })).mission!;
    h.missions.accept(kept.id, "Gading");
    await h.settle();
    h.missions.stop(kept.id, "Gading");
    await h.settle();
    expect(h.removed).toEqual([dropped.id]);
  });

  test("an agent's brief in another language is refused before anything is made, as its goal is", async () => {
    const { h, draft } = await setup();
    const { answer, mission } = await draft({ brief: "Baca semua dokumen RFC terlebih dahulu, lalu perbaiki setiap bagian yang belum menjawab pertanyaan pemilik." });
    expect(answer.isError).toBe(true);
    expect(answer.content).toStartWith("No mission was drafted or started. The brief");
    expect(mission).toBeNull();
    expect(h.folders).toEqual([]);
  });

  test("an agent's English brief holding a table of the Indonesian strings its work is about is kept (review D5)", async () => {
    const { h, draft } = await setup();
    const brief = [
      "Translate the Approvals card into Indonesian. The strings it shows today are below: keep the keys as they are, fix the ones that do not follow docs/glossary.md, and write the result to src/locales/id.json.",
      "",
      "| Key | Indonesian |",
      "|---|---|",
      "| approvals.empty | Tidak ada yang menunggu jawaban di chat ini |",
      "| approvals.always | Selalu untuk job ini |",
      "| approvals.expired | Permintaan ini sudah kedaluwarsa dan gak dijalankan |",
      "| approvals.admin | Hanya admin yang bisa menjawab ini |",
    ].join("\n");
    const { answer, mission } = await draft({ goal: "Translate the Approvals card into Indonesian", brief });
    expect(answer.content).toStartWith("Drafted mission");
    expect(h.briefs.get(mission!.id)).toBe(brief);
  });
});

describe("D7 — Start it pressed twice", () => {
  test("the first starts it and its notice says by whom; the second does nothing and says so", async () => {
    const { h, draft } = await setup();
    const { mission } = await draft();
    const presses = new ActionPresses({ missions: h.missions, isAdmin: () => false });
    const press = (): ButtonPress => ({ gatewayId: "telegram:nova", chatId: "8142", chatType: "dm", messageId: "m1", data: `mission:do:${mission!.id}:accept:accept`, senderId: "8142", senderName: "Gading" });
    const id = mission!.id.slice(0, 10);
    expect(await presses.press(press())).toEqual({ notice: `${mission!.title} (${id}) started.`, settled: `${mission!.title} (${id}): started by Gading.` });
    const again = await presses.press(press());
    expect(again.notice).toBe(`${mission!.title} (${id}) has moved on (running), so this button no longer applies.`);
    expect(h.store.get(mission!.id)!.status).toBe("running");
  });
});

describe("D8 — the reviewer stops holding the agent's slot", () => {
  test("one being checked leaves its agent's slot free: a draft started meanwhile runs, and one queued behind it starts", async () => {
    const { h, draft } = await setup({ settings: { perAgent: 1, maxRunning: 5 } });
    const first = await h.start("write the first", { checks: ["true"] });
    const queued = await h.start("write the second");
    expect(h.store.get(queued.id)!.status).toBe("queued");
    let release!: () => void;
    h.setChecks(() => new Promise((resolve) => (release = () => resolve({ passed: true, failed: null }))));
    h.turn(first, {}, () => h.missions.claim(first.id, { kind: "done", summary: "Done.", report: "Wrote it.", files: [] }));
    await h.settle();
    expect(h.store.get(first.id)!.status).toBe("checking");
    expect(h.store.get(queued.id)!.status).toBe("running");
    const { mission } = await draft();
    h.missions.accept(mission!.id, "Gading");
    await h.settle();
    // The second holds the slot now, running: the draft waits for it, not for the reviewer.
    expect(h.store.get(mission!.id)!.status).toBe("queued");
    release();
  });

  test("the box's own count still has it, and one folder still takes one mission", async () => {
    const box = await setup({ settings: { perAgent: 5, maxRunning: 1 } });
    const checked = await box.h.start("write it", { checks: ["true"] });
    box.h.setChecks(() => new Promise(() => {}));
    box.h.turn(checked, {}, () => box.h.missions.claim(checked.id, { kind: "done", summary: "Done.", report: "Wrote it.", files: [] }));
    await box.h.settle();
    expect((await box.h.start("then this")).status).toBe("queued");

    const same = await setup({ settings: { perAgent: 5, maxRunning: 5 } });
    const inRepo = await same.h.start("fix the parser", { workdir: "/srv/repo", checks: ["true"] });
    same.h.setChecks(() => new Promise(() => {}));
    same.h.turn(inRepo, {}, () => same.h.missions.claim(inRepo.id, { kind: "done", summary: "Done.", report: "Fixed.", files: [] }));
    await same.h.settle();
    expect((await same.h.start("fix the lexer", { workdir: "/srv/repo" })).status).toBe("queued");
  });
});

describe("D9 — the long-turn note offers a draft where the turn can make one", () => {
  const turn = { calls: 9, elapsedMs: 30_000, offered: 2, told: false };

  test("with `mission` in a chat's turn: draft one instead of a helper for long work; without it, the helper alone", () => {
    expect(longTurnHelperNote({ ...turn, draft: true })).toContain("If what is left is long work (many files or steps, a long research, a wait on CI), draft a `mission` for it instead, then tell them what you drafted and stop here.");
    expect(longTurnHelperNote({ ...turn, draft: false })).not.toContain("draft a `mission`");
    expect(longTurnHelperNote(turn)).not.toContain("draft a `mission`");
  });
});

describe("where a mission works — a worktree is code's (0.8.11)", () => {
  // Asked to audit a spreadsheet, Nouva (live, 2026-10-31) ran `git init` in the folder holding it a minute before the
  // start — the checks said "a commit is on a local branch" — and the mission worked on a branch of a copy, committed the
  // file there for its page, and told a person on WhatsApp the branch's name.
  const fields = (tool: "chat" | "inside") => (createMissionTools({} as never)[tool].definition.parameters as { properties: Record<string, { description: string }> }).properties;

  test("`workdir`: a person's documents are worked on where they are, and no repository is made for a mission", () => {
    for (const tool of ["chat", "inside"] as const) {
      expect(fields(tool).workdir!.description).toBe("Absolute path of an existing folder. Code in a git repository gets a worktree on its own branch; a person's documents are worked on where they are. Never make a repository for a mission.");
      expect(fields(tool).branch!.description).toBe("Its worktree's new branch: code in a git `workdir` only. Default: mission/<id>.");
    }
  });

  test("`checks` prove the file the work leaves; a commit only in a repository", () => {
    const checks = fields("chat").checks!.description;
    expect(checks).toContain("Prove what the work leaves (the file holds what it should, or in a repository a commit on its branch), never outside state that can change");
    expect(checks).not.toContain("a commit is on a local branch");
  });
});

test("a draft that is dropped or deleted leaves no episode: nothing of it ran", async () => {
  const h = await missionsHarness();
  const dropped = await h.start("an idea", { startedBy: "nouride:system", byAgent: "nova", proposed: true });
  h.missions.stop(dropped.id, "Gading");
  const deleted = await h.start("another idea", { startedBy: "nouride:system", byAgent: "nova", proposed: true });
  await h.missions.delete(deleted.id, "Gading");
  await h.settle();
  expect(h.store.get(deleted.id)).toBeNull();
  expect(h.remembered).toEqual([]);
});
