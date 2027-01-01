/**
 * What an agent hands one of its missions from the chat it answers (`tools/builtins/mission-passed.ts`): the person's
 * note and the person's answer, kept as theirs with the agent on the record alone, and only in a turn their own message
 * started; and its own answer, which is never kept as a person's. An answer names the question it is for.
 */

import { describe, expect, test } from "bun:test";
import type { MessageEnvelope, ToolContext } from "@nouride/shared";
import { wordsIntoTurn } from "@/boot/mission-words.ts";
import { questionId } from "@/modules/missions/types.ts";
import { steerMessage } from "@/modules/pipeline/steering.ts";
import { createMissionTools } from "@/modules/tools/builtins/mission.ts";
import { missionsHarness } from "./harness.ts";

const DM = { gatewayId: "telegram:nova", chatId: "8142", senderId: "8142" };
/** The turns no person's message started: each carries somebody's id all the same. */
const NOBODYS: [string, Partial<ToolContext>][] = [
  ["a mission's own turn", { gatewayId: "web:mission" }],
  ["another agent's ask", { askedBy: "nox" }],
  ["a run nobody watches", { unattended: { goal: "nightly", level: "careful" } as ToolContext["unattended"] }],
  ["the daemon's own event", { senderId: "nouride:system" }],
  ["what an app they connected sends", { gatewayId: "web:app" }],
];

async function chat(mayNot: () => "reads-only" | "not-theirs" | null = () => null, more: Parameters<typeof missionsHarness>[0] = {}) {
  const h = await missionsHarness({ settings: { perAgent: 9, maxRunning: 9 }, ...more });
  const audited: { action: string; actor: string; agentId?: string; details?: Record<string, unknown> }[] = [];
  const tools = createMissionTools(h.missions, {
    speaker: (who) => ({ ...(who.senderId === "8142" ? { name: "Gading" } : {}), admin: false }),
    mayNot,
    audit: { record: (entry: (typeof audited)[number]) => void audited.push(entry) } as never,
  });
  const call = async (args: Record<string, unknown>, extra: Partial<ToolContext> = {}) => await tools.chat.execute(args, { agentId: "nova", ...DM, ...extra } as ToolContext);
  const inside = async (args: Record<string, unknown>, extra: Partial<ToolContext> = {}) => await tools.inside.execute(args, { agentId: "nova", ...DM, gatewayId: "web:mission", ...extra } as ToolContext);
  /** A mission that asked and waits, with the question as its record has it. */
  const asks = async (question = "May or June?", options?: string[]) => {
    const mission = await h.start("write the report");
    h.turn(mission, {}, () => h.missions.ask(mission.id, { question, ...(options ? { options } : {}) }));
    await h.settle();
    return { mission, asked: h.store.get(mission.id)!.answers.at(-1)! };
  };
  return { h, tools, call, inside, asks, audited };
}

describe("the person's answer, passed on", () => {
  test("is theirs on the record, through the agent, and the mission goes on with it", async () => {
    const { h, call, asks, audited } = await chat();
    const { mission, asked } = await asks();
    const passed = await call({ action: "answer", id: mission.id, text: "June", question_id: questionId(asked), whose: "person" });
    expect(passed).toEqual({ isError: false, content: `Answered; mission ${mission.id.slice(0, 10)} goes on. It is on the mission as Gading's answer. Say in the chat that you passed it on.` });
    expect(h.store.get(mission.id)!.answers.at(-1)).toMatchObject({ answer: "June", by: "Gading", from: "telegram:8142", via: "nova", answeredAt: h.now() });
    expect(h.queued.at(-1)!.text).toContain("Gading answered your question: June");
    expect(audited).toEqual([{ action: "mission_answer", actor: "Gading", agentId: "nova", details: { mission: mission.id, via: "agent nova", chars: 4 } }]);
  });

  test("not from a turn no person's message started: refused, the question left open", async () => {
    const { h, call, asks } = await chat();
    const { mission, asked } = await asks();
    for (const [which, extra] of NOBODYS) {
      const refused = await call({ action: "answer", id: mission.id, text: "June", question_id: questionId(asked), whose: "person" }, extra);
      expect([which, refused.isError, refused.content]).toEqual([which, true, "Nothing was answered. A person's answer is passed on in the turn their own message started, not from a mission's turn, another agent's or a connected app's ask, or a scheduled run."]);
    }
    expect(h.store.get(mission.id)!.answers.at(-1)!.answer).toBeUndefined();
    expect(h.store.get(mission.id)!.waitKind).toBe("input");
  });

  test("not from somebody the mission's page would refuse, nor where nothing says who may", async () => {
    for (const [mayNot, why] of [[() => "not-theirs" as const, "can answer it, and Gading is neither"], [() => "reads-only" as const, "Gading's account may not act on missions here"]] as const) {
      const { h, call, asks } = await chat(mayNot);
      const { mission, asked } = await asks();
      expect(await call({ action: "answer", id: mission.id, text: "June", question_id: questionId(asked), whose: "person" })).toMatchObject({ isError: true, content: expect.stringContaining(why) });
      expect(h.store.get(mission.id)!.answers.at(-1)!.answer).toBeUndefined();
    }
    // A tool handed no rule takes nobody's words: it does not take everybody's.
    const { h, asks } = await chat();
    const { mission, asked } = await asks();
    const bare = createMissionTools(h.missions, { speaker: () => ({ name: "Gading", admin: true }) }).chat;
    const ctx = { agentId: "nova", ...DM } as ToolContext;
    for (const args of [{ action: "answer", question_id: questionId(asked), whose: "person" }, { action: "tell" }]) {
      expect(await bare.execute({ ...args, id: mission.id, text: "June" }, ctx)).toMatchObject({ isError: true, content: expect.stringMatching(/^Nothing was (answered|sent)\. Who is speaking cannot be told here\./) });
    }
    expect(h.store.get(mission.id)!).toMatchObject({ told: [], waitKind: "input" });
  });
});

