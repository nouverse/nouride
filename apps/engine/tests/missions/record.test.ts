/**
 * What a mission's record keeps of what was said to it: who answered a question, when and whether a turn read it; which
 * question an answer was for; what somebody said as they let it go on. And what of it a page is sent, and a list.
 *
 * An answer was kept as its words alone, and one given while the mission worked was on the page twice, once under its
 * question and once as a note. An answer named no question, so words for one went to whichever was open by then. What a
 * Continue said was in the turn it started and nowhere else, and a mission that had not started never got it.
 */

import { describe, expect, test } from "bun:test";
import { Hono } from "hono";
import type { MissionDetail, MissionView } from "@nouride/wire";
import { missionHooks } from "@/modules/hooks/builtins/mission.ts";
import type { HookContext } from "@/modules/hooks/types.ts";
import { OptionPresses } from "@/modules/missions/options.ts";
import type { SteerOutcome } from "@/modules/missions/tell.ts";
import type { Mission, SaidBy } from "@/modules/missions/types.ts";
import { registerMissionRoutes } from "@/modules/web/control/routes/missions.ts";
import { missionsHarness, NO_APPROVALS, STARTERS_CTX } from "./harness.ts";

type Harness = Awaited<ReturnType<typeof missionsHarness>>;
const GADING: SaidBy = { name: "Gading", from: "telegram:8142" };
const QUESTION = "Mermaid adds 735 KB for one flowchart. Take it?";
const reached = (reach: SteerOutcome) => ({ steerTurn: () => reach });

/** A mission whose question waits, asked with two options. */
async function asking(h: Harness, more: { meanwhile?: boolean } = {}): Promise<Mission> {
  const mission = await h.start();
  h.turn(mission, {}, () => void h.missions.ask(mission.id, { question: QUESTION, options: ["take it", "leave it out"], ...more }));
  return h.store.get(mission.id)!;
}

