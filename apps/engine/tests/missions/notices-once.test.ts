/**
 * What a mission says in its chat, read once (0.8.7): *started* with its goal whole (0.8.11) and how to stop it, a
 * question never clipped unsaid, a button for each option the agent names (0.8.22), and one progress message rewritten
 * where the chat can edit.
 */

import { describe, expect, test } from "bun:test";
import type { ButtonPress, ToolContext } from "@nouride/shared";
import { asksMeanwhileNotice, doneNotice, finishedWaitsNotice, followUpNotice, needsYouNotice, nowWaitsNotice, outsideReason, QUESTION_CHARS, startedNotice } from "@/modules/missions/notices.ts";
import { MISSION_GATEWAY_ID } from "@/modules/missions/gateway.ts";
import { OptionPresses, optionButtons, optionsOf, withOptions } from "@/modules/missions/options.ts";
import { ProgressLines } from "@/modules/missions/progress-line.ts";
import { createMissionTools } from "@/modules/tools/builtins/mission.ts";
import { missionsHarness } from "./harness.ts";

const BASE = { id: "msn_0123456789abcdef0123", title: "The login bug", goal: "Fix the login bug\nThe brief goes on for pages: …", checks: ["bun test", "bun run lint"], reviewOn: true };

describe("started", () => {
  test("the goal whole, then the checks counted, the reviewer, how to stop it — the checks themselves are in /mission show", () => {
    expect(startedNotice(BASE)).toBe("▶ The login bug (msn_012345)\n\nFix the login bug\nThe brief goes on for pages: …\n\n2 checks + reviewer · stop: /mission stop msn_012345");
    expect(startedNotice(BASE)).not.toContain("bun test");
  });

  test("no checks: the reviewer alone; no reviewer: its checks alone, and one check is one", () => {
    expect(startedNotice({ ...BASE, checks: [] })).toEndWith("\n\nreviewer · stop: /mission stop msn_012345");
    expect(startedNotice({ ...BASE, checks: ["x"], reviewOn: false })).toEndWith("\n\n1 check · stop: /mission stop msn_012345");
  });

  test("a goal of 1,900 characters is carried whole (0.8.11): cut to its first line, a person read half of what was asked", () => {
    const goal = `${"Rewrite the parser and keep every test green. ".repeat(40)}\nThen the docs.`;
    expect(goal.length).toBeGreaterThan(1_800);
    const notice = startedNotice({ ...BASE, goal });
    expect(notice).toContain(goal.trim());
    expect(notice).not.toContain("…");
  });
});

describe("each part of a notice is its own paragraph (0.8.11)", () => {
  // In WhatsApp, Nouva's done notice to a person read as one block: "Mission … done", the result and "Branch: …" ran
  // together, each on the next line. An empty line between them keeps them apart.
  const worked = { id: BASE.id, title: "The audit", summary: "Lima dokumen sudah diaudit.", reviewed: true, checks: ["x"], workdir: `/srv/w/missions/${BASE.id}/worktree`, branch: null, reason: null };

  test("done: how it ended, then its result, its branch, and how it is opened again", () => {
    expect(doneNotice(worked, false)).toBe(`✓ The audit (msn_012345) done (checks passed, reviewed).\n\nLima dokumen sudah diaudit.\n\nBranch: mission/${BASE.id}\n\nSomething still missing? /mission continue msn_012345 <what is missing>`);
  });

  test("waiting for the person's yes: what passed, its result, the reviewer's words, its branch, how to accept it", () => {
    expect(needsYouNotice(worked, "accept", "The reviewer: the totals add up.")).toBe(
      `☑ The audit (msn_012345) passed its checks.\n\nLima dokumen sudah diaudit.\n\nThe reviewer: the totals add up.\n\nBranch: mission/${BASE.id}\n\nAccept: /mission accept msn_012345, or /mission continue msn_012345 with what is missing.`,
    );
  });

  test("a question, then how to answer it; started, its goal, then how it is judged and stopped", () => {
    expect(needsYouNotice(worked, "input", "Which sheet?")).toBe("❓ The audit (msn_012345) asks:\n\nWhich sheet?\n\nAnswer: reply to this in your own words, or /mission answer msn_012345 <your answer> · or accept it as it is: /mission accept msn_012345");
    expect(startedNotice({ ...BASE, goal: "Audit KK 1.3a" })).toBe("▶ The login bug (msn_012345)\n\nAudit KK 1.3a\n\n2 checks + reviewer · stop: /mission stop msn_012345");
  });
});