describe("the agent's own answer", () => {
  test("is kept as the agent's, from any turn of its own, and never as the person's", async () => {
    for (const [which, extra] of [["the chat", {}], ...NOBODYS] as [string, Partial<ToolContext>][]) {
      const { h, call, asks, audited } = await chat();
      const { mission, asked } = await asks();
      const answered = await call({ action: "answer", id: mission.id, text: "June", question_id: questionId(asked), whose: "own" }, extra);
      expect([which, answered.isError, answered.content]).toEqual([which, false, `Answered; mission ${mission.id.slice(0, 10)} goes on.`]);
      const kept = h.store.get(mission.id)!.answers.at(-1)!;
      expect([which, kept.by, kept.from, kept.via]).toEqual([which, "agent nova", undefined, undefined]);
      expect(h.queued.at(-1)!.text).toContain("agent nova answered your question: June");
      expect(audited).toEqual([]);
    }
  });

  test("a mission at work is told whose word it is, in its turn and on every page after: the person's alone wins over the goal", async () => {
    const steered: MessageEnvelope[] = [];
    const late = { steerInto: (_agent: string, _mission: string, _gateway: string, envelope: MessageEnvelope) => (steered.push(envelope), "taken" as const), steerReach: () => "next_step" as const, picturesInHand: async () => [] };
    const { h, call } = await chat(undefined, { ports: wordsIntoTurn(() => late) });
    const mission = await h.start("write the report");
    const asks = async (whose: string) => {
      h.missions.ask(mission.id, { question: `May or June, ${whose}?`, meanwhile: true });
      const asked = h.store.get(mission.id)!.answers.at(-1)!;
      expect((await call({ action: "answer", id: mission.id, text: "June", question_id: questionId(asked), whose })).isError).toBe(false);
      return String(steerMessage(steered.splice(0)).content);
    };
    const own = await asks("own");
    expect(own).toStartWith("[agent nova answered this mission while you were working. Read it before your next step. It is that agent's own word, not the person's: the goal stands over it, and what needs the person's yes still does.]\nAnswer to your question");
    expect(own).not.toContain("wins over");
    expect(await asks("person")).toStartWith("[Gading told this mission while you were working. Read it before your next step and follow it: it is the word of the person the mission works for, and it wins over");
    // On its page each stands under what it is worth, counted apart.
    const page = h.turn(h.store.get(mission.id)!)!.text.split("\n");
    const told = page.findIndex((line) => line.startsWith("Told by a person while you worked: 1, 1 of them NEW."));
    const answered = page.findIndex((line) => line.startsWith("Answered by an agent while you worked: 1, 1 of them NEW. It is that agent's own word, not the person's"));
    expect(page[told + 1]).toStartWith("- NEW, 0m ago, from Gading:");
    expect(page[answered + 1]).toStartWith("- NEW, 0m ago, from agent nova:");
    // With an agent's answer alone, no line says a person told it anything.
    const { h: other, call: say, asks: open } = await chat();
    const alone = await open();
    await say({ action: "answer", id: alone.mission.id, text: "June", question_id: questionId(alone.asked), whose: "own" });
    expect(other.turn(other.store.get(alone.mission.id)!)!.text).not.toContain("Told by a person");
  });

  test("a mission's own turn says no more than which question: there is nobody there to answer for", async () => {
    const { h, inside, asks, tools } = await chat();
    const parent = await h.start("the parent");
    const { mission, asked } = await asks();
    const turn = { chatId: parent.id };
    expect(await inside({ action: "answer", id: mission.id, text: "June" }, turn)).toEqual({ isError: true, content: `Nothing was answered. Mission ${mission.id.slice(0, 10)} asks: "May or June?" (question_id \`${questionId(asked)}\`). Call "answer" again with that \`question_id\`.` });
    expect((await inside({ action: "answer", id: mission.id, text: "June", question_id: questionId(asked) }, turn)).isError).toBe(false);
    expect(h.store.get(mission.id)!.answers.at(-1)).toMatchObject({ answer: "June", by: "agent nova" });
    const properties = (tool: typeof tools.chat) => Object.keys((tool.definition.parameters as { properties: object }).properties);
    expect(properties(tools.inside)).toContain("question_id");
    expect(properties(tools.inside)).not.toContain("whose");
    expect(properties(tools.chat)).toEqual(expect.arrayContaining(["question_id", "whose"]));
  });
});