describe("an answer on the record", () => {
  test("given while the mission waits for it: who and when at once, and read by the turn it starts", async () => {
    const h = await missionsHarness();
    const mission = await asking(h);
    h.tick(5 * 60_000);
    h.missions.answer(mission.id, "A) take it", GADING);
    const given = h.store.get(mission.id)!.answers.at(-1)!;
    expect(given).toMatchObject({ answer: "A) take it", by: "Gading", from: "telegram:8142", answeredAt: h.missions.now() });
    expect(given.answeredAt! - given.at).toBeGreaterThanOrEqual(5 * 60_000);
    expect(given.read).toBeUndefined();
    // Its next turn starts from the answer: the second, after the one that asked.
    expect(h.turn(h.store.get(mission.id)!)!.text).toContain("Why this turn: Gading answered your question: A) take it");
    expect(h.store.get(mission.id)!.answers.at(-1)!.read).toBe(2);
  });

  test("given while it works: the note that takes it to the turn names its question, and read, it marks the answer read", async () => {
    const h = await missionsHarness(reached({ taken: true, when: "next_step" }));
    const mission = await h.start();
    h.turn(mission, {}, () => {
      h.missions.ask(mission.id, { question: QUESTION, options: ["take it", "leave it out"], meanwhile: true });
      h.missions.answer(mission.id, "B) leave it out", { ...GADING, via: "nova" });
      const now = h.store.get(mission.id)!;
      const [carried] = now.told;
      // The turn is still told which question it is.
      expect(carried).toMatchObject({ answers: now.answers[0]!.at, by: "Gading", from: "telegram:8142", via: "nova", text: `Answer to your question "${QUESTION}\n\nA) take it\nB) leave it out": B) leave it out` });
      expect(now.answers[0]).toMatchObject({ by: "Gading", from: "telegram:8142", via: "nova" });
      expect(now.answers[0]!.read).toBeUndefined();
      h.missions.toldRead(mission.id, [carried!.id]);
      expect(h.store.get(mission.id)!.answers[0]!.read).toBe(1);
    });
  });

  test("a note that answers nothing marks no answer read", async () => {
    const h = await missionsHarness(reached({ taken: true, when: "next_step" }));
    const mission = await h.start();
    h.turn(mission, {}, () => {
      h.missions.ask(mission.id, { question: QUESTION, meanwhile: true });
      h.missions.answer(mission.id, "take it", GADING);
      h.missions.tell(mission.id, "and keep the tests", GADING);
      h.missions.toldRead(mission.id, [h.store.get(mission.id)!.told.at(-1)!.id]);
      expect(h.store.get(mission.id)!.answers[0]!.read).toBeUndefined();
    });
  });

  test("one that names its question is refused once that one is answered or another was asked, and changes nothing", async () => {
    const h = await missionsHarness();
    const mission = await asking(h);
    const first = mission.answers[0]!.at;
    h.missions.answer(mission.id, "A) take it", GADING, { question: first });
    h.tick(1_000);
    h.turn(h.store.get(mission.id)!, {}, () => void h.missions.ask(mission.id, { question: "And the gallery?" }));
    const before = h.store.get(mission.id)!;
    const queued = h.queued.length;
    expect(h.missions.answer(mission.id, "no, drop it", GADING, { question: first })).toMatchObject({ why: "answered" });
    expect(h.missions.answer(mission.id, "no, drop it", GADING, { question: first + 1 })).toMatchObject({ why: "asked-since", refused: expect.stringContaining('"And the gallery?"') });
    expect(h.store.get(mission.id)!).toEqual(before);
    expect(h.queued.length).toBe(queued);
    // Its own question's answer is taken, and so is one that names none, as a typed command does.
    expect("mission" in h.missions.answer(mission.id, "yes", GADING, { question: before.answers[1]!.at })).toBe(true);
    expect(h.missions.answer(mission.id, "yes", GADING, { question: before.answers[1]!.at })).toMatchObject({ why: "answered" });
    expect(h.missions.answer(mission.id, "yes", GADING)).toMatchObject({ why: "no-question" });
  });

  test("fifty are kept: one more lets the oldest go", async () => {
    const h = await missionsHarness({ settings: { limitTurns: 200 } });
    const mission = await h.start();
    // Forty-nine asked and answered before, put in the record as they lie there: a real turn for each took the test's time.
    const before = Array.from({ length: 49 }, (_, index) => ({ question: `Question ${index + 1}?`, at: index + 1, answer: `answer ${index + 1}`, by: "Gading", answeredAt: index + 1 }));
    h.store.save({ ...h.store.get(mission.id)!, answers: before });
    for (const round of [50, 51]) {
      h.tick(1_000);
      h.turn(h.store.get(mission.id)!, {}, () => void h.missions.ask(mission.id, { question: `Question ${round}?` }));
      h.missions.answer(mission.id, `answer ${round}`, GADING);
    }
    const kept = h.store.get(mission.id)!.answers;
    expect(kept).toHaveLength(50);
    expect(kept[0]!.question).toBe("Question 2?");
    expect(kept.at(-1)!.answer).toBe("answer 51");
  });

  test("the chat's command and an option's button keep who it was, by the chat's name and their id there", async () => {
    const typed = await missionsHarness();
    const one = await asking(typed);
    await missionHooks[0]!.handler({
      deps: { missions: typed.missions, isAdmin: () => false },
      args: ["answer", one.id, "take", "it"],
      gatewayId: "telegram:nova",
      chatId: "8142",
      senderId: "8142",
      agent: { config: { id: "nova", tools: { enabled: ["mission"] } } },
      envelope: { chatType: "dm", senderName: "Gading" },
    } as unknown as HookContext);
    expect(typed.store.get(one.id)!.answers[0]).toMatchObject({ answer: "take it", by: "Gading", from: "telegram:8142" });

    const tapped = await missionsHarness();
    const two = await asking(tapped);
    const data = tapped.told.find((sent) => sent.text.includes(QUESTION))!.buttons![0]!.data;
    await new OptionPresses({ missions: tapped.missions, isAdmin: () => false }).press({ data, gatewayId: "telegram:nova", chatId: "8142", chatType: "dm", senderId: "8142", senderName: "Gading" } as never);
    expect(tapped.store.get(two.id)!.answers[0]).toMatchObject({ answer: "A) take it", by: "Gading", from: "telegram:8142" });
  });
});

