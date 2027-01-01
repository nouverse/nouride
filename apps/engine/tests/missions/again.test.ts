/**
 * An ended mission opened again by a person, with what is still missing (`missions/again.ts`).
 *
 * A mission is done once its checks pass, and the work can still be short of what was meant. A person then had only a
 * new mission to start, which read its way into the work from nothing. Continue opens the one that ended, in the folder
 * it worked in, while that folder is kept.
 */

import { describe, expect, test } from "bun:test";
import { Hono } from "hono";
import { missionHooks } from "@/modules/hooks/builtins/mission.ts";
import type { HookContext } from "@/modules/hooks/types.ts";
import { openQuestion } from "@/modules/missions/asking.ts";
import { KEEP_MS } from "@/modules/missions/limits.ts";
import { workedMs } from "@/modules/missions/page.ts";
import type { Mission } from "@/modules/missions/types.ts";
import { registerMissionRoutes } from "@/modules/web/control/routes/missions.ts";
import { missionsHarness, NO_APPROVALS, STARTERS_CTX } from "./harness.ts";

type Harness = Awaited<ReturnType<typeof missionsHarness>>;
const HOUR = 60 * 60_000;
const SAM = { name: "Sam", from: "telegram:8142" };
const MISSING = "The prices are missing. Take them from the sheet.";
const short = (mission: Pick<Mission, "id">) => mission.id.slice(0, 10);
const DONE = { kind: "done" as const, summary: "The shop is up.", report: "Built and published.", files: [] };

/** A mission that worked an hour, passed its check and ended done; `extra` as its start takes it. */
async function done(options: Parameters<typeof missionsHarness>[0] = {}, extra: Record<string, unknown> = {}) {
  const h = await missionsHarness(options);
  const ran: string[][] = [];
  h.setChecks(async (mission) => (ran.push(mission.checks), { passed: true, failed: null }));
  const mission = await h.start("put the shop online", { checks: ["test -s shop.html"], review: false, workdir: "/work/shop", ...extra });
  const now = () => h.store.get(mission.id)!;
  h.tick(HOUR);
  h.turn(mission, {}, () => h.missions.claim(mission.id, DONE));
  await h.settle();
  expect(now().status).toBe("done");
  return { h, mission, now, ran };
}

