/**
 * A check of a mission replaced with its person's yes (`missions/check-change.ts`).
 *
 * A mission cannot change its own checks, so one that tested the wrong thing could never be passed: it went round "done"
 * and failed until it was stuck, and a person took the work unchecked. Its agent now proposes another, and the person's
 * own word puts it in place or leaves the old one.
 */

import { describe, expect, test } from "bun:test";
import { Hono } from "hono";
import type { ToolContext } from "@nouride/shared";
import { missionHooks } from "@/modules/hooks/builtins/mission.ts";
import type { HookContext } from "@/modules/hooks/types.ts";
import { openQuestion } from "@/modules/missions/asking.ts";
import { agreedIn, withChange, withoutChange } from "@/modules/missions/check-change.ts";
import type { CheckResult } from "@/modules/missions/checks.ts";
import { ANSWERS_KEPT, CHECK_MAX } from "@/modules/missions/limits.ts";
import { OptionPresses } from "@/modules/missions/options.ts";
import { reviewBrief } from "@/modules/missions/review.ts";
import type { SteerOutcome } from "@/modules/missions/tell.ts";
import { questionId, type Mission, type Told } from "@/modules/missions/types.ts";
import { missionQuestions } from "@/modules/pipeline/mission-questions.ts";
import { createMissionTools } from "@/modules/tools/builtins/mission.ts";
import { registerMissionRoutes } from "@/modules/web/control/routes/missions.ts";
import { missionsHarness, NO_APPROVALS, STARTERS_CTX } from "./harness.ts";

const OLD = "curl -sf https://shop.example/pro";
const NEW = "curl -sf https://shop.example/nouride-pro";
const WHY = "This check opens a page that is no longer there.\n\nThe product moved, so no work can pass it. The new one opens the page the product is on now.";
const SAM = { name: "Sam", from: "telegram:8142" };
const short = (mission: Pick<Mission, "id">) => mission.id.slice(0, 10);
const DONE = { kind: "done" as const, summary: "The page is up.", report: "Built and published.", files: [] };

type Harness = Awaited<ReturnType<typeof missionsHarness>>;

/** A mission judged by two checks, whose turn at work takes words; and how each of its commands comes out. */
async function judged(options: Parameters<typeof missionsHarness>[0] = {}, extra: Record<string, unknown> = {}, reach: SteerOutcome = { taken: true, when: "next_step" }) {
  const handed: Told[] = [];
  const h = await missionsHarness({ steerTurn: (_mission, told) => (handed.push(told), reach), ...options });
  const ran: string[][] = [];
  const fails = new Set([OLD]);
  h.setChecks(async (mission): Promise<CheckResult> => {
    ran.push([...mission.checks]);
    const command = mission.checks.find((check) => fails.has(check));
    return command ? { passed: false, failed: { command, output: "curl: (22) 404" } } : { passed: true, failed: null };
  });
  const mission = await h.start("put the product on the shop", { checks: ["test -s page.html", OLD], review: false, ...extra });
  const now = () => h.store.get(mission.id)!;
  const propose = (more: Record<string, unknown> = {}) => h.missions.ask(mission.id, { question: WHY, check: { old: OLD, new: NEW }, ...more });
  return { h, mission, now, propose, ran, fails, handed };
}

/** The `mission` tool inside its turn, called as its agent calls it. */
function insideOf(h: Harness, mission: Mission) {
  const { inside, chat } = createMissionTools(h.missions, { speaker: () => ({ name: "Sam", admin: true }), mayNot: () => null });
  const call = (args: Record<string, unknown>) => inside.execute({ action: "replace_check", ...args }, { agentId: "nova", gatewayId: "web:mission", chatId: mission.id, senderId: "8142", chatType: "dm" } as ToolContext);
  return { call, chat };
}