describe("what somebody says as they let it go on", () => {
  /** What the turn reads, how the record has it, and that its words are on the page once. */
  function readOnce(h: Harness, mission: Mission, words: string): void {
    const kept = h.store.get(mission.id)!.told.at(-1)!;
    expect(kept).toMatchObject({ text: words, by: "Gading", from: "telegram:8142" });
    expect(kept.read).toBeUndefined();
    const page = h.turn(h.store.get(mission.id)!)!.text;
    expect(page).toContain(`- NEW, 0m ago, from Gading: "${words}"`);
    expect(page.split(words)).toHaveLength(2);
    expect(h.store.get(mission.id)!.told.at(-1)!.read).toBeGreaterThanOrEqual(1);
  }

  for (const kind of ["accept", "stuck", "limit", "unknown_outcome", "retry", "paused"] as const) {
    test(`waiting on ${kind}: a note, read by the turn it starts`, async () => {
      const h = await missionsHarness();
      const mission = await h.start();
      h.turn(mission);
      if (kind === "paused") h.missions.pause(mission.id, "Rina");
      else h.missions.wait(h.store.get(mission.id)!, kind, "because");
      expect(h.missions.continueMission(mission.id, GADING, { note: "  the totals are missing " })).toMatchObject({ mission: { status: "running" } });
      expect(h.queued.at(-1)!.text).toContain("Gading said to go on");
      expect(h.queued.at(-1)!.text).toContain("left you a note, marked NEW on this page: follow it.");
      readOnce(h, mission, "the totals are missing");
    });
  }

  test("a draft, and one held back by the mission before it: their first turn reads it, which never got it", async () => {
    const h = await missionsHarness({ settings: { perAgent: 2 } });
    const draft = await h.start("tidy the logs", { proposed: true, byAgent: "nova" });
    h.missions.continueMission(draft.id, GADING, { note: "only the last week" });
    await h.settle();
    readOnce(h, draft, "only the last week");

    const first = await h.start("the sheet");
    const second = await h.start("the report", { after: first.id });
    h.missions.stop(first.id, "Gading");
    expect(h.store.get(second.id)!).toMatchObject({ status: "waiting", waitKind: "after" });
    h.missions.continueMission(second.id, GADING, { note: "without the sheet" });
    await h.settle();
    readOnce(h, second, "without the sheet");
  });

  test("nothing said leaves no note, and past a note's length is refused with nothing moved", async () => {
    const h = await missionsHarness();
    const mission = await h.start();
    h.missions.wait(h.store.get(mission.id)!, "stuck", "because");
    expect(h.missions.continueMission(mission.id, GADING, { note: "x".repeat(4001) })).toMatchObject({ why: "long", length: 4001, max: 4000 });
    expect(h.store.get(mission.id)!).toMatchObject({ status: "waiting", waitKind: "stuck", told: [] });
    h.missions.continueMission(mission.id, GADING, { note: "   " });
    expect(h.queued.at(-1)!.text).toBe("Gading said to go on.");
    expect(h.store.get(mission.id)!.told).toEqual([]);
  });

  test("a draft whose agent's mission tool is off is refused, and keeps no note", async () => {
    const h = await missionsHarness();
    const draft = await h.start("tidy the logs", { proposed: true, byAgent: "nova" });
    h.missionOff.add("nova");
    expect(h.missions.continueMission(draft.id, GADING, { note: "only the last week" })).toMatchObject({ why: "not-started" });
    expect(h.store.get(draft.id)!.told).toEqual([]);
  });
});