describe("opened again", () => {
  test("goes on in its folder: a turn told how it had ended and what is missing, and its next done is checked", async () => {
    let prepared = 0;
    const { h, mission, now, ran } = await done({ prepare: async () => void (prepared += 1) });
    const { startedAt } = now();
    h.tick(2 * HOUR);
    const queued = h.queued.length;
    expect(h.missions.continueMission(mission.id, SAM, { note: MISSING })).toMatchObject({ mission: { status: "running", endedAt: null } });
    await h.settle();
    // Its folder is as it left it: nothing is made ready again, which would move work in a person's folder to a worktree.
    expect(prepared).toBe(1);
    expect(now()).toMatchObject({ status: "running", workdir: "/work/shop", startedAt, endedAt: null, reason: null, again: null, summary: "The shop is up." });
    expect(now().told.at(-1)).toMatchObject({ text: MISSING, by: "Sam", from: "telegram:8142" });
    expect(h.told.at(-1)!.text).toBe(`▶ put the shop online (${short(mission)}) goes on: Sam opened it again.`);

    expect(h.queued).toHaveLength(queued + 1);
    const page = h.turn(now(), {}, () => h.missions.claim(mission.id, { ...DONE, summary: "The shop is up, with its prices." }))!.text;
    expect(page).toContain(
      `Why this turn: Sam opened this mission again after it had ended (done), and left you a note, marked NEW on this page: follow it. What it did is in its folder. You remember none of your earlier turns, so read what is there, the checklist and the last report (\`mission\` action "show", id ${short(mission)}) before you change anything.`,
    );
    expect(page).toContain('The last summary: "The shop is up."');
    expect(page).toContain(`- NEW, 0m ago, from Sam: "${MISSING}"`);
    await h.settle();
    expect(ran).toHaveLength(2);
    expect(now()).toMatchObject({ status: "done", summary: "The shop is up, with its prices.", endedAt: h.now() });
    expect(now().told.at(-1)!.read).toBe(2);
  });

  test.each([
    { how: "asked and waiting", keep_working: false },
    { how: "asked while it worked on", keep_working: true },
  ])("a question nobody answered before its end is not open again, and can be asked anew ($how)", async ({ keep_working }) => {
    const h = await missionsHarness();
    const mission = await h.start("write the report");
    const now = () => h.store.get(mission.id)!;
    const ask = () => h.missions.ask(mission.id, { question: "Which colour?", meanwhile: keep_working });
    h.turn(mission, {}, ask);
    h.missions.stop(mission.id, "Sam");
    h.missions.continueMission(mission.id, SAM, { note: "Go on, use blue." });
    await h.settle();

    const page = h.turn(mission)!.text;
    await h.settle();
    expect(page).toContain('Latest: "Which colour?" → (never answered, and no longer waited for)');
    expect(now()).toMatchObject({ status: "running", waitKind: null });
    expect(openQuestion(now())).toBeNull();

    let asked: unknown;
    h.turn(mission, {}, () => (asked = ask()));
    expect(asked).toMatchObject({ asked: "Which colour?" });
    expect(now().answers).toHaveLength(2);
  });

  test("one that failed says why; one that was stopped, only that", async () => {
    const h = await missionsHarness();
    const failed = await h.start("put the shop online");
    h.turn(failed, {}, () => h.missions.claim(failed.id, { kind: "fail", reason: "no key for the host", report: "Built, not published." }));
    h.missions.continueMission(failed.id, SAM, { note: "The key is in Secrets now." });
    expect(h.queued.at(-1)!.text).toStartWith("Sam opened this mission again after it had ended (failed: gave up: no key for the host), and left you a note");
    h.missions.stop(failed.id, "Sam");
    h.missions.continueMission(failed.id, SAM, { note: "Go on after all." });
    expect(h.queued.at(-1)!.text).toStartWith("Sam opened this mission again after it had ended (stopped), and left you a note");
    expect(h.queued.at(-1)!.text).not.toContain("The last summary");
  });

  test("the hours since its end are not hours it worked, nor those it waits for its slot", async () => {
    const { h, mission, now } = await done({ settings: { perAgent: 1 } });
    expect(workedMs(now(), h.now())).toBe(HOUR);
    const other = await h.start("write the news");
    h.tick(5 * HOUR);
    h.missions.continueMission(mission.id, SAM, { note: MISSING });
    h.tick(3 * HOUR);
    expect(now().status).toBe("queued");
    expect(workedMs(now(), h.now())).toBe(HOUR);
    h.missions.stop(other.id, "Sam");
    expect(now().status).toBe("running");
    h.tick(HOUR);
    expect(workedMs(now(), h.now())).toBe(2 * HOUR);
  });

  test("a limit it stood close to is raised, as at the limit itself, and the others stay", async () => {
    const { h, mission, now } = await done({ settings: { limitHours: 8, limitTurns: 50 } });
    h.store.save({ ...now(), turnsUsed: 45, warnedAt: 5 });
    h.missions.continueMission(mission.id, SAM, { note: MISSING });
    expect(now().limits).toEqual({ hours: 8, turns: 95, tokens: 50_000_000 });
    // Past 80% again, its chat is told again.
    expect(now().warnedAt).toBeNull();
  });

  test("what counted before its end counts afresh: its nudge, the restarts that cut it off, its reviewer's yes, its last progress", async () => {
    const { h, mission, now } = await done();
    h.store.save({ ...now(), nudgedAt: 5, resumes: 2, reviewed: true, progressAt: 5 });
    h.tick(HOUR);
    h.missions.continueMission(mission.id, SAM, { note: MISSING });
    expect(now()).toMatchObject({ nudgedAt: null, resumes: 0, reviewed: false, progressAt: h.now() });
  });

  test("a long reason and a long summary are cut in its first turn's words: the whole report is a call away", async () => {
    const h = await missionsHarness();
    const mission = await h.start("put the shop online");
    h.turn(mission, {}, () => h.missions.claim(mission.id, { kind: "fail", reason: `no key. ${"r".repeat(900)}`, report: "" }));
    h.store.save({ ...h.store.get(mission.id)!, summary: `Half of it. ${"s".repeat(3_000)}` });
    h.missions.continueMission(mission.id, SAM, { note: MISSING });
    const why = h.queued.at(-1)!.text;
    expect(why).toContain("(failed: gave up: no key. rrr");
    expect(why).not.toContain("r".repeat(401));
    expect(why).toContain('The last summary: "Half of it. sss');
    expect(why).not.toContain("s".repeat(1_501));
  });

  test("its chat's line says it runs, and then how it ended this time", async () => {
    const { h, mission } = await done();
    const chat = { agentId: "nova", gatewayId: "telegram:nova", chatId: "8142" };
    await h.notes.write(chat, "The shop", `→ mission ${short(mission)}: done. Built and published.`);
    h.missions.continueMission(mission.id, SAM, { note: MISSING });
    await h.settle();
    const line = async (wanted: string) => {
      for (let tries = 0; tries < 200 && h.notes.latest(chat)?.body !== wanted; tries += 1) await h.settle();
      expect(h.notes.latest(chat)?.body).toBe(wanted);
    };
    await line(`→ mission ${short(mission)}, running`);
    h.missions.stop(mission.id, "Sam");
    await line(`→ mission ${short(mission)}: stopped (stopped by Sam)`);
  });

  test("on a coding CLI its first turn is told the session is new, and the ones after that it lasts", async () => {
    const { h, mission, now } = await done({ runsOnCli: () => true });
    expect(h.letGo).toEqual([mission.id]);
    h.missions.continueMission(mission.id, SAM, { note: MISSING });
    const first = h.turn(now())!.text;
    expect(first).toContain("Your session is new, since the last one ended with the mission: you remember none of your earlier turns, and from here it lasts until the mission ends.");
    expect(first).not.toContain("so you remember your earlier turns");
    expect(h.turn(now())!.text).toContain("Your session lasts the whole mission, so you remember your earlier turns");
  });

  test("a run of an automation says so in its chat too, which was told how the run ended", async () => {
    const { h, mission } = await done({}, { jobId: "job_1" });
    h.missions.continueMission(mission.id, SAM, { note: MISSING });
    expect(h.told.at(-1)!.text).toEndWith("goes on: Sam opened it again.");
  });
});