const press = (h: Harness, data: string) =>
  new OptionPresses({ missions: h.missions, isAdmin: () => false }).press({ data, gatewayId: "telegram:nova", chatId: "8142", chatType: "dm", senderId: "8142", senderName: "Sam" } as never);

describe("a change of a check, put to the person", () => {
  test("names both checks whole, with Agree and Refuse, and the mission waits", async () => {
    const { h, mission, now, propose } = await judged();
    h.turn(mission, {}, () => expect(propose()).toMatchObject({ asked: withChange(WHY, { old: OLD, new: NEW }), meanwhile: false }));
    const notice = h.told.at(-1)!;
    expect(notice.text).toBe(
      `❓ put the product on the shop (${short(mission)}): Nova wants to replace a check.\n\n${WHY}\n\nNow: \`${OLD}\`\nNew: \`${NEW}\`\n\nAnswer: /mission answer ${short(mission)} agree, or /mission answer ${short(mission)} refuse`,
    );
    expect(notice.buttons!.map((button) => button.label)).toEqual(["Agree", "Refuse"]);
    expect(now()).toMatchObject({ status: "waiting", waitKind: "input", checks: ["test -s page.html", OLD] });
    expect(openQuestion(now())).toMatchObject({ check: { old: OLD, new: NEW }, options: ["Agree", "Refuse"], asked: "wait" });
    // Nothing of it is finished: it has not said it is done, so a yes gives it a turn and checks nothing.
    expect(openQuestion(now())!.finished).toBeUndefined();
  });

  test("a command that would break out of its marks is shown in a block of its own", () => {
    expect(withChange("Why.", { old: "test \"`cat a`\" = b", new: "test -s a" })).toBe('Why.\n\nNow:\n```\ntest "`cat a`" = b\n```\nNew: `test -s a`');
    for (const change of [{ old: OLD, new: NEW }, { old: "a\nb", new: "c `d`" }]) expect(withoutChange(withChange(WHY, change), change)).toBe(WHY);
  });

  test("of an automation's run, says it is for this run alone", async () => {
    const { h, mission, propose } = await judged({}, { jobId: "job_1" });
    h.turn(mission, {}, () => void propose());
    expect(h.told.at(-1)!.text).toContain("\n\nAgreed, it is replaced for this run. The automation keeps its own check for the next one.\n\nAnswer:");
  });
});