describe("what the daemon says and what somebody wrote are paragraphs of their own", () => {
  // Seen in the owner's chat: "… has done what it could without your answer, and waits for it now: Satu check di
  // mission ini …" ran the daemon's sentence into the agent's question, and a mission closed as done outside its
  // checks carried the whole note of where in the brackets of its first line.
  const one = { id: BASE.id, title: "The audit", checks: ["x"], workdir: "/w", branch: null, summary: "Lima dokumen sudah diaudit.", reviewed: false, reason: null };
  const how = "\n\nAnswer: reply to this in your own words, or /mission answer msn_012345 <your answer>";

  test("a question, in each of the notices that carry one", () => {
    expect(asksMeanwhileNotice(one, "Mermaid?")).toBe(`❓ The audit (msn_012345) asks, and works on meanwhile:\n\nMermaid?${how}`);
    expect(nowWaitsNotice(one, { question: "Mermaid?" })).toBe(`⏸ The audit (msn_012345) has done what it could without your answer, and waits for it now:\n\nMermaid?${how} · or accept it as it is: /mission accept msn_012345`);
    expect(finishedWaitsNotice(one, { question: "Mermaid?" })).toBe(`⏸ The audit (msn_012345) has finished everything else, and waits for your answer before it says it is done:\n\nMermaid?${how} · or accept it as it is: /mission accept msn_012345`);
    expect(followUpNotice(one, "Mermaid?", "your answer")).toBe("⏰ The audit (msn_012345) is still waiting for you:\n\nMermaid?");
    // With nothing of anybody's to quote, one sentence.
    expect(followUpNotice(one, null, "you to accept its result")).toBe("⏰ The audit (msn_012345) is still waiting for you to accept its result.");
    expect(followUpNotice(one, "  ", "your answer")).toBe("⏰ The audit (msn_012345) is still waiting for your answer.");
  });

  test("why it is stuck or held up, and what to send next", () => {
    expect(needsYouNotice(one, "stuck", "the build fails the same way")).toBe("⚠ The audit (msn_012345) is stuck:\n\nthe build fails the same way\n\n/mission continue msn_012345 to try again, /mission accept msn_012345 to accept it as it is, /mission stop msn_012345 to end it.");
    expect(needsYouNotice(one, "retry", "usage limit reached")).toStartWith("⏳ The audit (msn_012345) is held up because its model could not answer:\n\nusage limit reached\n\nIt tries again by itself,");
    expect(needsYouNotice(one, "limit", "its time limit (8h of work)")).toBe("⏸ The audit (msn_012345) reached its time limit (8h of work), and waits.\n\n/mission continue msn_012345 lets it go on, /mission accept msn_012345 accepts it as it is, /mission stop msn_012345 ends it.");
    expect(needsYouNotice(one, "unknown_outcome", "exec: git push")).toBe("⚠ The audit (msn_012345) was cut off by a restart in the middle of exec: git push, and whether it ran is unknown.\n\nCheck, then /mission continue msn_012345 or /mission stop msn_012345.");
  });

  test("done outside its checks: who closed it in the first line, the note of where under it, then its result", () => {
    const reason = outsideReason("agent nix", "Work landed: core 0d02136b, CI green. Five of six checks pass.");
    expect(reason).toBe("accepted by agent nix, done outside its checks: Work landed: core 0d02136b, CI green. Five of six checks pass.");
    expect(doneNotice({ ...one, reason }, true)).toStartWith("✓ The audit (msn_012345) done (accepted by agent nix, done outside its checks).\n\nWork landed: core 0d02136b, CI green. Five of six checks pass.\n\nLima dokumen sudah diaudit.\n\n");
    // Any other reason stays whole in its brackets.
    expect(doneNotice({ ...one, reason: "accepted by Sam, who wrote: fine as it is" }, true)).toStartWith("✓ The audit (msn_012345) done (accepted by Sam, who wrote: fine as it is).");
    expect(doneNotice({ ...one, reason: "accepted by Gading as it stood, without its checks passing" }, true)).toStartWith("✓ The audit (msn_012345) done (accepted by Gading as it stood, without its checks passing).\n\nLima dokumen sudah diaudit.\n\n");
  });
});