describe("queued behind another", () => {
  test("waits for a slot as one that starts does, said as going on, and is the same through a restart", async () => {
    const { h, mission, now } = await done();
    const other = await h.start("write the news");
    expect(h.missions.continueMission(mission.id, SAM, { note: MISSING })).toMatchObject({ mission: { status: "queued" } });
    expect(h.told.at(-1)!.text).toBe(`⏳ put the shop online (${short(mission)}), opened again by Sam, is queued: Nova works on one mission at a time and is on "write the news". It goes on by itself.`);
    expect(now().again).toEqual({ by: "Sam", was: "done" });
    // What it is told meanwhile is read by that turn, and it has nothing to accept.
    expect(h.missions.tell(mission.id, "And the opening hours.", SAM)).toMatchObject({ where: "next_turn" });
    expect(h.missions.accept(mission.id, "Sam")).toMatchObject({ refused: `Mission ${short(mission)} was opened again and waits for its turn. To leave it as it is: /mission stop ${short(mission)}.` });
    h.restart();
    h.missions.afterRestart();
    expect(now().status).toBe("queued");
    h.missions.stop(other.id, "Sam");
    expect(now()).toMatchObject({ status: "running", again: null });
    expect(h.queued.at(-1)!.text).toStartWith("Sam opened this mission again after it had ended (done)");
  });

  test("a run of an automation says it is queued too, which it does not of a run that starts", async () => {
    const { h, mission } = await done({}, { jobId: "job_1" });
    await h.start("write the news");
    h.missions.continueMission(mission.id, SAM, { note: MISSING });
    expect(h.told.at(-1)!.text).toStartWith(`⏳ put the shop online (${short(mission)}), opened again by Sam, is queued:`);
  });

  test("one that failed keeps why through a restart, which its first turn then says", async () => {
    const h = await missionsHarness();
    const mission = await h.start("put the shop online");
    h.turn(mission, {}, () => h.missions.claim(mission.id, { kind: "fail", reason: "no key for the host", report: "" }));
    const other = await h.start("write the news");
    h.missions.continueMission(mission.id, SAM, { note: "The key is in Secrets now." });
    expect(h.store.get(mission.id)!.again).toEqual({ by: "Sam", was: "failed", why: "gave up: no key for the host" });
    h.restart();
    h.missions.stop(other.id, "Sam");
    expect(h.queued.at(-1)!.text).toStartWith("Sam opened this mission again after it had ended (failed: gave up: no key for the host)");
  });

  test("paused there, it goes back to waiting for its slot, not over it", async () => {
    const { h, mission, now } = await done();
    const other = await h.start("write the news");
    h.missions.continueMission(mission.id, SAM, { note: MISSING });
    h.tick(HOUR);
    h.missions.pause(mission.id, "Sam");
    h.tick(HOUR);
    h.missions.continueMission(mission.id, SAM);
    expect(now().status).toBe("queued");
    h.tick(HOUR);
    expect(workedMs(now(), h.now())).toBe(HOUR);
    h.missions.stop(other.id, "Sam");
    expect(now().status).toBe("running");
    expect(h.queued.at(-1)!.text).toStartWith("Sam opened this mission again after it had ended (done)");
  });

  test("two opened again in one folder do not hold each other back", async () => {
    const { h, mission, now } = await done({ settings: { perAgent: 1, maxRunning: 9 } });
    const second = await h.start("write its texts", { workdir: "/work/shop", checks: ["true"], review: false });
    h.turn(second, {}, () => h.missions.claim(second.id, DONE));
    await h.settle();
    const busy = await h.start("write the news");
    h.missions.continueMission(mission.id, SAM, { note: MISSING });
    h.missions.continueMission(second.id, SAM, { note: MISSING });
    expect([now().status, h.store.get(second.id)!.status]).toEqual(["queued", "queued"]);
    h.missions.stop(busy.id, "Sam");
    expect([now().status, h.store.get(second.id)!.status]).toEqual(["running", "queued"]);
  });

  test("stopped there, it has ended again and nothing of it is queued", async () => {
    const { h, mission, now } = await done();
    await h.start("write the news");
    h.missions.continueMission(mission.id, SAM, { note: MISSING });
    h.missions.stop(mission.id, "Sam");
    expect(now()).toMatchObject({ status: "stopped", again: null });
    expect(h.removed).toEqual([]);
  });
});