describe("what a page is sent of it", () => {
  /** The dashboard's routes, asked by an account; two of these share a name. */
  function asked(h: Harness, account: { id: string; displayName: string }, role = "operator") {
    const control = new Hono<{ Variables: { principal: unknown } }>();
    control.use("*", async (c, next) => {
      c.set("principal", { kind: "user", actor: account.id, role, user: { ...account, username: account.id } });
      await next();
    });
    registerMissionRoutes(control as never, { ctx: STARTERS_CTX, missions: h.missions, notes: h.notes, approvals: NO_APPROVALS, audit: { record: () => {} } } as never);
    return {
      page: async (id: string) => (await (await control.request(`/missions/${id}`)).json()) as MissionDetail,
      list: async () => ((await (await control.request("/missions")).json()) as { missions: MissionView[] }).missions,
      say: async (id: string, verb: string, body: unknown) => await control.request(`/missions/${id}/${verb}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
    };
  }
  const OWNER = { id: "usr_operator", displayName: "Gading" };
  const NAMESAKE = { id: "usr_other", displayName: "Gading" };

  test("an answer is on its question once and never among the notes, the options beside the question and not in it", async () => {
    const h = await missionsHarness(reached({ taken: true, when: "next_step" }));
    const mission = await h.start();
    const page = asked(h, OWNER);
    h.turn(mission, {}, () => {
      h.missions.ask(mission.id, { question: QUESTION, options: ["take it", "leave it out"], meanwhile: true });
      h.missions.answer(mission.id, "B) leave it out", GADING);
      h.missions.tell(mission.id, "and keep the tests", GADING);
    });
    const { mission: shown } = await page.page(mission.id);
    expect(shown.told.map((one) => one.text)).toEqual(["and keep the tests"]);
    expect(shown.answers).toEqual([{ question: QUESTION, options: ["take it", "leave it out"], asked: "meanwhile", at: expect.any(Number), answer: "B) leave it out", by: "Gading", mine: true, answeredAt: expect.any(Number) }]);
  });

  test("whose it is goes out as a name and as `mine`, by who the reader is: a person of the same name is not them", async () => {
    const h = await missionsHarness(reached({ taken: false, why: "none" }));
    const mission = await asking(h);
    h.missions.answer(mission.id, "A) take it", { ...GADING, via: "nova" });
    h.missions.tell(mission.id, "and keep the tests", { ...GADING, via: "nova" });
    // The owner, on the dashboard's account of the person who wrote from Telegram.
    const own = (await asked(h, OWNER).page(mission.id)).mission;
    expect(own.answers[0]).toMatchObject({ by: "Gading", mine: true });
    expect(own.told[0]).toMatchObject({ by: "Gading", mine: true });
    // An admin with the same name reads it as somebody else's.
    const other = (await asked(h, NAMESAKE, "admin").page(mission.id)).mission;
    expect(other.answers[0]!.by).toBe("Gading");
    expect(other.answers[0]!.mine).toBeUndefined();
    expect(other.told[0]!.mine).toBeUndefined();
    // Neither the id it is kept under, nor the agent that sent it on.
    for (const sent of [own, other]) expect(JSON.stringify([sent.answers, sent.told])).not.toMatch(/telegram:8142|"via"|"from"/);
  });

  test("an answer given before who and when were kept says neither, and nothing of being read", async () => {
    const h = await missionsHarness();
    const mission = await asking(h);
    const before = h.store.get(mission.id)!;
    before.answers = [{ question: QUESTION, at: 1, answer: "take it" }, ...before.answers];
    h.store.save(before);
    h.missions.answer(mission.id, "B) leave it out", GADING);
    h.turn(h.store.get(mission.id)!);
    expect((await asked(h, OWNER).page(mission.id)).mission.answers[0]).toEqual({ question: QUESTION, at: 1, answer: "take it" });
  });

  test("the list carries the one question that waits, and no answer and no note", async () => {
    const h = await missionsHarness({ ...reached({ taken: false, why: "none" }), settings: { perAgent: 2 } });
    const waits = await asking(h);
    h.missions.answer(waits.id, "A) take it", GADING);
    h.turn(h.store.get(waits.id)!, {}, () => void h.missions.ask(waits.id, { question: "And the gallery?" }));
    h.missions.tell(waits.id, "and keep the tests", GADING);
    const works = await h.start("the sheet");
    h.missions.tell(works.id, "the second tab", GADING);
    const rows = await asked(h, OWNER).list();
    expect(rows.find((row) => row.id === waits.id)).toMatchObject({ answers: [{ question: "And the gallery?" }], told: [] });
    expect(rows.find((row) => row.id === works.id)).toMatchObject({ answers: [], told: [] });
  });

  test("the page's answer names its question, and is refused in the page's words once another was asked; its Continue is a note", async () => {
    const h = await missionsHarness();
    const mission = await asking(h);
    const page = asked(h, OWNER);
    const first = (await page.page(mission.id)).mission.answers[0]!.at;
    expect((await page.say(mission.id, "answer", { text: "A) take it", question: first })).status).toBe(200);
    expect(h.store.get(mission.id)!.answers[0]).toMatchObject({ by: "Gading", from: "web:usr_operator" });
    const twice = await page.say(mission.id, "answer", { text: "A) take it", question: first });
    expect([twice.status, ((await twice.json()) as { plain: string }).plain]).toEqual([409, "This question is already answered."]);
    h.tick(1_000);
    h.turn(h.store.get(mission.id)!, {}, () => void h.missions.ask(mission.id, { question: "And the gallery?" }));
    const late = await page.say(mission.id, "answer", { text: "no", question: first + 1 });
    expect([late.status, ((await late.json()) as { plain: string }).plain]).toEqual([409, "This question no longer waits: the mission has asked another one since. Answer that one."]);

    h.missions.wait(h.store.get(mission.id)!, "stuck", "because");
    expect((await page.say(mission.id, "continue", { text: "the totals are missing" })).status).toBe(200);
    expect((await page.page(mission.id)).mission.told).toEqual([expect.objectContaining({ text: "the totals are missing", by: "Gading", mine: true })]);
  });
});