describe("a question is never clipped unsaid", () => {
  const where = { id: BASE.id, title: "The audit", checks: [], workdir: "/w", branch: null, summary: null };

  test("a long question is carried whole, its options at the end included", () => {
    const question = `${"Context. ".repeat(150)}\nA) keep it\nB) drop it`;
    const notice = needsYouNotice(where, "input", question);
    expect(notice).toContain("A) keep it\nB) drop it");
    expect(notice).not.toContain("…");
  });

  test("past what one notice carries, it says where the rest is", () => {
    const notice = needsYouNotice(where, "input", "x".repeat(QUESTION_CHARS + 50));
    expect(notice).toContain("(The question goes on: /mission show msn_012345 has all of it)");
  });
});

describe("options the agent names", () => {
  test("listed under the question, lettered as their buttons are; an open question as it was asked", () => {
    expect(withOptions("Which way?", ["merge now", "wait for Nox", "drop it"])).toBe("Which way?\n\nA) merge now\nB) wait for Nox\nC) drop it");
    expect(withOptions("What should the file be called?", [])).toBe("What should the file be called?");
    expect(optionsOf({ options: ["yes", "no"] })).toEqual([{ key: "A", text: "yes" }, { key: "B", text: "no" }]);
    expect(optionsOf({})).toEqual([]);
  });

  test("steps numbered in a question are not options: they go without buttons (live, 2026-11-07)", async () => {
    // Nix's question to its person, as it was asked: four numbered steps to follow, then the question itself. Each step
    // went out as a button above it, and a tap would have answered "on the charger or not?" with a step.
    const nix = [
      "Iya, nanti aja pas lu udah di rumah. Langkahnya tetap sama:",
      "1. Buka kunci HP, biarin layarnya nyala.",
      "2. Dialog Play Protect: pilih tetap instal.",
      '3. App Nouride kebuka sendiri: izinkan notifikasi dan "abaikan optimasi baterai" kalau ditanya.',
      "4. Kunci lagi HP-nya dan biarin 8 jam, paling pas semalaman.",
      "",
      "Pertanyaannya: selama tes 8 jam, HP-nya mau dicolok charger atau nggak?",
    ].join("\n");
    const h = await missionsHarness();
    const mission = await h.start();
    h.turn(mission, {}, () => h.missions.ask(mission.id, { question: nix }));
    expect(h.told.at(-1)!.text).toContain("1. Buka kunci HP, biarin layarnya nyala.");
    expect(h.told.at(-1)!.buttons).toBeUndefined();
    // Lettered lines in the words are no different: what the agent offers to pick from, it names.
    h.missions.answer(mission.id, "nggak", { name: "Gading" });
    h.tick(60_000);
    h.turn(mission, {}, () => h.missions.ask(mission.id, { question: "Which way?\nA) merge now\nB) wait for Nox" }));
    expect(h.told.at(-1)!.buttons).toBeUndefined();
  });

  test("buttons carry the mission, the question and the letter, within Telegram's 64 bytes", () => {
    const askedAt = Date.UTC(2099, 11, 31);
    const buttons = optionButtons(BASE.id, optionsOf({ options: ["merge now", "a very long option text that goes on and on past the label"] }), { at: askedAt });
    const stamp = askedAt.toString(36);
    expect(buttons.map((button) => button.data)).toEqual([`mission:answer:${BASE.id}:${stamp}:A`, `mission:answer:${BASE.id}:${stamp}:B`]);
    for (const button of buttons) expect(new TextEncoder().encode(button.data).length).toBeLessThanOrEqual(64);
    expect(buttons[1]!.label.length).toBeLessThanOrEqual(40);
  });
});