describe("a mission that was to start after it", () => {
  test("asked about because it failed, waits for it again, and starts by itself once it is done", async () => {
    const h = await missionsHarness({ settings: { perAgent: 9, maxRunning: 9 } });
    const first = await h.start("put the shop online", { checks: ["true"], review: false });
    const second = await h.start("announce the shop", { after: first.id });
    h.turn(first, {}, () => h.missions.claim(first.id, { kind: "fail", reason: "no key", report: "" }));
    await h.settle();
    const follower = () => h.store.get(second.id)!;
    expect(follower()).toMatchObject({ status: "waiting", waitKind: "after" });
    h.tick(HOUR);
    h.missions.continueMission(first.id, SAM, { note: "The key is in Secrets now." });
    expect(follower()).toMatchObject({ status: "queued", waitKind: null, waitedMs: 0 });
    expect(h.missions.queuedFor(second.id)).toBe("waits for put the shop online");
    h.turn(h.store.get(first.id)!, {}, () => h.missions.claim(first.id, DONE));
    await h.settle();
    expect(follower().status).toBe("running");
  });

  test("one at work already goes on, and one that waits for another mission still does", async () => {
    const h = await missionsHarness({ settings: { perAgent: 9, maxRunning: 9 } });
    const first = await h.start("put the shop online", { checks: ["true"], review: false });
    const second = await h.start("announce the shop", { after: first.id });
    const other = await h.start("write the news");
    const third = await h.start("print the news", { after: other.id });
    h.turn(first, {}, () => h.missions.claim(first.id, DONE));
    h.turn(other, {}, () => h.missions.claim(other.id, { kind: "fail", reason: "no paper", report: "" }));
    await h.settle();
    expect(h.store.get(second.id)!.status).toBe("running");
    const told = h.told.length;
    h.missions.continueMission(first.id, SAM, { note: MISSING });
    expect(h.store.get(second.id)).toMatchObject({ status: "running", waitKind: null });
    expect(h.store.get(third.id)).toMatchObject({ status: "waiting", waitKind: "after" });
    // Asked about once, and not again: its own first mission has not moved.
    expect(h.told.slice(told).map((one) => one.text)).toEqual([expect.stringContaining("goes on: Sam opened it again.")]);
  });

  test("it follows nothing itself any more: the one it once started after may be at work again", async () => {
    const h = await missionsHarness({ settings: { perAgent: 9, maxRunning: 9 } });
    const first = await h.start("put the shop online", { checks: ["true"], review: false });
    const second = await h.start("announce the shop", { after: first.id, checks: ["true"], review: false });
    for (const one of [first, second]) {
      h.turn(h.store.get(one.id)!, {}, () => h.missions.claim(one.id, DONE));
      await h.settle();
    }
    h.missions.continueMission(first.id, SAM, { note: MISSING });
    h.missions.continueMission(second.id, SAM, { note: "Say when it opens." });
    expect(h.store.get(second.id)).toMatchObject({ status: "running", after: null });
  });
});