describe("agreed", () => {
  test("by its button: the new check stands where the old one stood, who said so is on the record, and a turn goes on with it", async () => {
    const { h, mission, now, propose, ran } = await judged();
    h.turn(mission, {}, () => void propose());
    const pressed = await press(h, h.told.at(-1)!.buttons![0]!.data);
    expect(pressed).toEqual({ notice: "Agreed.", settled: `❓ put the product on the shop (${short(mission)}): Sam agreed to replace a check, which is now \`${NEW}\`.` });
    expect(now()).toMatchObject({ status: "running", waitKind: null, checks: ["test -s page.html", NEW] });
    expect(now().answers.at(-1)).toMatchObject({ answer: "Agree", by: "Sam", from: "telegram:8142", answeredAt: h.now(), check: { old: OLD, new: NEW, agreed: true } });
    // Nothing was handed back yet, so nothing is checked: its agent goes on, told what holds now.
    expect(ran).toEqual([]);
    expect(h.queued.at(-1)!.text).toBe(`Sam agreed to replace a check: \`${NEW}\` is the mission's check now, in place of \`${OLD}\`. Go on, and call \`mission\` done once the work is done.`);
    const page = h.turn(now())!.text;
    expect(page).toContain(`Done when: the commands pass (\`test -s page.html\`, \`${NEW}\`).`);
    expect(now().answers.at(-1)!.read).toBe(2);
    // It is what "done" is held to from here.
    h.turn(now(), {}, () => h.missions.claim(mission.id, DONE));
    await h.settle();
    expect(ran).toEqual([["test -s page.html", NEW]]);
    expect(now().status).toBe("done");
  });

  test("after that check failed what it handed back: the checks run at once on it, with no turn, and the mission is done", async () => {
    const { h, mission, now, propose, ran } = await judged();
    h.turn(mission, {}, () => h.missions.claim(mission.id, DONE));
    await h.settle();
    expect(now()).toMatchObject({ status: "running", lastCheck: `$ ${OLD}\ncurl: (22) 404` });
    // Its agent is told a check that is wrong may be replaced, and proposes it in that turn.
    expect(h.queued.at(-1)!.text).toBe('a check failed. What it said is on this page. Fix it, then call `mission` done again. Only where the check itself is wrong, and no work could ever pass it, propose another with action "replace_check".');
    h.turn(now(), {}, () => void propose());
    expect(openQuestion(now())).toMatchObject({ finished: true });
    const queued = h.queued.length;
    expect(h.missions.answer(mission.id, "agree", SAM)).toMatchObject({ mission: { status: "checking" } });
    expect(now().lastCheck).toBeNull();
    await h.settle();
    expect(ran).toEqual([["test -s page.html", OLD], ["test -s page.html", NEW]]);
    expect(h.queued).toHaveLength(queued);
    expect(now()).toMatchObject({ status: "done", summary: "The page is up.", report: "Built and published." });
  });

  test("proposed in a later turn than the one that failure started, a turn says done again: what was handed back is old by then", async () => {
    const { h, mission, now, propose, ran } = await judged();
    h.turn(mission, {}, () => h.missions.claim(mission.id, DONE));
    await h.settle();
    h.turn(now());
    h.turn(now(), {}, () => void propose());
    expect(openQuestion(now())!.finished).toBeUndefined();
    h.missions.answer(mission.id, "Agree", SAM);
    await h.settle();
    expect(ran).toHaveLength(1);
    expect(h.queued.at(-1)!.text).toEndWith("Go on, and call `mission` done once the work is done.");
  });

  test("proposed of another check than the one that failed, it is not all that is left", async () => {
    const { h, mission, now } = await judged();
    h.turn(mission, {}, () => h.missions.claim(mission.id, DONE));
    await h.settle();
    h.turn(now(), {}, () => void h.missions.ask(mission.id, { question: WHY, check: { old: "test -s page.html", new: "test -s index.html" } }));
    expect(openQuestion(now())!.finished).toBeUndefined();
    h.missions.answer(mission.id, "Agree", SAM);
    // How the other one failed still stands on the page.
    expect(now().lastCheck).toStartWith(`$ ${OLD}`);
  });

  test("proposed with keep_working right after that failure, it works on: a yes gives it a turn, and what it handed back before is not checked", async () => {
    const { h, mission, now, propose, ran } = await judged();
    h.turn(mission, {}, () => h.missions.claim(mission.id, DONE));
    await h.settle();
    h.turn(now(), {}, () => void propose({ meanwhile: true }));
    expect(now()).toMatchObject({ status: "waiting", waitKind: "input" });
    expect(openQuestion(now())!.finished).toBeUndefined();
    h.missions.answer(mission.id, "agree", SAM);
    await h.settle();
    expect(ran).toHaveLength(1);
    expect(h.queued.at(-1)!.text).toEndWith("Go on, and call `mission` done once the work is done.");
  });

  test("asked with keep_working and then done: what it said it did is kept, the chat is told once, and the yes checks it", async () => {
    const { h, mission, now, propose, ran } = await judged();
    h.turn(mission, {}, () => {
      expect(propose({ meanwhile: true })).toMatchObject({ meanwhile: true });
      h.missions.claim(mission.id, DONE);
    });
    await h.settle();
    expect(ran).toEqual([]);
    expect(now()).toMatchObject({ status: "waiting", waitKind: "input", summary: "The page is up.", report: "Built and published." });
    const [asked, finished] = h.told.slice(-2);
    expect(asked!.text).toStartWith(`❓ put the product on the shop (${short(mission)}): Nova wants to replace a check, and works on meanwhile.\n\n`);
    // Both checks whole there as well, however long the reason: a yes is never given to half of a command.
    expect(finished!.text).toBe(
      `⏸ put the product on the shop (${short(mission)}) has finished everything else, and waits for your answer before it says it is done:\n\n${withChange(WHY, { old: OLD, new: NEW })}\n\nAnswer: /mission answer ${short(mission)} agree, or /mission answer ${short(mission)} refuse · or accept it as it is: /mission accept ${short(mission)}`,
    );
    expect(finished!.buttons!.map((button) => button.label)).toEqual(["Agree", "Refuse"]);
    h.missions.answer(mission.id, "yes", SAM);
    await h.settle();
    expect(ran).toEqual([["test -s page.html", NEW]]);
    expect(now().status).toBe("done");
  });

  test("while its turn is at work: the check holds from there, the turn is told, and nothing is resumed or queued", async () => {
    const { h, mission, now, propose, handed } = await judged();
    const queued = h.queued.length;
    h.turn(mission, {}, () => {
      propose({ meanwhile: true });
      expect(h.missions.answer(mission.id, "agree", SAM)).toMatchObject({ said: "Agreed. It reads this before its next step.", where: "next_step" });
      expect(now()).toMatchObject({ status: "running", checks: ["test -s page.html", NEW] });
      expect(h.queued).toHaveLength(queued);
    });
    expect(handed).toEqual([expect.objectContaining({ by: "Sam", text: `Sam agreed to replace a check: \`${NEW}\` is the mission's check now, in place of \`${OLD}\`.` })]);
    expect(h.queued).toHaveLength(queued + 1);
  });

  test("is kept through a restart, and checked on what it handed back before it", async () => {
    const { h, mission, now, propose, ran } = await judged();
    h.turn(mission, {}, () => {
      propose({ meanwhile: true });
      h.missions.claim(mission.id, DONE);
    });
    h.restart();
    expect(openQuestion(now())).toMatchObject({ check: { old: OLD, new: NEW }, finished: true });
    h.missions.answer(mission.id, "agree", SAM);
    await h.settle();
    expect(ran).toEqual([["test -s page.html", NEW]]);
    expect(now().answers.at(-1)!.check).toEqual({ old: OLD, new: NEW, agreed: true });
  });

  test("starts the count of failures alike again: the new check is another's", async () => {
    const { h, mission, now, fails } = await judged();
    fails.add(NEW);
    for (let round = 1; round <= 2; round += 1) {
      h.turn(now(), {}, () => h.missions.claim(mission.id, DONE));
      await h.settle();
    }
    h.turn(now(), {}, () => void h.missions.ask(mission.id, { question: WHY, check: { old: OLD, new: NEW } }));
    h.missions.answer(mission.id, "agree", SAM);
    await h.settle();
    // Its first failure, and its agent has a turn to put it right.
    expect(now()).toMatchObject({ status: "running", lastCheck: `$ ${NEW}\ncurl: (22) 404` });
  });
});