describe("the mission tool's options", () => {
  async function asking() {
    const h = await missionsHarness();
    const mission = await h.start();
    const { inside } = createMissionTools(h.missions);
    const ctx = { agentId: mission.agentId, gatewayId: MISSION_GATEWAY_ID, chatId: mission.id, senderId: "mission" } as ToolContext;
    return { h, mission, ask: (args: Record<string, unknown>) => inside.execute({ action: "ask", ...args }, ctx) };
  }

  test("2 to 6 answers to pick from: kept beside the question, listed under it, a button each", async () => {
    const { h, mission, ask } = await asking();
    h.turn(mission, {}, () => void ask({ question: "Selama tes 8 jam, HP-nya dicolok charger atau nggak?", options: ["Dicolok charger", " Tanpa charger "] }));
    const asked = h.store.get(mission.id)!.answers.at(-1)!;
    expect(asked.options).toEqual(["Dicolok charger", "Tanpa charger"]);
    expect(asked.question).toBe("Selama tes 8 jam, HP-nya dicolok charger atau nggak?\n\nA) Dicolok charger\nB) Tanpa charger");
    expect(h.told.at(-1)!.text).toContain("A) Dicolok charger\nB) Tanpa charger");
    expect(h.told.at(-1)!.buttons!.map((button) => button.label)).toEqual(["A: Dicolok charger", "B: Tanpa charger"]);
  });

  test("refused when they are not a pick: one, more than six, or not text; an empty list is an open question", async () => {
    for (const options of [["only"], ["a", "b", "c", "d", "e", "f", "g"], ["a", 2], ["a", " "], "a, b"]) {
      const { ask } = await asking();
      const answer = await ask({ question: "Which?", options });
      expect(answer.isError).toBe(true);
      expect(answer.content).toContain("`options` are 2 to 6 answers to pick from");
    }
    const { h, mission, ask } = await asking();
    h.turn(mission, {}, () => void ask({ question: "What should it be called?", options: [] }));
    expect(h.store.get(mission.id)!.answers.at(-1)).toMatchObject({ question: "What should it be called?" });
    expect(h.store.get(mission.id)!.answers.at(-1)!.options).toBeUndefined();
    expect(h.told.at(-1)!.buttons).toBeUndefined();
  });

  test("the words the agent reads: a pick's answers go in options, and steps never do", async () => {
    const { inside } = createMissionTools((await missionsHarness()).missions);
    const options = (inside.definition.parameters as { properties: Record<string, { description: string }> }).properties.options!.description;
    expect(options).toContain("2 to 6, each a few words");
    expect(options).toContain("do not write them in it too");
    expect(options).toContain("Steps for the person to follow, or any list to read, stay in the question and are never options.");
    expect(inside.definition.description).toContain('"ask": one `question` for the person, with `options` when the answer is a pick');
  });
});