describe("refused", () => {
  test("with nothing said, nothing changes: its agent would find everything done", async () => {
    const { h, mission, now } = await done();
    const before = now();
    const said = `Mission ${short(mission)} has ended. Say what is still missing, and it goes on from there: /mission continue ${short(mission)} <what is missing>.`;
    expect(h.missions.continueMission(mission.id, SAM)).toEqual({ refused: said, why: "what-missing" });
    expect(h.missions.continueMission(mission.id, SAM, { note: "  " })).toEqual({ refused: said, why: "what-missing" });
    expect(now()).toEqual(before);
  });

  test("once its folder is gone, and from the moment the sweep has begun to remove it", async () => {
    let release = () => {};
    const removing = new Promise<void>((resolve) => (release = resolve));
    const { h, mission, now } = await done({ ports: { folderKept: () => true, remove: async () => (await removing, []) } });
    const gone = { refused: `Mission ${short(mission)} has ended and its folder is gone, so there is nothing to go on from. Start a new one: /mission <goal>.`, why: "folder-gone" as const };
    h.tick(KEEP_MS - HOUR);
    h.missions.tick();
    expect(h.missions.folderKept(now())).toBe(true);
    h.tick(2 * HOUR);
    h.missions.tick();
    // Still on disk, and half of it may be gone already.
    expect(h.missions.continueMission(mission.id, SAM, { note: MISSING })).toEqual(gone);
    release();
    const other = await done({ noFolder: () => true });
    expect(other.h.missions.continueMission(other.mission.id, SAM, { note: MISSING })).toMatchObject({ why: "folder-gone" });
  });

  test("a disk that is low takes a folder early, and one held for work nobody committed can still be opened again", async () => {
    const { h, mission, now } = await done({ diskLow: () => 100, unsavedIn: () => ["shop.html"] });
    h.tick(2 * HOUR);
    h.missions.tick();
    await h.settle();
    expect(h.keepingUnsaved).toEqual([mission.id]);
    expect(h.missions.continueMission(mission.id, SAM, { note: MISSING })).toMatchObject({ mission: { status: "running" } });
    // Its week is counted from the end it has yet to reach.
    h.tick(KEEP_MS);
    h.missions.tick();
    expect(h.removed).toEqual([]);
    expect(now().status).not.toBe("done");
  });

  test("a draft dropped before it started has nothing to go on with", async () => {
    const h = await missionsHarness({ ports: { folderKept: () => true } });
    const draft = await h.start("put the shop online", { proposed: true });
    h.missions.stop(draft.id, "Sam");
    expect(h.missions.continueMission(draft.id, SAM, { note: MISSING })).toMatchObject({ refused: `Mission ${short(draft)} was dropped before it started, so there is nothing to go on with.`, why: "ended" });
  });

  test("words told to one that has ended open nothing, and say what does", async () => {
    const { h, mission, now } = await done();
    expect(h.missions.tell(mission.id, MISSING, SAM)).toMatchObject({ refused: `Mission ${short(mission)} has already ended (done): nothing would read it now. To open it again with what is missing: /mission continue ${short(mission)} <what is missing>.`, why: "ended" });
    expect(now().status).toBe("done");
    const gone = await done({ noFolder: () => true });
    expect(gone.h.missions.tell(gone.mission.id, MISSING, SAM)).toMatchObject({ refused: `Mission ${short(gone.mission)} has already ended (done): nothing would read it now.` });
  });
});

/** `/mission …` as a person sends it in the mission's chat. */
const command = async (h: Harness, ...args: string[]) =>
  missionHooks[0]!.handler({ agent: { config: { id: "nova" } }, gatewayId: "telegram:nova", chatId: "8142", senderId: "8142", args, envelope: { chatType: "dm", senderName: "Sam" }, deps: { missions: h.missions } } as unknown as HookContext);