describe("refused", () => {
  test("the old check stays, its agent goes on told so, and the same change is not asked for again", async () => {
    const { h, mission, now, propose } = await judged();
    h.turn(mission, {}, () => void propose());
    const pressed = await press(h, h.told.at(-1)!.buttons![1]!.data);
    expect(pressed).toEqual({ notice: "Refused.", settled: `❓ put the product on the shop (${short(mission)}): Sam refused to replace a check, which stays \`${OLD}\`.` });
    expect(now()).toMatchObject({ status: "running", checks: ["test -s page.html", OLD] });
    expect(now().answers.at(-1)).toMatchObject({ answer: "Refuse", by: "Sam", check: { old: OLD, new: NEW, agreed: false } });
    expect(h.queued.at(-1)!.text).toBe(`Sam refused to replace a check: \`${OLD}\` stays, and \`${NEW}\` is not used. Do not propose that one again. Go on with the check as it is; where the work can never pass it, propose one that differs, ask the person, or end with \`fail\` and what is left.`);
    h.turn(now(), {}, () => {
      expect(propose()).toEqual({ refused: "The person refused this change, so the old check stays. Propose another only if it differs, or go on with the check as it is." });
      expect(h.missions.ask(mission.id, { question: WHY, check: { old: OLD, new: `${NEW}/` } })).toMatchObject({ meanwhile: false });
    });
  });

  test("once it had finished everything else, nothing is checked again: the old check failed that result already", async () => {
    const { h, mission, now, propose, ran } = await judged();
    h.turn(mission, {}, () => h.missions.claim(mission.id, DONE));
    await h.settle();
    h.turn(now(), {}, () => void propose());
    h.missions.answer(mission.id, "No.", SAM);
    await h.settle();
    expect(ran).toHaveLength(1);
    expect(now()).toMatchObject({ status: "running", lastCheck: `$ ${OLD}\ncurl: (22) 404` });
  });
});