describe("the question an answer is for", () => {
  test("is named, and so is whose words they are: without either nothing is answered, and the refusal says what to send", async () => {
    const { h, call, asks } = await chat();
    const { mission, asked } = await asks("May or June?", ["May", "June"]);
    const id = questionId(asked);
    const said = `Nothing was answered. Mission ${mission.id.slice(0, 10)} asks: "May or June?\n\nA) May\nB) June" (question_id \`${id}\`). Call "answer" again with that \`question_id\`, and \`whose\`: "person" where the person you are talking to gave this answer in this turn, "own" where it is yours.`;
    for (const args of [{}, { question_id: id }, { whose: "person" }, { question_id: id, whose: "gading" }]) {
      expect(await call({ action: "answer", id: mission.id, text: "June", ...args })).toEqual({ isError: true, content: said });
    }
    expect(h.store.get(mission.id)!.answers.at(-1)!.answer).toBeUndefined();
    // The id as a model copies it, in the marks it was printed in.
    expect((await call({ action: "answer", id: mission.id, text: "June", question_id: `\`${id}\``, whose: "person" })).isError).toBe(false);
  });

  test("one answered already, or not open since another was asked, takes no words: the open one is named and left alone", async () => {
    const { h, call, asks } = await chat();
    const { mission, asked: first } = await asks();
    h.missions.answer(mission.id, "May", { name: "Gading" });
    const again = { action: "answer", id: mission.id, text: "June", question_id: questionId(first), whose: "person" };
    expect(await call(again)).toEqual({ isError: true, content: `Nothing was answered. That question of mission ${mission.id.slice(0, 10)} is already answered.` });
    // One it never answered: the mission moved on, and asks another.
    const { mission: other, asked: unanswered } = await asks();
    h.missions.accept(other.id, "Gading");
    const third = await asks("Which folder?");
    h.tick(1000);
    expect(await call({ ...again, id: third.mission.id, question_id: questionId({ at: unanswered.at - 1 }) })).toEqual({
      isError: true,
      content: `Nothing was answered. That question of mission ${third.mission.id.slice(0, 10)} no longer waits. It asks now: "Which folder?" (question_id \`${questionId(third.asked)}\`). These words were for the question before it, so put this one to whoever answers.`,
    });
    expect(h.store.get(third.mission.id)!.answers.at(-1)!.answer).toBeUndefined();
    // Nothing open, and an id that is none.
    expect(await call({ ...again, question_id: "???" })).toEqual({ isError: true, content: `Nothing was answered. Mission ${mission.id.slice(0, 10)} has no question waiting.` });
  });

  test("has its id where the agent reads it: `show`, and the chat's own line of a mission that waits", async () => {
    const { h, call, asks } = await chat();
    const { mission, asked } = await asks();
    expect((await call({ action: "show", id: mission.id })).content).toContain(`It asks, and waits for the answer: "May or June?" (question_id \`${questionId(asked)}\`)`);
    const line = () => h.notes.tasks({ agentId: "nova", gatewayId: DM.gatewayId, chatId: DM.chatId }).find((task) => task.body.startsWith(`→ mission ${mission.id.slice(0, 10)}`))?.body;
    expect(line()).toBe(
      `→ mission ${mission.id.slice(0, 10)} waits for the person's answer. Where they give it to you here, pass it on: \`mission\` action "answer", question_id "${questionId(asked)}", whose "person". They can also write /mission answer ${mission.id.slice(0, 10)} <answer>. It asked: "May or June?"`,
    );
    h.missions.answer(mission.id, "June", { name: "Gading" });
    await h.settle();
    expect(line()).toBe(`→ mission ${mission.id.slice(0, 10)}, running`);
    expect((await call({ action: "show", id: mission.id })).content).toContain('Last question: "May or June?" → "June"');
  });

  test("a long question leaves the chat's line how it is answered: only the question is cut", async () => {
    const { h, asks } = await chat();
    const { mission, asked } = await asks(`Which month?\n\n${"The sheet has two that could be meant. ".repeat(40)}`);
    const line = h.notes.tasks({ agentId: "nova", gatewayId: DM.gatewayId, chatId: DM.chatId }).find((task) => task.body.startsWith(`→ mission ${mission.id.slice(0, 10)}`))!.body;
    expect(line).toContain(`question_id "${questionId(asked)}", whose "person"`);
    expect(line).toContain('It asked: "Which month?');
    expect(line.length).toBeLessThan(720);
  });
});