/** The missions' routes, signed in as somebody who may act on what this file starts; what they record is in `audited`. */
function pageOf(h: Harness) {
  const audited: { action: string; details?: Record<string, unknown> }[] = [];
  const control = new Hono<{ Variables: { principal: unknown } }>();
  control.use("*", async (c, next) => {
    c.set("principal", { kind: "user", actor: "sam", role: "operator", user: { id: "usr_operator", username: "sam", displayName: "Sam" } });
    await next();
  });
  const ctx = { config: { ...STARTERS_CTX.config, attachments: { maxSizeMb: 1 } } };
  registerMissionRoutes(control as never, { missions: h.missions, notes: h.notes, approvals: NO_APPROVALS, ctx, audit: { record: (entry: (typeof audited)[number]) => audited.push(entry) } } as never);
  const shown = async (mission: Mission) => (await (await control.request(`/missions/${mission.id}`)).json()) as { reopens?: true; mission: Record<string, unknown> };
  const goOn = async (mission: Mission, said: FormData | { text?: string }) => {
    const reply = await control.request(`/missions/${mission.id}/continue`, { method: "POST", ...(said instanceof FormData ? { body: said } : { headers: { "content-type": "application/json" }, body: JSON.stringify(said) }) });
    return { status: reply.status, body: (await reply.json()) as { plain?: string } };
  };
  return { audited, shown, goOn };
}

describe("said by a person", () => {
  test("in its chat: its own notice is the answer, and nothing is said twice", async () => {
    const { h, mission, now } = await done();
    expect(await command(h, "continue", short(mission))).toMatchObject({ reply: `Mission ${short(mission)} has ended. Say what is still missing, and it goes on from there: /mission continue ${short(mission)} <what is missing>.` });
    const told = h.told.length;
    expect(await command(h, "continue", short(mission), "Add", "the", "prices.")).toEqual({ handled: true });
    expect(h.told.slice(told).map((one) => one.text)).toEqual([`▶ put the shop online (${short(mission)}) goes on: Sam opened it again.`]);
    expect(now().told.at(-1)).toMatchObject({ text: "Add the prices.", by: "Sam", from: "telegram:8142" });
    expect((await command(h, "show"))!.reply).toContain("`/mission continue <id> <what is missing>`: open one that has ended again: it goes on where it left off");
  });

  test("on its page: it says whether it can be, takes files along, and the record says how it had ended", async () => {
    const kept: string[] = [];
    const { h, mission, now } = await done({ ports: { keepNoteFile: async (_mission, note, name) => (kept.push(name), `/work/notes/${note}/${name}`), dropNote: async () => void kept.pop() } });
    const { audited, shown, goOn } = pageOf(h);
    expect((await shown(mission)).reopens).toBe(true);
    expect(await goOn(mission, {})).toMatchObject({ status: 409, body: { plain: "Write what is still missing first, so it knows what to do." } });
    expect(audited).toEqual([]);

    const form = new FormData();
    form.set("text", MISSING);
    form.append("files", new File(["a,b\n1,2\n"], "prices.csv", { type: "text/csv" }));
    expect((await goOn(mission, form)).status).toBe(200);
    expect(kept).toEqual(["prices.csv"]);
    expect(now().told.at(-1)).toMatchObject({ text: MISSING, by: "Sam", files: [expect.objectContaining({ name: "prices.csv", kind: "file" })] });
    expect(audited).toEqual([expect.objectContaining({ action: "mission_continue", details: { mission: mission.id, ended: "done", files: 1 } })]);
    // Open now: nothing to open again, and who did is the note's to say, not the record's.
    const after = await shown(mission);
    expect("reopens" in after).toBe(false);
    expect("again" in after.mission).toBe(false);
  });

  test("on the page of one whose folder is gone: nothing to continue, and why; no file is kept for it", async () => {
    const kept: string[] = [];
    const { h, mission } = await done({ noFolder: () => true, ports: { keepNoteFile: async (_mission, note, name) => (kept.push(name), `/work/notes/${note}/${name}`), dropNote: async () => {} } });
    const { shown, goOn } = pageOf(h);
    expect("reopens" in (await shown(mission))).toBe(false);
    const form = new FormData();
    form.set("text", MISSING);
    form.append("files", new File(["a,b\n1,2\n"], "prices.csv", { type: "text/csv" }));
    for (const said of [{ text: MISSING }, form]) {
      expect(await goOn(mission, said)).toMatchObject({ status: 409, body: { plain: "Its folder has been removed, so there is nothing left to go on from. Start a new mission instead: its brief and its report are still here to read." } });
    }
    expect(kept).toEqual([]);
  });

  test("on the page of a draft that was dropped, and of one at work: nothing to continue", async () => {
    const h = await missionsHarness({ ports: { folderKept: () => true } });
    const { shown } = pageOf(h);
    const draft = await h.start("put the shop online", { proposed: true });
    h.missions.stop(draft.id, "Sam");
    const working = await h.start("write the news");
    expect("reopens" in (await shown(draft))).toBe(false);
    expect("reopens" in (await shown(working))).toBe(false);
  });
});