describe("what counts as an answer", () => {
  test("the whole word, never a sentence that begins with it", () => {
    for (const yes of ["Agree", "agree", "A) Agree", "a", "A)", " yes. ", "agreed!"]) expect([yes, agreedIn(yes)]).toEqual([yes, true]);
    for (const no of ["Refuse", "refused", "B) Refuse", "b", "no", "No."]) expect([no, agreedIn(no)]).toEqual([no, false]);
    for (const neither of ["yes, but keep the old one too", "a better way is to fix the page", "agree?", "not agreed", "B) Agree", "A) Refuse", "no idea", "ok", ""]) expect([neither, agreedIn(neither)]).toEqual([neither, null]);
  });

  test("anything else changes nothing and says what does", async () => {
    const { h, mission, now, propose } = await judged();
    h.turn(mission, {}, () => void propose());
    const before = now();
    expect(h.missions.answer(mission.id, "yes, but keep the old one too", SAM)).toEqual({
      refused: `Mission ${short(mission)} asks to replace a check, which takes agree or refuse: /mission answer ${short(mission)} agree, or /mission answer ${short(mission)} refuse. Anything else you want it to know: /mission tell ${short(mission)} <words>.`,
      why: "agree-or-refuse",
    });
    expect(now()).toEqual(before);
  });

  test("/mission answer in its chat takes the word", async () => {
    const { h, mission, now, propose } = await judged();
    h.turn(mission, {}, () => void propose());
    const reply = (
      await missionHooks[0]!.handler({
        deps: { missions: h.missions, isAdmin: () => false },
        args: ["answer", short(mission), "agree"],
        gatewayId: "telegram:nova",
        chatId: "8142",
        senderId: "8142",
        agent: { config: { id: "nova" } },
        envelope: { chatType: "dm", senderName: "Sam" },
      } as unknown as HookContext)
    ).reply;
    expect(reply).toBe(`Mission ${short(mission)} goes on.`);
    expect(now().checks).toEqual(["test -s page.html", NEW]);
  });
});