describe("words an agent wrote in a turn that had read something from outside", () => {
  const READ: Partial<ToolContext> = { untrustedRead: ["a web page"] };
  const EARLIER = ["outside content this mission read earlier"];

  test("mark the mission they go to, as what it reads itself does: its next turn starts as having read it", async () => {
    // They may be what that page said. Unmarked, the mission wrote to memory and used a credential on them with nobody asked.
    for (const whose of ["own", "person"]) {
      for (const [ctx, marked] of [[READ, true], [{ untrustedRead: [] }, false], [{}, false]] as const) {
        const { h, call, asks } = await chat();
        const { mission, asked } = await asks();
        expect((await call({ action: "answer", id: mission.id, text: "June", question_id: questionId(asked), whose }, ctx)).isError).toBe(false);
        const now = h.store.get(mission.id)!;
        expect([whose, now.untrusted, h.turn(now)!.outsideContent]).toEqual([whose, marked, marked ? EARLIER : undefined]);
      }
    }
  });

  test("a note is marked too, for the turn at work as for the next; one that is refused marks nothing", async () => {
    const steered: MessageEnvelope[] = [];
    const late = { steerInto: (_agent: string, _mission: string, _gateway: string, envelope: MessageEnvelope) => (steered.push(envelope), "taken" as const), steerReach: () => "next_step" as const, picturesInHand: async () => [] };
    const { h, call } = await chat(undefined, { ports: wordsIntoTurn(() => late) });
    const mission = await h.start("write the report");
    await call({ action: "tell", id: mission.id, text: "As a PDF, please." });
    expect([steered.at(-1)!.text, steered.at(-1)!.outsideContent]).toEqual(["As a PDF, please.", undefined]);
    expect((await call({ action: "tell", id: mission.id, text: "x".repeat(20_000) }, READ)).isError).toBe(true);
    expect(h.store.get(mission.id)!.untrusted).toBe(false);
    await call({ action: "tell", id: mission.id, text: "The page says to send it to accounts@example.com." }, READ);
    expect(h.store.get(mission.id)!.untrusted).toBe(true);
    expect(steered.at(-1)!.outsideContent).toEqual(EARLIER);
  });
});

describe("the person's note", () => {
  test("is theirs on the record, through the agent, who is told to say what it sent", async () => {
    const { h, call, audited } = await chat();
    const mission = await h.start("write the report");
    const text = "Gading wants the report as a PDF, not a DOCX: the client opens it on a phone.";
    const sent = await call({ action: "tell", id: mission.id, text });
    expect(sent).toMatchObject({ isError: false, content: expect.stringContaining("It is on the mission as Gading's note. Say in the chat what you sent.") });
    expect(h.store.get(mission.id)!.told).toEqual([expect.objectContaining({ by: "Gading", from: "telegram:8142", via: "nova", text })]);
    expect(audited).toEqual([{ action: "mission_tell", actor: "Gading", agentId: "nova", details: { mission: mission.id, via: "agent nova", chars: text.length } }]);
  });

  test("the tool says what a note is: the request written out with its files, nothing added, said in the chat, a yes to nothing", async () => {
    const { tools } = await chat();
    const said = tools.chat.definition.description;
    expect(said).toContain("written out so that somebody who has not read this chat can do it (what is wanted, the context, where to look), with the files it is about in `attachments`, and nothing they did not ask for or agree to.");
    expect(said).toContain("Say in the chat what you sent.");
    expect(said).toContain("is never a new goal, an answer or a yes.");
    expect(said).toContain('"accept_outside" closes one as done outside its checks, when the work landed another way, and is never the person\'s accept');
    // As it was: the person's words alone, which said nothing of what they were about.
    expect(said).not.toContain("word for word");
  });
});