describe("answering by a button", () => {
  const press = (over: Partial<ButtonPress>): ButtonPress => ({ gatewayId: "telegram:nova", chatId: "8142", chatType: "dm", messageId: "m1", data: "", senderId: "8142", senderName: "Gading", ...over });

  test("the question goes with its buttons; a press answers with the option's words, and the mission goes on", async () => {
    const h = await missionsHarness();
    const presses = new OptionPresses({ missions: h.missions, isAdmin: () => false });
    const mission = await h.start();
    h.turn(mission, {}, () => h.missions.ask(mission.id, { question: "Which?", options: ["merge now", "wait for Nox"] }));
    const sent = h.told.at(-1)!.buttons!.map((button) => button.data);
    const stamp = h.store.get(mission.id)!.answers.at(-1)!.at.toString(36);
    expect(sent).toEqual([`mission:answer:${mission.id}:${stamp}:A`, `mission:answer:${mission.id}:${stamp}:B`]);
    const answer = await presses.press(press({ data: sent[1]! }));
    expect(answer.notice).toBe("Answered B.");
    expect(h.store.get(mission.id)!.status).toBe("running");
    expect(h.queued.at(-1)!.text).toContain("Gading answered your question: B) wait for Nox");
    // A second press finds it answered.
    expect((await presses.press(press({ data: sent[0]! }))).notice).toBe("That question is already answered.");
  });

  test("a button drawn before 0.8.22 from a numbered line finds no option, and says to answer in words", async () => {
    const h = await missionsHarness();
    const presses = new OptionPresses({ missions: h.missions, isAdmin: () => false });
    const mission = await h.start();
    h.turn(mission, {}, () => h.missions.ask(mission.id, { question: "Which colour?\n1. red\n2. blue" }));
    const stamp = h.store.get(mission.id)!.answers.at(-1)!.at.toString(36);
    const pressed = await presses.press(press({ data: `mission:answer:${mission.id}:${stamp}:2` }));
    expect(pressed).toEqual({ notice: "That option is not on its question: answer it in your own words.", settled: `❓ ${mission.title} (${mission.id.slice(0, 10)}): that option is not on its question. Answer it in your own words.` });
    expect(h.store.get(mission.id)).toMatchObject({ status: "waiting", waitKind: "input" });
    expect(h.store.get(mission.id)!.answers.at(-1)!.answer).toBeUndefined();
  });

  test("a button left under an earlier question does not answer the one asked after it", async () => {
    const h = await missionsHarness();
    const presses = new OptionPresses({ missions: h.missions, isAdmin: () => false });
    const mission = await h.start();
    h.turn(mission, {}, () => h.missions.ask(mission.id, { question: "First?", options: ["red", "blue"] }));
    const first = h.told.at(-1)!.buttons!.map((button) => button.data);
    h.missions.answer(mission.id, "blue, typed", { name: "Gading" });
    h.tick(60_000);
    h.turn(mission, {}, () => h.missions.ask(mission.id, { question: "Second?", options: ["delete it", "keep it"] }));
    const pressed = await presses.press(press({ data: first[0]! }));
    expect(pressed).toEqual({ notice: "It has asked another question since: answer that one.", settled: `❓ ${mission.title} (${mission.id.slice(0, 10)}): asked something else since.` });
    expect(h.store.get(mission.id)).toMatchObject({ status: "waiting", waitKind: "input" });
    expect(h.store.get(mission.id)!.answers.at(-1)!.answer).toBeUndefined();
  });

  test("refused from another chat, and in a room from someone who did not start it", async () => {
    const h = await missionsHarness();
    const presses = new OptionPresses({ missions: h.missions, isAdmin: () => false });
    const mission = await h.start();
    h.turn(mission, {}, () => h.missions.ask(mission.id, { question: "Ship it?", options: ["yes", "no"] }));
    const a = h.told.at(-1)!.buttons![0]!.data;
    expect((await presses.press(press({ chatId: "other", senderId: "other", data: a }))).notice).toBe("That mission does not report to this chat.");
    expect((await presses.press(press({ chatType: "group", senderId: "stranger", data: a }))).notice).toContain("Only the person who started");
    expect(h.store.get(mission.id)!.waitKind).toBe("input");
  });

  test("a mission that reports to somebody's account takes the press from their one-to-one, which on Discord has an id of its own", async () => {
    const h = await missionsHarness();
    const presses = new OptionPresses({ missions: h.missions, isAdmin: () => false });
    const mission = await h.start();
    h.turn(mission, {}, () => h.missions.ask(mission.id, { question: "Ship it?", options: ["yes", "no"] }));
    const data = h.told.at(-1)!.buttons![0]!.data;
    expect((await presses.press(press({ chatId: "channel-of-another", senderId: "another", data }))).notice).toBe("That mission does not report to this chat.");
    expect((await presses.press(press({ chatId: `channel-of-${mission.chatId}`, senderId: mission.chatId, data }))).notice).not.toBe("That mission does not report to this chat.");
    expect(h.store.get(mission.id)!.waitKind).not.toBe("input");
  });

  test("a question with no options goes without buttons", async () => {
    const h = await missionsHarness();
    const mission = await h.start();
    h.turn(mission, {}, () => h.missions.ask(mission.id, { question: "What should the file be called?" }));
    expect(h.told.at(-1)!.buttons).toBeUndefined();
  });
});

describe("one progress message", () => {
  function chat(canEdit: boolean) {
    const sends: string[] = [];
    const edits: string[] = [];
    return {
      sends,
      edits,
      lines: new ProgressLines({
        send: async (_to, text) => (sends.push(text), `m${sends.length}`),
        edit: async (_to, id, text) => (canEdit ? (edits.push(`${id}:${text}`), true) : false),
      }),
    };
  }
  const to = { gatewayId: "telegram:nova", chatId: "8142" };

  test("where the chat can edit, the first is sent and the rest rewrite it", async () => {
    const { sends, edits, lines } = chat(true);
    await lines.say("msn_1", to, "1 of 5");
    await lines.say("msn_1", to, "2 of 5");
    await lines.say("msn_1", to, "3 of 5");
    expect(sends).toEqual(["1 of 5"]);
    expect(edits).toEqual(["m1:2 of 5", "m1:3 of 5"]);
  });

  test("where it cannot, each is a new message, as before; and a mission that ended starts over", async () => {
    const { sends, lines } = chat(false);
    await lines.say("msn_1", to, "1 of 5");
    await lines.say("msn_1", to, "2 of 5");
    expect(sends).toEqual(["1 of 5", "2 of 5"]);
    lines.forget("msn_1");
    expect(lines.size).toBe(0);
  });
});