describe("no agent gives the word", () => {
  test("not its own, nor the person's passed on, in a chat or in another mission's turn: it says where the person gives it", async () => {
    const { h, mission, now, propose } = await judged({ settings: { perAgent: 9, maxRunning: 9 } });
    h.turn(mission, {}, () => void propose());
    const asked = now().answers.at(-1)!;
    const before = now();
    const { chat } = insideOf(h, mission);
    const where = `Nothing was answered. Mission ${short(mission)} asks its person to replace a check, and only they can agree to that or refuse it. They say so themselves: the buttons under its notice, the mission's page, or /mission answer ${short(mission)} agree (or refuse).`;
    for (const whose of ["person", "own", undefined]) {
      const said = await chat.execute({ action: "answer", id: mission.id, text: "Agree", question_id: questionId(asked), ...(whose ? { whose } : {}) }, { agentId: "nova", gatewayId: "telegram:nova", chatId: "8142", senderId: "8142" } as ToolContext);
      expect([whose, said]).toEqual([whose, { isError: true, content: where }]);
    }
    const other = await h.start("another of its missions");
    const inside = await createMissionTools(h.missions).inside.execute({ action: "answer", id: mission.id, text: "Agree", question_id: questionId(asked) }, { agentId: "nova", gatewayId: "web:mission", chatId: other.id } as ToolContext);
    expect(inside).toEqual({ isError: true, content: where });
    expect(now()).toEqual(before);
  });

  test("it is told so before it tries: by what it is shown, by the chat's notes, and beside the person's message", async () => {
    const { h, mission, now, propose } = await judged();
    h.turn(mission, {}, () => void propose());
    await h.settle();
    const { chat } = insideOf(h, mission);
    const shown = (await chat.execute({ action: "show", id: mission.id }, { agentId: "nova", gatewayId: "telegram:nova", chatId: "8142", senderId: "8142" } as ToolContext)).content;
    expect(shown).toContain(`It asks its person to replace a check, which only they can agree to: "${withChange(WHY, { old: OLD, new: NEW })}" They say so themselves:`);
    expect(shown).not.toContain("question_id");
    const note = h.notes.tasks({ agentId: "nova", gatewayId: "telegram:nova", chatId: "8142" }).find((one) => one.body.includes("waits for the person's answer"))!.body;
    expect(note).toContain(`It asks to replace a check, which only they can agree to or refuse, never you for them: the buttons under its notice, its page, or /mission answer ${short(mission)} agree (or refuse). It asked: "${WHY.slice(0, 40)}`);
    expect(note).not.toContain('action "answer"');
    const [beside] = missionQuestions([now()], "nova", [{ name: "mission" }]);
    expect(beside).toContain(`you cannot pass it on: the buttons under its notice, its page, or /mission answer ${mission.id} agree (or refuse)`);
    expect(beside).not.toContain('action "answer"');
    // Answered, the chat's line goes back to saying it runs.
    h.missions.answer(mission.id, "agree", SAM);
    await h.settle();
    expect(h.notes.tasks({ agentId: "nova", gatewayId: "telegram:nova", chatId: "8142" }).some((one) => one.body.includes("waits for the person's answer"))).toBe(false);
  });
});

describe("`mission` replace_check, as the agent calls it", () => {
  const endsTurn = (result: { metadata?: unknown }) => (result.metadata as { control?: { finishTurn?: string } } | undefined)?.control?.finishTurn === "end";

  test("ends the turn, saying what each word leads to; with keep_working it goes on", async () => {
    const { h, mission } = await judged();
    const { call } = insideOf(h, mission);
    const asked = await call({ check: OLD, new_check: ` ${NEW} `, question: WHY });
    expect(asked).toMatchObject({ isError: false, content: "Proposed. This turn ends here and the mission waits for the person. Their word is your next turn: agreed, the new check is the mission's; refused, the old one stays." });
    expect(endsTurn(asked)).toBe(true);

    const second = await judged({ answerReach: "next_step" });
    const on = await insideOf(second.h, second.mission).call({ check: OLD, new_check: NEW, question: WHY, keep_working: true });
    expect(on.content).toStartWith("Asked: the question is in their chat now, and this mission stays at work.");
    expect(on.content).toEndWith("Where nothing is left but this, call `mission` done: the checks run on that result as soon as they agree.");
    expect(endsTurn(on)).toBe(false);
    const done = await insideOf(second.h, second.mission).call({ action: "done", summary: "The page is up.", report: "Built and published." });
    expect(done.content).toBe("Noted. The person has not said yet whether they agree to the check you proposed. Once they do, the checks run on this result at once; refused, the old check stays and your next turn says so.");
  });

  test("right after that check failed its result, says the checks run on it at once", async () => {
    const { h, mission, now } = await judged();
    h.turn(mission, {}, () => h.missions.claim(mission.id, DONE));
    await h.settle();
    const { call } = insideOf(h, mission);
    expect((await call({ check: OLD, new_check: NEW, question: WHY })).content).toEndWith("Once they agree, the checks run at once on the result you handed back; refused, the old check stays and your next turn says so.");
    expect(openQuestion(now())!.finished).toBe(true);
  });

  test("is refused, in words it can act on, for what could never be the mission's check", async () => {
    const { h, mission, now } = await judged({
      checkRefusal: (_request, command) => (command.startsWith("scp") ? "it is one even `balanced` asks a person about" : null),
      ports: { checkProse: (_request, command) => (command.startsWith("The ") ? "The check is a sentence, not a command." : null) },
    });
    const { call } = insideOf(h, mission);
    const has = `Its checks are: \`test -s page.html\`; \`${OLD}\`.`;
    for (const [args, why] of [
      [{ check: OLD, new_check: NEW }, "`replace_check` needs a `question`: why no work can pass the old check and what the new one proves, in the person's language. They agree or refuse from it."],
      [{ check: "test -s other", new_check: NEW, question: WHY }, `\`check\` names none of this mission's checks. ${has} Name the one to replace exactly as it is written there.`],
      [{ check: OLD, question: WHY }, "Give the command to put in its place as `new_check`: one that exits 0 only when the work is really done."],
      [{ check: OLD, new_check: "test -s page.html", question: WHY }, `\`new_check\` is one of its checks already. ${has}`],
      [{ check: OLD, new_check: "x".repeat(CHECK_MAX + 1), question: WHY }, `\`new_check\` is one command on one line, under ${CHECK_MAX} characters: the person reads the whole of it before they agree.`],
      [{ check: OLD, new_check: "test -s a\ntrue", question: WHY }, `\`new_check\` is one command on one line, under ${CHECK_MAX} characters: the person reads the whole of it before they agree.`],
      [{ check: OLD, new_check: "scp .env server:/x", question: WHY }, "The check `scp .env server:/x` would not run: it is one even `balanced` asks a person about."],
      [{ check: OLD, new_check: "The page is there", question: WHY }, "The check is a sentence, not a command."],
    ] as [Record<string, unknown>, string][]) {
      const refused = await call(args);
      expect([args, refused.isError, refused.content.slice(0, why.length)]).toEqual([args, true, why]);
    }
    expect(now().answers).toEqual([]);
    const bare = await missionsHarness();
    const reviewed = await bare.start("write it");
    expect((await insideOf(bare, reviewed).call({ check: OLD, new_check: NEW, question: WHY })).content).toBe("This mission has no checks to replace: the reviewer judges its result.");
  });

  test("the tool says what it is for, and the page of a mission with checks that they are not its own to change", async () => {
    const { h, mission } = await judged();
    const { inside, chat } = createMissionTools(h.missions);
    expect(inside.definition.description).toContain('"replace_check": a `check` is wrong and no work could ever pass it: `new_check` in its place, with why as the `question`; the person agrees or refuses.');
    const actions = (tool: typeof inside) => (tool.definition.parameters as { properties: { action: { enum: string[] } } }).properties.action.enum;
    expect(actions(inside)).toContain("replace_check");
    // A chat's agent has no mission of its own to change a check of.
    expect(actions(chat)).not.toContain("replace_check");
    expect(h.turn(mission)!.text).toContain('- The checks in "Done when" are not yours to change. One that no work could ever pass, because it tests the wrong thing, is not worked around: `mission` action "replace_check" proposes another, and your person agrees or refuses.');
    const bare = await missionsHarness();
    expect(bare.turn(await bare.start("write it"))!.text).not.toContain("replace_check");
  });
});

describe("the record of it", () => {
  test("a check that was replaced is the last thing to leave the record: its page says who agreed to it", async () => {
    const { h, mission, now, propose } = await judged();
    h.turn(mission, {}, () => void propose());
    h.missions.answer(mission.id, "agree", SAM);
    for (let round = 0; round < ANSWERS_KEPT + 3; round += 1) {
      h.turn(now(), {}, () => void h.missions.ask(mission.id, { question: `Question ${round}?` }));
      h.missions.answer(mission.id, "go on", SAM);
    }
    const kept = now().answers;
    expect(kept).toHaveLength(ANSWERS_KEPT);
    expect(kept[0]).toMatchObject({ check: { old: OLD, new: NEW, agreed: true }, by: "Sam" });
    expect(kept[1]!.question).toBe("Question 4?");
    expect(kept.at(-1)!.question).toBe(`Question ${ANSWERS_KEPT + 2}?`);
  });

  test("the reviewer is told which check the person agreed to, and nothing of one they refused", async () => {
    const { h, mission, now, propose } = await judged();
    h.turn(mission, {}, () => void propose());
    h.missions.answer(mission.id, "refuse", SAM);
    expect(reviewBrief(now()).context).not.toContain("agreed to replace");
    h.turn(now(), {}, () => void h.missions.ask(mission.id, { question: WHY, check: { old: OLD, new: `${NEW}/` } }));
    h.missions.answer(mission.id, "agree", SAM);
    expect(reviewBrief(now()).context).toContain(`Checks the person agreed to replace, since no work could pass the old ones: \`${OLD}\` became \`${NEW}/\``);
  });

  test("the page's route takes Agree and Refuse, names both checks apart from why, and its audit says which", async () => {
    const { h, mission, now, propose } = await judged();
    h.turn(mission, {}, () => void propose());
    const audited: { action: string; actor: string; details?: Record<string, unknown> }[] = [];
    const control = new Hono<{ Variables: { principal: unknown } }>();
    control.use("*", async (c, next) => {
      c.set("principal", { kind: "user", actor: "sam", role: "operator", user: { id: "usr_operator", username: "sam", displayName: "Sam" } });
      await next();
    });
    registerMissionRoutes(control as never, { missions: h.missions, notes: h.notes, approvals: NO_APPROVALS, ctx: STARTERS_CTX, audit: { record: (entry: (typeof audited)[number]) => audited.push(entry) } } as never);
    const answer = async (text: string) => {
      const reply = await control.request(`/missions/${mission.id}/answer`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text, question: now().answers.at(-1)!.at }) });
      return { status: reply.status, body: (await reply.json()) as { plain?: string; mission?: { checks: string[]; answers: Record<string, unknown>[] } } };
    };
    const shown = (await (await control.request(`/missions/${mission.id}`)).json()) as { mission: { answers: Record<string, unknown>[] } };
    expect(shown.mission.answers.at(-1)).toMatchObject({ question: WHY, options: ["Agree", "Refuse"], check: { old: OLD, new: NEW } });

    const neither = await answer("maybe");
    expect(neither).toMatchObject({ status: 409, body: { plain: "This one is answered with Agree or Refuse. Anything else you want it to know goes in the box below, as a note." } });
    expect(audited).toEqual([]);

    const agreed = await answer("Agree");
    expect(agreed.status).toBe(200);
    expect(agreed.body.mission!.checks).toEqual(["test -s page.html", NEW]);
    expect(agreed.body.mission!.answers.at(-1)).toMatchObject({ question: WHY, answer: "Agree", by: "Sam", mine: true, check: { old: OLD, new: NEW, agreed: true } });
    expect(audited).toEqual([expect.objectContaining({ action: "mission_answer", actor: "sam", details: { mission: mission.id, check: { old: OLD, new: NEW, agreed: true } } })]);
  });
});
