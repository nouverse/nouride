/**
 * An agent moved to its next account while other sessions of it are at work.
 *
 * Every conversation of an agent is a session of one CLI process, and a process runs on one account. An agent on its
 * first account at a limit, with missions at work beside, was told "goes on with" the next one, and its message went
 * back to the spent account all the same: the process was not started again while anything was at work in it. Each
 * message was refused as many times as the agent had accounts, and failed.
 *
 * Now the agent's turns go to a second process, on its next account, and the first ends what is at work in it. A CLI
 * that has one account at a time waits instead: `account-move-waits.test.ts`.
 */

import { afterEach, describe, expect, test } from "bun:test";
import type { ChatMessage, LoadedAgent, NourideError } from "@nouride/shared";
import { GO_ON } from "@/modules/external-agents/account-moves.ts";
import type { LeftRunningFile } from "@/modules/external-agents/left-running.ts";
import { TELL_WHAT_CAME } from "@/modules/external-agents/moved-sessions.ts";
import type { OwnChat } from "@/modules/external-agents/own-words.ts";
import { withoutReminders } from "@/modules/llm/executor/reminders.ts";
import type { TurnRequest } from "@/modules/llm/executor/types.ts";
import { MISSION_GATEWAY_ID } from "@/modules/missions/gateway.ts";
import { eventually } from "../wait.ts";
import { CLOCK } from "./fixtures/clock.ts";
import { ENDED, NOTE, SAID, SAID_IN_TWO, setup, stopAll } from "./fixtures/two-accounts.ts";

afterEach(stopAll);

describe("an account at its limit, with other sessions of the agent in its CLI", () => {
  test("another session is at work: the refused message goes to the next account, and the one at work is not cut off", async () => {
    const { chat, open, did } = setup();
    const long = chat("1");
    const working = long.send("HOLD:build");
    await eventually(() => long.read().includes("On it."), 4_000, "the long prompt at work");
    const moved = await chat("2").send("push the fix");
    expect(moved.text).toStartWith(NOTE);
    expect(moved.text).toEndWith(`Mira: push the fix\n\n${CLOCK}`);
    // Refused once, and answered on the other account while the long one works on.
    expect(did().filter((line) => line.includes("push the fix"))).toEqual(["tok-first prompt p1s2: push the fix", "tok-second prompt p1s2: push the fix"]);
    open("build");
    expect((await working).text).toBe("On it.Held: build");
  });

  test("a turn holds another session, with no prompt in it: the refused message goes to the next account all the same", async () => {
    const { chat, open, did, service, agent } = setup();
    open("ready");
    expect((await chat("1").send("HOLD:ready")).text).toBe("On it.Held: ready");
    const first = await service.connection(agent);
    const letGo = first.use(first.sessionOf("telegram:coder|1")!);
    expect([first.busy, first.held]).toEqual([false, true]);
    expect((await chat("2").send("push the fix")).text).toStartWith(NOTE);
    expect(did().filter((line) => line.includes("push the fix"))).toEqual(["tok-first prompt p1s2: push the fix", "tok-second prompt p1s2: push the fix"]);
    expect(first.closed).toBeNull();
    letGo();
  });

  test("a command was left running: the refused message goes to the next account, and the command runs to its end", async () => {
    const { chat, open, ran, did } = setup();
    expect((await chat("1").send("LEAVES:download")).text).toBe("Left: download");
    const moved = await chat("2").send("push the fix");
    expect(moved.text).toStartWith(NOTE);
    expect(did().filter((line) => line.includes("push the fix"))).toEqual(["tok-first prompt p1s2: push the fix", "tok-second prompt p1s2: push the fix"]);
    open("download");
    await eventually(() => ran("download"), 4_000, "the command run to its end");
  });

  test("a command left running has ended, and its CLI has not said so yet: the refused message goes to the next account, and what it says still wakes its chat", async () => {
    const { chat, open, ran, quiet, woken } = setup();
    await chat("1").send("LEAVES:download");
    open("download", "quiet");
    await eventually(() => ran("download") && quiet(), 4_000, "the command ended, and nothing at work");
    expect((await chat("2").send("push the fix")).text).toStartWith(NOTE);
    expect(woken).toEqual([]);
    open("download.says");
    await eventually(() => woken.length > 0, 4_000, "the chat woken");
    expect(woken).toEqual(["1"]);
  });

  test("its CLI is still saying what came of one that has ended: the refused message goes to the next account, and all of what it says is told", async () => {
    const { chat, open, opened, did, woken } = setup();
    await chat("1").send("LEAVES:download");
    open("download.says", "reads");
    open("download", "quiet");
    await eventually(() => woken.length > 0, 4_000, "the chat woken for the first of it");
    expect((await chat("2").send("push the fix")).text).toStartWith(NOTE);
    expect(did()).not.toContain("tok-first exited");
    open("download.read");
    await chat("1").woken();
    expect(opened(TELL_WHAT_CAME).map((prompt) => prompt.startsWith(SAID_IN_TWO))).toEqual([true]);
  });

  test("and the turn that is told it starts on the next account, where the one gone on with is near its limit too", async () => {
    const { chat, open, woken, starts } = setup({ env: { FAKE_USE: JSON.stringify({ "tok-second": 0.95 }) }, external: { moveAt: 90, accounts: ["first", "second", "third"] } });
    await chat("1").send("LEAVES:download");
    open("download.says", "reads");
    open("download", "quiet");
    await eventually(() => woken.length > 0, 4_000, "the chat woken for the first of it");
    await chat("2").send("push the fix");
    open("download.read");
    // It sends its CLI a prompt, as any turn does, so it goes where any would: not one that only reads what was said.
    expect((await chat("1").woken()).text).toStartWith("_Account second has used 95% of a limit that starts again in about 60 minutes. Coder goes on with third._\n\n");
    expect(starts()).toEqual(["tok-first", "tok-second", "tok-third"]);
  });

  test("and the turn that is told it is on its own clock still, which each of its steps moves", async () => {
    const { service, chat, open, woken } = setup();
    await chat("1").send("LEAVES:download");
    open("download.says", "reads");
    open("download", "quiet");
    await eventually(() => woken.length > 0, 4_000, "the chat woken for the first of it");
    await chat("2").send("push the fix");
    open("download.read");
    const lent: TurnRequest[] = [];
    const lend = service.lend.bind(service);
    service.lend = (agentId, key, req, deps) => (lent.push(req), lend(agentId, key, req, deps));
    const clock = { deadlineAt: 1_000, stillWorking: () => {} };
    await chat("1").send("(woken)", { ownWords: true, systemEvent: true, clock });
    clock.deadlineAt = 2_000;
    expect(lent.map((req) => req.clock?.deadlineAt)).toEqual([2_000]);
  });

  test("three sessions refused at once: each goes on with the next account, in the one process started for it", async () => {
    const { chat, open, did, audits } = setup();
    const chats = ["1", "2", "3"].map((id) => chat(id));
    const turns = chats.map((one, index) => one.send(`HOLD:gate${index + 1}`));
    for (const one of chats) await eventually(() => one.read().includes("On it."), 4_000, "each prompt at work");
    for (const gate of ["gate1", "gate2", "gate3"]) open(gate, "tok-first");
    const answers = await Promise.all(turns);
    expect(answers.map((answer) => answer.text)).toEqual(["gate1", "gate2", "gate3"].map((gate) => `${NOTE}On it.Held: ${gate}`));
    expect(did().filter((line) => line.endsWith("started"))).toEqual(["tok-first started", "tok-second started"]);
    expect(audits.map((one) => one.action)).toEqual(["cli_account_limited", "cli_account_moved"]);
  });

  test("a refusal that comes once the agent has moved is the account's that refused: the new one is not marked, and that message goes there too", async () => {
    const { service, chat, open, sent, audits } = setup();
    const long = chat("1");
    const working = long.send("HOLD:build");
    await eventually(() => long.read().includes("On it."), 4_000, "the long prompt at work");
    await chat("2").send("push the fix");
    open("build", "tok-first");
    expect((await working).text).toBe(`${NOTE}On it.Held: build`);
    expect(sent("HOLD:build")).toEqual(["tok-first prompt p1s1", "tok-second prompt p1s1"]);
    expect(service.rotation.limitsOf("fake", "first")).toHaveLength(1);
    expect(service.rotation.limitsOf("fake", "second")).toEqual([]);
    // The agent stays where it moved to, and that was one move.
    expect((await chat("2").send("and the tests")).text).not.toContain("Account");
    expect(sent("and the tests")).toEqual(["tok-second prompt p1s2"]);
    expect(audits.map((one) => one.action)).toEqual(["cli_account_limited", "cli_account_moved"]);
  });

  test("a refusal that names no end, its CLI having said the end once: the chat is told that one, said in the prompt or by itself before it", async () => {
    const told = "_Account first reached its limit: for about 2 hours more. Coder goes on with second._\n\n";
    const env = { FAKE_LIMIT_SAID: String(Math.floor(Date.now() / 1000) + 2 * 3_600) };
    expect((await setup({ env }).chat("1").send("hello")).text).toStartWith(told);
    const { chat, open, said } = setup({ env });
    const posts: string[] = [];
    const here = chat("1", posts);
    await here.send("LEAVES:download");
    open("download");
    await eventually(() => said("p1s1"), 4_000, "its CLI refused as it went on by itself");
    expect((await here.send("hello")).text).toStartWith(told);
    // The sentence it was refused with by itself is not sent to the chat as the agent's.
    expect(posts).toEqual([]);
  });

  test("the end of a limit its CLI met in another conversation, a helper's there, is not this one's", async () => {
    const { chat, open, said } = setup({ limited: "", env: { FAKE_LIMIT_SAID: String(Math.floor(Date.now() / 1000) + 2 * 3_600) } });
    await chat("1").send("LEAVES:download");
    open("download.says", "helper last");
    open("download");
    await eventually(() => said("p1s1"), 4_000, "the other conversation's helper refused");
    open("now", "tok-first");
    expect((await chat("2").send("HOLD:now")).text).toBe(`${NOTE}On it.Held: now`);
  });

  test("the next account's CLI does not start: the chat is told the limit that sent it there, and why it goes no further", async () => {
    const { chat, sent } = setup({ broken: "tok-second" });
    const here = chat("2");
    await expect(here.send("push the fix")).rejects.toThrow("Fake CLI");
    expect(here.read()).toEndWith("_Account first reached its limit: it did not say until when._\n\n");
    expect(here.read()).not.toContain("goes on with");
    expect(sent("push the fix")).toHaveLength(1);
  });

  // Seen with Claude Code: a session keeps the prompt that was refused, and all it opened with.
  test("a session that began with the conversation's earlier turns is not told them twice, whether another is at work beside it or not", async () => {
    for (const beside of [false, true]) {
      const { chat, open, opened } = setup();
      const long = chat("1");
      const working = beside ? long.send("HOLD:build") : null;
      if (working) await eventually(() => long.read().includes("On it."), 4_000, "the long prompt at work");
      const history = [{ role: "user", content: "the plan is the second one" }, { role: "assistant", content: "Noted." }];
      await chat("2").send("push the fix", { history } as unknown as Partial<TurnRequest>);
      expect(opened("push the fix").map((prompt) => prompt.includes("the plan is the second one"))).toEqual([true, false]);
      expect((await chat("2").send("HISTORY")).text).toContain("the plan is the second one");
      open("build");
      await working;
    }
  });

  test("two turns at once whose models are free on different accounts each run on theirs, not on the one started for the other", async () => {
    const { service, row, agent } = setup();
    const spent = (model: string) => ({ limits: [{ id: model, label: model, models: [model], windows: [{ usedPercent: 100, minutes: null, resetsAt: Date.now() + 3_600_000 }] }], creditsLeft: false });
    service.rotation.seen(row, "first", spent("big"));
    service.rotation.seen(row, "second", spent("small"));
    const turns = await Promise.all(["big", "small"].map((model) => service.forTurn(agent, {}, model)));
    expect(turns.map((turn) => [turn?.account, turn?.cli.closed])).toEqual([["second", null], ["first", null]]);
  });

  test("every account at its limit: said once, held until the first of them is free, nothing sent there again, and the session at work is not cut off", async () => {
    const ends = Math.floor(Date.now() / 1000) + 7_200;
    const { service, chat, open, sent } = setup({ limited: "tok-first,tok-second", env: { FAKE_LIMIT_RESETS: String(ends) } });
    const long = chat("1");
    const working = long.send("HOLD:build");
    await eventually(() => long.read().includes("On it."), 4_000, "the long prompt at work");
    const failed = (await chat("2").send("push the fix").catch((err: unknown) => err)) as NourideError;
    expect(failed.message).toBe("Every account of Coder is at its limit: first (for about 2 hours more), second (for about 2 hours more).");
    expect(failed.retryAt).toBe(ends * 1000);
    expect(sent("push the fix")).toEqual(["tok-first prompt p1s2", "tok-second prompt p1s2"]);
    const again = (await chat("2").send("and the tests").catch((err: unknown) => err)) as NourideError;
    expect(again.message).toEndWith("second (for about 2 hours more). Nothing was sent.");
    expect(again.retryAt).toBe(ends * 1000);
    expect(sent("and the tests")).toEqual([]);
    expect(service.unavailable("coder")).toBeNull();
    open("build");
    expect((await working).text).toBe("On it.Held: build");
  });
});

describe("the process on the account the agent left", () => {
  test("is stopped once nothing is at work in it: not while a session works, nor while a command it left runs, which goes on to its end", async () => {
    const { chat, open, ran, did, sweeps, quiet, service } = setup();
    await chat("1").send("LEAVES:download");
    const long = chat("3");
    const working = long.send("HOLD:build");
    await eventually(() => long.read().includes("On it."), 4_000, "the long prompt at work");
    await chat("2").send("push the fix");
    expect(await sweeps()).toBe(0);
    open("build");
    await working;
    // Only the command is left in it now.
    expect(await sweeps()).toBe(0);
    open("download");
    await eventually(() => ran("download") && quiet() && service.ownWords.unread("coder|p1s1"), 4_000, "the command run to its end, and said to have");
    await chat("1").woken();
    expect(await sweeps()).toBe(1);
    await eventually(() => did().includes("tok-first exited"), 4_000, "the first process stopped");
    expect(did()).not.toContain("tok-second exited");
    expect(service.processes.running("coder").map((one) => one.account)).toEqual(["second"]);
  });

  test("is not stopped as something has just ended in it, nor while what its CLI said of that waits for the turn its chat was woken for", async () => {
    const { chat, open, ran, service, waits, quiet, sweeps, woken } = setup();
    const here = chat("1");
    await here.send("LEAVES:download");
    await chat("2").send("push the fix");
    open("download");
    await eventually(() => ran("download") && woken.length > 0 && quiet(), 4_000, "the command ended, and said to have");
    expect([await sweeps(), await sweeps()]).toEqual([0, 0]);
    await here.woken();
    // The first look sees it at rest; one soon after it is not enough, one half a minute on is.
    expect(await service.stopIdle()).toBe(0);
    waits(10_000);
    expect(await service.stopIdle()).toBe(0);
    waits(21_000);
    expect(await service.stopIdle()).toBe(1);
  });

  test("nor for good where that turn never comes: an hour after its CLI's last word it is stopped, and the conversation is told at its next message", async () => {
    const { chat, open, opened, ran, service, waits, quiet, sweeps, said } = setup();
    const here = chat("1");
    await here.send("LEAVES:download");
    await here.send("push the fix");
    open("download");
    await eventually(() => ran("download") && said("p1s1") && quiet(), 4_000, "the command ended, and said to have");
    const running = () => service.processes.running("coder").map((one) => one.account);
    waits(55 * 60_000);
    await sweeps();
    expect(running()).toEqual(["first"]);
    waits(5 * 60_000);
    await sweeps();
    expect(running()).toEqual([]);
    await here.send("and the tests");
    expect(opened("and the tests")[0]).toStartWith('[Nouride: something you left running in the background before your account changed has ended. Of it, this was said there: "You have hit your limit."');
  });

  test("nor is what was said lost where that turn waits behind one that works for hours: it is told, the process stopped or not", async () => {
    const { chat, open, opened, ran, service, waits, sweeps, said } = setup();
    const here = chat("1");
    await here.send("LEAVES:download");
    await here.send("push the fix");
    const long = here.send("HOLD:build");
    await eventually(() => here.read().includes("On it."), 4_000, "the long prompt at work on the next account");
    open("download");
    await eventually(() => ran("download") && said("p1s1"), 4_000, "the command ended, and said to have");
    waits(3 * 60 * 60_000);
    await sweeps();
    expect(service.processes.running("coder").map((one) => one.account)).toEqual(["second"]);
    open("build");
    await long;
    await here.woken();
    expect(opened(TELL_WHAT_CAME).map((prompt) => prompt.startsWith(SAID))).toEqual([true]);
  });

  test("nor while its CLI goes on by itself in a session that wakes no chat: half a minute from the last it said", async () => {
    const { chat, open, ran, service, waits, quiet } = setup();
    await chat("1").send("LEAVES:download", { asked: true });
    await chat("2").send("push the fix");
    open("download", "quiet");
    await eventually(() => ran("download") && quiet(), 4_000, "the command ended, and nothing at work");
    expect(await service.stopIdle()).toBe(0);
    waits(20_000);
    open("download.says");
    await eventually(() => service.ownWords.unread("coder|p1s1"), 4_000, "its CLI's word of it");
    waits(11_000);
    expect(await service.stopIdle()).toBe(0);
    waits(31_000);
    expect(await service.stopIdle()).toBe(1);
  });

  test("takes no new turn: the conversation that was at work in it goes on with the next account, with all that was said", async () => {
    const { chat, open, did } = setup();
    const long = chat("1");
    const working = long.send("HOLD:build");
    await eventually(() => long.read().includes("On it."), 4_000, "the long prompt at work");
    await chat("2").send("push the fix");
    open("build");
    await working;
    // Its session is closed there and opened again here, the same one: the agent moved before, so nothing is said of it.
    expect((await long.send("HISTORY")).text).toBe("History: HOLD:build");
    expect(did().filter((line) => /^tok-second .* p1s1/.test(line))).toEqual(["tok-second reopened p1s1", "tok-second prompt p1s1: HISTORY"]);
    await eventually(() => did().includes("tok-first closed p1s1"), 4_000, "its session closed in the first");
  });

  test("is the one gone back to, with its account free again and the next one at its limit: no third is started", async () => {
    const { service, chat, open, sent, starts, waits, sweeps, audits } = setup({ limited: "" });
    const long = chat("1");
    const working = long.send("HOLD:build");
    await eventually(() => long.read().includes("On it."), 4_000, "the long prompt at work");
    open("one", "tok-first");
    expect((await chat("2").send("HOLD:one")).text).toBe(`${NOTE}On it.Held: one`);
    // The limit named no end, so it is tried again an hour on.
    waits(61 * 60_000);
    open("two", "tok-second");
    expect((await chat("2").send("HOLD:two")).text).toBe("_Account second reached its limit: it did not say until when. Coder goes on with first._\n\nOn it.Held: two");
    expect(sent("HOLD:two")).toEqual(["tok-second prompt p1s2", "tok-first prompt p1s2"]);
    expect(starts()).toEqual(["tok-first", "tok-second"]);
    open("build");
    expect((await working).text).toBe("On it.Held: build");
    // Its turns are the first's again, and the second is the one that rests.
    expect(service.rotation.accountOf("coder")).toBe("first");
    expect(audits.flatMap((one) => (one.action === "cli_account_moved" ? [(one.details as { to: string }).to] : []))).toEqual(["second", "first"]);
    expect(await sweeps()).toBe(1);
    expect(service.processes.running("coder").map((one) => one.account)).toEqual(["first"]);
  });

  test("a turn holds the one it is given from the moment that is there, so no other turn stops it: one started for it, and one that ran", async () => {
    const { service, agent } = setup();
    for (const which of ["started", "running"]) {
      const { cli, release } = (await service.forTurn(agent, {}, "default"))!;
      expect([which, cli.busy]).toEqual([which, true]);
      release();
      expect([which, cli.busy]).toEqual([which, false]);
    }
  });

  test("one on the folder its agent's pack no longer names is stopped at the next turn, and does not answer it", async () => {
    const { service, agent, chat } = setup({ limited: "" });
    await chat("1").send("push the fix");
    const was = service.processes.current("coder")!.cli;
    // The same account, so all it was started with is the same but the folder: the first of the list.
    const other = { ...agent, config: { ...agent.config, external: { ...agent.config.external, profile: "second", accounts: ["second", "first"] } } } as LoadedAgent;
    const now = await service.connection(other, "default");
    expect([was.closed !== null, now.launch.profileDir?.endsWith("/second"), service.rotation.accountOf("coder")]).toEqual([true, true, "first"]);
  });

  test("one that ended by itself is forgotten at the next turn: what it left is no more, and `/new` closes the session of the one after it", async () => {
    let kept: Record<string, OwnChat> = {};
    const { service, chat, did } = setup({ limited: "", leftRunning: { load: () => kept, save: (left) => void (kept = left) } });
    const here = chat("1");
    await here.send("LEAVES:download");
    expect(Object.keys(kept)).toHaveLength(1);
    await service.processes.current("coder")!.cli.close("it crashed");
    await here.send("push the fix");
    expect(kept).toEqual({});
    const before = did().length;
    service.forgetSession("coder", "telegram:coder", "1");
    await eventually(() => did().slice(before).includes("tok-first closed p1s1"), 4_000, "its session closed");
  });
});

describe("what a conversation left running on the account its agent left", () => {
  const GOES_ON = "Anything you left running in the background was not stopped: it goes on, and you are told here once it has ended.";

  test("goes on, the conversation in a copy of its session that holds what was said, told of it once", async () => {
    const { chat, open, ran, did, sent, opened } = setup();
    const here = chat("1");
    await here.send("LEAVES:download");
    expect((await here.send("HISTORY")).text).toBe("History: LEAVES:download");
    const moved = await here.send("push the fix");
    expect(moved.text).toStartWith(NOTE);
    expect(sent("push the fix")).toEqual(["tok-first prompt p1s1", "tok-second prompt p2s1"]);
    expect(did()).toContain("tok-second copied p1s1 as p2s1");
    // Closed in the process it was left in, the session would have taken the command with it.
    expect(did()).not.toContain("tok-first closed p1s1");
    // The same message, with that alone before it: who is here the copy was told as the session it was made of was.
    const [refused, goesOn] = opened("push the fix");
    expect(refused).not.toContain(GOES_ON);
    expect(goesOn).toStartWith("[Nouride: your account changed, and this session goes on from the one you had there.");
    expect(goesOn!.slice(goesOn!.indexOf("]\n\n") + 3)).toBe(refused!);
    await here.send("and the tests");
    expect(opened("and the tests")[0]).not.toContain(GOES_ON);
    expect((await here.send("HISTORY")).text).toStartWith("History: LEAVES:download | ");
    open("download");
    await eventually(() => ran("download"), 4_000, "the command run to its end");
  });

  test("once ended, is told to the conversation its chat is woken for: never the limit's sentence as an answer", async () => {
    const { service, chat, open, did, sent, opened, woken, sweeps } = setup();
    const here = chat("1");
    await here.send("LEAVES:download");
    await here.send("push the fix");
    open("download");
    await eventually(() => woken.length > 0, 4_000, "the chat woken");
    expect(woken).toEqual(["1"]);
    const first = service.processes.running("coder").find((one) => one.account === "first")!;
    const follow = service.ownWords.follow.bind(service.ownWords);
    const heldAs: boolean[] = [];
    service.ownWords.follow = (...args) => (heldAs.push(first.cli.busy), follow(...args));
    // All the CLI has to say of it on the account at its limit is the limit's sentence.
    const told = await here.woken();
    expect(told.text).not.toContain("You have hit your limit.\n");
    // The conversation keeps the turn's own message, not what its CLI was sent in place of it.
    expect(told.turnMessages[0]!.content).toBe(`(woken)\n\n${CLOCK}`);
    // No other turn stops the process while it is read there.
    expect(heldAs).toEqual([true]);
    expect(sent("(woken)")).toEqual([]);
    const prompt = opened(TELL_WHAT_CAME);
    expect(prompt).toHaveLength(1);
    expect(prompt[0]).toStartWith(`${ENDED} Of it, this was said there: "You have hit your limit."`);
    // Told, it is over: the session left behind is closed, and with nothing else there its process too.
    await eventually(() => did().includes("tok-first closed p1s1"), 4_000, "the session left behind closed");
    await here.send("and the tests");
    expect(opened("and the tests")[0]).not.toContain(ENDED);
    expect(await sweeps()).toBe(1);
  });

  test("two of them: the session stays open for the one that runs on as the other's end is told, and each end is told once", async () => {
    const { chat, open, ran, did, opened, woken, waits } = setup();
    const here = chat("1");
    await here.send("LEAVES:download");
    await here.send("LEAVES:upload");
    await here.send("push the fix");
    open("download");
    await eventually(() => ran("download") && woken.length === 1, 4_000, "the first ended, and said to have");
    await here.woken();
    await here.send("and the tests");
    expect(opened("and the tests")[0]).not.toContain(ENDED);
    expect(did()).not.toContain("tok-first closed p1s1");
    // What the machine listed a moment ago is asked of it again.
    waits(2_000);
    open("upload");
    await eventually(() => ran("upload") && woken.length === 2, 4_000, "the second run to its end too");
    await here.woken();
    expect(opened(TELL_WHAT_CAME).map((prompt) => prompt.startsWith(ENDED))).toEqual([true, true]);
    await eventually(() => did().includes("tok-first closed p1s1"), 4_000, "the session left behind closed");
  });

  test("two of them, the second ended before the first was told of, its CLI yet to say so: the session stays open for that word", async () => {
    const { chat, open, ran, did, opened, woken, waits } = setup();
    const here = chat("1");
    await here.send("LEAVES:download");
    await here.send("LEAVES:upload");
    await here.send("push the fix");
    open("download");
    await eventually(() => ran("download") && woken.length === 1, 4_000, "the first ended, and said to have");
    open("upload", "quiet");
    await eventually(() => ran("upload"), 4_000, "the second ended, with nothing said of it");
    await here.woken();
    // What the machine listed a moment ago is asked of it again.
    waits(2_000);
    open("upload.says");
    await eventually(() => woken.length === 2, 4_000, "the chat woken for the second too");
    await here.woken();
    expect(opened(TELL_WHAT_CAME).map((prompt) => prompt.startsWith(ENDED))).toEqual([true, true]);
    await eventually(() => did().includes("tok-first closed p1s1"), 4_000, "the session left behind closed");
  });

  test("may be another conversation's as well, both at work as it began: it is cut off by neither, and its end is told", async () => {
    const { chat, open, ran, did, opened, said } = setup();
    const long = chat("1");
    const working = long.send("HOLD:build");
    await eventually(() => long.read().includes("On it."), 4_000, "the long prompt at work");
    const asked = { asked: true };
    await chat("2").send("LEAVES:download", asked);
    await chat("2").send("push the fix", asked);
    expect(did()).toContain("tok-second copied p1s2 as p2s1");
    open("build");
    await working;
    open("download");
    await eventually(() => ran("download") && said("p1s2"), 4_000, "the command run to its end, and said to have");
    await chat("2").send("and the tests", asked);
    expect(opened("and the tests").map((prompt) => prompt.startsWith(ENDED))).toEqual([true]);
  });

  test("has ended with its CLI yet to say so as its own conversation goes on with the next account: what it says is told all the same", async () => {
    const { chat, open, ran, quiet, did, opened, woken } = setup();
    const here = chat("1");
    await here.send("LEAVES:download");
    open("download", "quiet");
    await eventually(() => ran("download") && quiet(), 4_000, "the command ended, and nothing at work");
    await here.send("push the fix");
    expect(did()).not.toContain("tok-first closed p1s1");
    open("download.says");
    await eventually(() => woken.length > 0, 4_000, "the chat woken");
    await here.woken();
    expect(opened(TELL_WHAT_CAME).map((prompt) => prompt.startsWith(ENDED))).toEqual([true]);
  });

  test("ended with the process it ran in, and nothing was said of it: the conversation waits for no word any more, and is told so once", async () => {
    const { service, chat, opened } = setup();
    const here = chat("1");
    await here.send("LEAVES:download");
    await here.send("push the fix");
    await service.processes.running("coder").find((one) => one.account === "first")!.cli.close("it crashed");
    await here.send("and the tests");
    expect(opened("and the tests")[0]).toStartWith("[Nouride: nothing you left running in the background before your account changed runs any more. Look at what it left yourself");
    await here.send("and the docs");
    expect(opened("and the docs")[0]).not.toContain("before your account changed");
    expect(service.owes("coder", "telegram:coder|1")).toBe(false);
  });

  test("is not cut off either where the agent's instructions changed meanwhile: its conversation reads them once it was told what came of it", async () => {
    const { agent, chat, open, ran, did, woken } = setup();
    const here = chat("1");
    await here.send("LEAVES:download");
    await here.send("push the fix");
    (agent.persona as { identity: string }).identity = "You are Coder, and answer in one line.";
    await here.send("and the tests");
    expect(did().filter((line) => line.includes(" closed "))).toEqual([]);
    open("download");
    await eventually(() => ran("download") && woken.length > 0, 4_000, "the command run to its end, and the chat woken");
    await here.woken();
    await here.send("and the docs");
    expect(did().at(-1)).toBe("tok-second prompt p2s2: and the docs");
  });

  test("of an ask or a mission, which wakes no chat: it goes on too, and what was said of it is told at the next prompt there", async () => {
    for (const where of [{ asked: true }, { gatewayId: MISSION_GATEWAY_ID, chatId: "msn_1" }]) {
      const { chat, open, ran, did, opened, said, woken } = setup();
      const work = chat("1");
      await work.send("LEAVES:download", where);
      await work.send("push the fix", where);
      expect(did()).toContain("tok-second copied p1s1 as p2s1");
      open("download");
      await eventually(() => ran("download") && said("p1s1"), 4_000, "the command run to its end, and said to have");
      expect(woken).toEqual([]);
      await work.send("and the tests", where);
      expect(opened("and the tests").map((prompt) => prompt.startsWith(ENDED))).toEqual([true]);
    }
  });

  test("the same where the conversation had said nothing since: it goes on in its own session, on the next account", async () => {
    const { chat, open, did, opened, woken } = setup();
    const here = chat("1");
    await here.send("LEAVES:download");
    await chat("2").send("push the fix");
    open("download");
    await eventually(() => woken.length > 0, 4_000, "the chat woken");
    await here.woken();
    expect(opened(TELL_WHAT_CAME).map((prompt) => prompt.startsWith(`${ENDED} Of it, this was said there: "You have hit your limit."`))).toEqual([true]);
    expect(did().filter((line) => /^tok-second (reopened|copied) p1s1/.test(line))).toEqual(["tok-second reopened p1s1"]);
    await eventually(() => did().includes("tok-first closed p1s1"), 4_000, "its session closed in the first");
    expect((await here.send("HISTORY")).text).toStartWith("History: LEAVES:download | You have hit your limit. | ");
  });

  test("or in the person's next message, where that comes first: the woken turn then has nothing to say", async () => {
    const { chat, open, opened, said } = setup();
    const here = chat("1");
    await here.send("LEAVES:download");
    await here.send("push the fix");
    open("download");
    await eventually(() => said("p1s1"), 4_000, "the command said to have ended");
    await here.send("and the tests");
    expect(opened("and the tests")[0]).toStartWith(SAID);
    expect(await here.woken()).toMatchObject({ text: "", iterations: 0 });
    expect(opened(TELL_WHAT_CAME)).toEqual([]);
  });

  test("not in one that comes while its CLI is still saying it: the session stays open, and the turn its chat was woken for is told all of it", async () => {
    const { chat, open, opened, did, woken } = setup();
    const here = chat("1");
    await here.send("LEAVES:download");
    await here.send("push the fix");
    open("download.says", "reads");
    open("download", "quiet");
    await eventually(() => woken.length > 0, 4_000, "the chat woken for the first of it");
    await here.send("and the tests");
    expect(opened("and the tests")[0]).not.toContain(ENDED);
    expect(did()).not.toContain("tok-first closed p1s1");
    open("download.read");
    await here.woken();
    expect(opened(TELL_WHAT_CAME).map((prompt) => prompt.startsWith(SAID_IN_TWO))).toEqual([true]);
    await eventually(() => did().includes("tok-first closed p1s1"), 4_000, "the session left behind closed");
  });

  test("what its CLI had said of it as its process ended is told, all said or not: nothing more is to come", async () => {
    const { service, chat, open, opened, woken } = setup();
    const here = chat("1");
    await here.send("LEAVES:download");
    await here.send("push the fix");
    open("download.says", "reads");
    open("download", "quiet");
    await eventually(() => woken.length > 0, 4_000, "the chat woken for the first of it");
    await service.processes.running("coder").find((one) => one.account === "first")!.cli.close("it crashed");
    await here.send("and the tests");
    expect(opened("and the tests")[0]).toStartWith(`${ENDED} Of it, this was said there: "It has ended: reading its log."`);
  });

  test("is not read by a turn that comes as the daemon stops, or to an agent put to sleep: it is told by the next", async () => {
    const { chat, open, said } = setup({ limited: "" });
    const here = chat("1");
    await here.send("LEAVES:download");
    open("download");
    await eventually(() => said("p1s1"), 4_000, "the command said to have ended");
    expect(await here.send("(woken)", { ownWords: true, systemEvent: true, pause: () => true })).toMatchObject({ text: "", paused: true });
    expect((await here.woken()).text).toBe("Finished: download");
  });

  test("on an account left before its limit, is said by the CLI that ran it, in the process it ran in", async () => {
    const { service, chat, open, sent, woken, starts } = setup({ limited: "", env: { FAKE_USE: JSON.stringify({ "tok-first": 0.93 }) }, external: { moveAt: 90 } });
    const here = chat("1");
    await here.send("LEAVES:download");
    await chat("2").send("push the fix");
    // Past the agent's own mark, its next turn starts on the next account.
    expect((await chat("2").send("and the tests")).text).toStartWith("_Account first has used 93% of a limit that starts again in about 60 minutes. Coder goes on with second._\n\n");
    expect(service.rotation.accountOf("coder")).toBe("second");
    open("download");
    await eventually(() => woken.length > 0, 4_000, "the chat woken");
    expect((await here.woken()).text).toBe("Finished: download");
    expect(sent("(woken)")).toEqual([]);
    expect(starts()).toEqual(["tok-first", "tok-second"]);
    // Read there and said: the conversation's next message goes on with the next account, with that in it.
    expect((await here.send("HISTORY")).text).toBe("History: LEAVES:download | Finished: download");
    expect(sent("HISTORY")).toEqual(["tok-second prompt p1s1"]);
  });

  test("the same while the account the agent went on with is near a limit too: the turn that reads it moves nothing, and says nothing of a move", async () => {
    const { chat, open, woken } = setup({ limited: "", env: { FAKE_USE: JSON.stringify({ "tok-first": 0.93, "tok-second": 0.95 }) }, external: { moveAt: 90, accounts: ["first", "second", "third"] } });
    const here = chat("1");
    await here.send("LEAVES:download");
    await chat("2").send("push the fix");
    await chat("2").send("and the tests");
    open("download");
    await eventually(() => woken.length > 0, 4_000, "the chat woken");
    expect((await here.woken()).text).toBe("Finished: download");
    // Its next message is the one that goes on, and says from where.
    expect((await here.send("and the docs")).text).toStartWith("_Account second has used 95% of a limit that starts again in about 60 minutes. Coder goes on with third._\n\n");
  });

  test("is told masked of every credential its commands could have met, as what a CLI says is kept", async () => {
    const { service, chat, open, opened, said, woken } = setup({ limited: "", known: { DEPLOY_KEY: "k3y_of_the_deploy" }, env: { FAKE_USE: JSON.stringify({ "tok-first": 0.93 }) }, external: { moveAt: 90 } });
    const here = chat("1");
    await here.send("LEAVES:k3y_of_the_deploy");
    await chat("2").send("push the fix");
    await chat("2").send("and the tests");
    open("k3y_of_the_deploy");
    await eventually(() => woken.length > 0, 4_000, "the chat woken");
    // Said once more where a report's length cuts it: the part before the cut is no more told than the whole.
    service.ownWords.heard("coder|p1s1", { sessionUpdate: "agent_message_chunk", content: { type: "text", text: `${"x".repeat(3_963)}k3y_of_the_deploy` } });
    await eventually(() => said("p1s1"), 4_000, "all of it said");
    await here.send("what came of it");
    const [prompt] = opened("what came of it");
    expect(prompt).toContain('this was said there: "Finished: ');
    expect(prompt).toContain("xxx");
    expect(prompt).not.toContain("k3y");
  });

  test("goes on too with a CLI that copies no session, the conversation in the same one: what is said of it is told, not answered", async () => {
    const { chat, open, ran, did, opened, woken } = setup({ env: { FAKE_FORK: "none" } });
    const here = chat("1");
    await here.send("LEAVES:download");
    await here.send("push the fix");
    expect(did()).toContain("tok-second reopened p1s1");
    expect(opened("push the fix").map((prompt) => prompt.includes(GOES_ON))).toEqual([false, true]);
    open("download");
    await eventually(() => ran("download") && woken.length > 0, 4_000, "the command run to its end, and the chat woken");
    expect((await here.woken()).text).not.toStartWith("You have hit your limit.");
    expect(opened(TELL_WHAT_CAME).map((prompt) => prompt.startsWith(ENDED))).toEqual([true]);
    await eventually(() => did().includes("tok-first closed p1s1"), 4_000, "the session left behind closed");
    // The one it is in is still open, and answers.
    expect((await here.send("and the tests")).text).toContain("Mira: and the tests");
  });

  test("with such a CLI, one left by the very message that is told of another wakes the chat as it ends too", async () => {
    const { chat, open, ran, woken } = setup({ env: { FAKE_FORK: "none" } });
    const here = chat("1");
    await here.send("LEAVES:download");
    await here.send("push the fix");
    open("download");
    await eventually(() => ran("download") && woken.length === 1, 4_000, "the first ended, and said to have");
    await here.send("LEAVES:upload");
    open("upload");
    await eventually(() => ran("upload") && woken.length === 2, 4_000, "the second ended, and said to have");
    expect((await here.woken()).text).toBe("Finished: upload");
  });

  test("is not cut off either where the agent has the one account: the refused message leaves the session open", async () => {
    const { chat, open, ran, did, sent, woken } = setup({ external: { accounts: undefined } });
    const here = chat("1");
    await here.send("LEAVES:download");
    await expect(here.send("push the fix")).rejects.toThrow("Fake CLI refused the message: You have hit your limit.");
    expect(did()).not.toContain("tok-first closed p1s1");
    open("download");
    await eventually(() => ran("download") && woken.length > 0, 4_000, "the command run to its end, and the chat woken");
    // With no account to go on with, what its CLI says by itself is its answer, and nothing is sent there to be refused.
    expect((await here.woken()).text).toBe("You have hit your limit.");
    expect(sent("(woken)")).toEqual([]);
  });

  test("keeps no CLI from starting again with a secret changed since, on the same account: the next prompt there is told of no move", async () => {
    let key = "one";
    const { chat, open, said, starts, opened } = setup({ limited: "", secrets: () => ({ PORTAL_KEY: key }) });
    const here = chat("1");
    await here.send("LEAVES:download");
    open("download");
    await eventually(() => said("p1s1"), 4_000, "what came of it said, with no turn that has read it");
    key = "two";
    await chat("2").send("push the fix");
    expect(starts()).toEqual(["tok-first", "tok-first"]);
    expect((await here.send("and the download?")).text).toStartWith("Finished: download");
    expect(opened("and the download?")[0]).not.toContain("your account changed");
  });

  test("ends with the conversation: `/new` closes the session left behind, as it closes the one it is in", async () => {
    const { service, chat, open, did, ran, quiet, woken } = setup();
    const here = chat("1");
    await here.send("LEAVES:download");
    await here.send("LEAVES:upload");
    await here.send("push the fix");
    open("upload");
    await eventually(() => woken.length > 0, 4_000, "the chat woken for the one that ended");
    service.forgetSession("coder", "telegram:coder", "1");
    await eventually(() => did().includes("tok-first closed p1s1") && did().includes("tok-second closed p2s1") && quiet(), 4_000, "both sessions closed, and the command ended");
    expect(ran("download")).toBe(false);
    expect([service.owes("coder", "telegram:coder|1"), service.ownWords.unread("coder|p1s1")]).toEqual([false, false]);
    expect(await here.woken()).toMatchObject({ text: "", iterations: 0 });
  });
});

describe("what was written, answered and done before a turn moves to the next account", () => {
  /** What the conversation keeps, for its page and its memory: as said to the agent, each without the notes its CLI read with it, or by it. */
  const kept = (messages: ChatMessage[], by: ChatMessage["role"] = "user") => messages.flatMap((message) => (message.role === by ? [withoutReminders(message).content] : []));

  /** Messages that come one after the other as the turn works, each its next prompt. */
  const coming = (...waiting: string[]) => ({ steer: () => (waiting.length > 0 ? ({ role: "user", content: waiting.shift()! } as const) : null) });

  test("the person's message is what the conversation keeps, where its CLI had done a step and is told to go on instead; and the step is the turn's", async () => {
    const { chat, opened } = setup({ env: { FAKE_LIMITED_AFTER: "step" } });
    const done = await chat("1").send("push the fix");
    expect(opened("push the fix")).toHaveLength(1);
    expect(opened(GO_ON)).toHaveLength(1);
    expect(kept(done.turnMessages)).toEqual(["push the fix"]);
    // One before the refusal, and the two of a whole answer after it.
    expect([done.toolSteps.length, done.toolCalls]).toEqual([3, 3]);
  });

  test("a page it was reading on the account it left is one the turn has read, though its CLI never said how that ended", async () => {
    const { chat } = setup({ env: { FAKE_LIMITED_AFTER: "fetch" } });
    const done = await chat("1").send("push the fix");
    expect(done.toolSteps.map((step) => step.outside === true)).toEqual([true, false, false]);
  });

  test("the prompts answered on each account are the turn's, with the tokens they reported", async () => {
    const { chat, open } = setup({ limited: "", env: { FAKE_MODE: "usage" } });
    open("two", "tok-first");
    const done = await chat("1").send("push the fix", coming("HOLD:two"));
    expect([done.iterations, done.externalTokens]).toEqual([2, 2 * 1234]);
  });

  test("what it has spent as it runs, which a mission's limit reads, counts on from the account it left", async () => {
    const { service, chat } = setup({ env: { FAKE_MODE: "usage" } });
    const running: number[] = [];
    service.onSpent = (...where) => void running.push(service.spentNow(...where));
    await chat("1").send("push the fix");
    expect(running).toEqual([42_000, 2 * 42_000]);
  });

  test("a message handed over once the first was answered, and refused, goes to the next account: not the first again, whose answer stays", async () => {
    const { chat, open, sent } = setup();
    open("one");
    open("two", "tok-first");
    const done = await chat("1").send("HOLD:one", coming("HOLD:two"));
    expect(done.text).toBe(`On it.Held: one\n\n${NOTE}On it.Held: two`);
    expect(done.told).toBeUndefined();
    expect([sent("HOLD:one"), sent("HOLD:two")]).toEqual([["tok-first prompt p1s1"], ["tok-first prompt p1s1", "tok-second prompt p1s1"]]);
    expect(kept(done.turnMessages)).toEqual(["HOLD:one", "HOLD:two"]);
    expect(kept(done.turnMessages, "assistant")).toEqual(["On it.Held: one\n\nOn it.Held: two"]);
  });

  test("the same in a chat that was sent that answer as the next message came: it is not sent again, and the record keeps it", async () => {
    const { chat, open } = setup();
    open("one");
    open("two", "tok-first");
    const posts: string[] = [];
    const done = await chat("1", posts).send("HOLD:one", coming("HOLD:two"));
    expect(posts).toEqual(["On it.Held: one"]);
    expect([done.text, done.told]).toEqual([`${NOTE}On it.Held: two`, `On it.Held: one\n\n${NOTE}On it.Held: two`]);
  });

  test("one handed over after a message that was worked on, and refused before any work on it, goes to the next account itself: a word to go on would lose it", async () => {
    const { chat, open, opened, sent } = setup({ limited: "" });
    open("two", "tok-first");
    const done = await chat("1").send("push the fix", coming("HOLD:two"));
    expect([sent("HOLD:two"), opened(GO_ON)]).toEqual([["tok-first prompt p1s1", "tok-second prompt p1s1"], []]);
    expect(done.text).toEndWith(`\n\n${NOTE}On it.Held: two`);
  });

  test("what the CLI had said before a step stays where the prompt is then refused; a line still on its way to the chat then is told there once", async () => {
    const env = { FAKE_LIMITED_AFTER: "words" };
    const done = await setup({ env }).chat("1").send("push the fix");
    expect(done.text).toStartWith(`Looking.\n\n${NOTE}Done: `);
    expect(kept(done.turnMessages, "assistant")[0]).toStartWith("Looking.\n\nDone: ");

    let arrived!: (sent: boolean) => void;
    const slow = setup({ env }).chat("1", () => new Promise<boolean>((resolve) => (arrived = resolve)));
    const turn = slow.send("push the fix");
    await eventually(() => slow.read().endsWith("You have hit your limit.\n\n"), 4_000, "the refusal read, with the line not there yet");
    arrived(true);
    const said = await turn;
    expect(said.text).toStartWith(`${NOTE}Done: `);
    expect(said.told).toStartWith(`Looking.\n\n${NOTE}Done: `);
  });

  test("a message that comes as the chat is told what its CLI said by itself, and is refused, goes to the next account too, with that told", async () => {
    const { chat, open, said, sent } = setup({ limited: "" });
    const here = chat("1");
    await here.send("LEAVES:download");
    open("download");
    await eventually(() => said("p1s1"), 4_000, "all it had to say");
    open("now", "tok-first");
    const done = await here.send("(woken)", { ownWords: true, systemEvent: true, ...coming("HOLD:now") });
    expect(done.text).toBe(`Finished: download\n\n${NOTE}On it.Held: now`);
    // It opens with where it came from: the first the CLI is sent in this turn, on either account.
    expect([sent("(woken)"), sent("[telegram] HOLD:now")]).toEqual([[], ["tok-first prompt p1s1", "tok-second prompt p1s1"]]);
    expect(kept(done.turnMessages)).toEqual(["(woken)", "HOLD:now"]);
  });

  /** A prompt at work with a message sent into it as it ran, taken by its CLI or not. */
  async function withOneMore(taken: boolean, env: Record<string, string> = {}) {
    const run = setup({ env: { FAKE_MODE: "steer", FAKE_STEER: taken ? "startedNewTurn" : "promptRequired", ...env } });
    const waiting: string[] = [];
    let poke = () => {};
    const here = run.chat("1");
    const steer = () => (waiting.length > 0 ? ({ role: "user", content: waiting.shift()! } as const) : null);
    const turn = here.send("HOLD:one", { steer, steerListen: (listener) => ((poke = listener), () => {}) });
    await eventually(() => here.read().includes("On it."), 4_000, "the prompt at work");
    waiting.push("and the totals");
    poke();
    await eventually(() => run.service.processes.running("coder")[0]!.cli.stderrTail.includes("steer:and the totals"), 4_000, "the message sent into it");
    return { ...run, turn };
  }

  test("one sent into the prompt that is then refused goes with it to the next account, whether its CLI took it or not", async () => {
    for (const taken of [false, true]) {
      const { turn, open, opened, waits } = await withOneMore(taken);
      waits(60_000);
      open("one", "tok-first");
      const done = await turn;
      // As it was first sent, not as it was sent again a minute later.
      expect(done.turnMessages[0]!.content).toEndWith(CLOCK);
      expect(opened("HOLD:one").map((prompt) => prompt.slice(prompt.indexOf("HOLD:one"), prompt.indexOf("\n\n(Sent")))).toEqual(["HOLD:one", "HOLD:one\n\nand the totals"]);
      expect(kept(done.turnMessages)).toEqual(["HOLD:one", "and the totals"]);
    }
  });

  test("the limit, said once for each of the two, is none of the answer; what the CLI had said of its work before is", async () => {
    const { turn, open } = await withOneMore(true, { FAKE_LIMITED_AFTER: "step", FAKE_STEER_WAIT_MS: "50" });
    open("one", "tok-first");
    expect((await turn).text).toStartWith(`On it.\n\n${NOTE}Working.Done: `);
  });

  test("nor are its last words taken for the limit's, where the refusal alone says that", async () => {
    const done = await setup({ env: { FAKE_LIMITED_AFTER: "mute" } }).chat("1").send("push the fix");
    expect(done.text).toStartWith(`Pushed; no tag yet.\n\n${NOTE}Done: `);
  });
});

describe("a turn that is not a chat's own", () => {
  test("a helper's goes on in its own session, with what it had done, and the session ends with it", async () => {
    const { chat, open, did } = setup();
    const long = chat("1");
    const working = long.send("HOLD:build");
    await eventually(() => long.read().includes("On it."), 4_000, "the long prompt at work");
    open("part", "tok-first");
    const done = await chat("1").send("HOLD:part", { cliSession: "helper|1" });
    expect(done.text).toBe(`${NOTE}On it.Held: part`);
    await eventually(() => ["tok-first", "tok-second"].every((account) => did().includes(`${account} closed p1s2`)), 4_000, "its session closed in both");
    // Each process's own order: which of the two writes first is not said.
    const inThe = (account: string) => did().flatMap((line) => (line.startsWith(account) && line.includes("p1s2") ? [line.slice(account.length + 1)] : []));
    expect(inThe("tok-first")).toEqual(["opened p1s2", "prompt p1s2: HOLD:part", "refused p1s2", "closed p1s2"]);
    expect(inThe("tok-second")).toEqual(["reopened p1s2", "prompt p1s2: HOLD:part", "closed p1s2"]);
    open("build");
    await working;
  });
});

describe("what is read of an agent with a process on each of two accounts", () => {
  test("`/status` names the account a turn is on as it works, and the agent's own elsewhere", async () => {
    const { service, agent, chat, open } = setup();
    const long = chat("1");
    const working = long.send("HOLD:build");
    await eventually(() => long.read().includes("On it."), 4_000, "the long prompt at work");
    await chat("2").send("push the fix");
    const on = (chatId: string) => service.answering(agent, "telegram:coder", chatId)?.account;
    expect([on("1"), on("2"), on("3")]).toEqual(["first", "second", "second"]);
    open("build");
    await working;
    expect(on("1")).toBe("second");
  });

  test("a message for the turn at work goes into its prompt, also where the process the agent moved to has ended", async () => {
    const { service, chat, open } = setup({ limited: "", env: { FAKE_MODE: "steer" } });
    const long = chat("1");
    const working = long.send("HOLD:build");
    await eventually(() => long.read().includes("On it."), 4_000, "the long prompt at work");
    open("one", "tok-first");
    await chat("2").send("HOLD:one");
    await service.processes.current("coder")!.cli.close("it crashed");
    expect(service.steersMidPrompt("coder")).toBe(true);
    open("build");
    await working;
  });

  test("what each left running is its chat's, and one row of what a restart waits for", async () => {
    const { service, chat, open } = setup();
    await chat("1").send("LEAVES:download");
    await chat("2").send("push the fix");
    await chat("2").send("LEAVES:upload");
    expect(["1", "2"].map((chatId) => service.leftIn("telegram:coder", chatId).length)).toEqual([1, 1]);
    expect(service.leftNow("coder")).toHaveLength(2);
    expect(service.working().map((one) => one.id)).toEqual(["cli:coder"]);
    for (const gate of ["download", "upload"]) open(gate);
  });

  test("what a stop of the daemon cut off in either is told to its chat by the next one", async () => {
    let kept: Record<string, OwnChat> = {};
    const file: LeftRunningFile = { load: () => kept, save: (left) => void (kept = left) };
    const { service, chat } = setup({ leftRunning: file });
    await chat("1").send("LEAVES:download");
    await chat("2").send("push the fix");
    await chat("2").send("LEAVES:upload");
    expect(Object.values(kept).map((where) => where.chatId)).toEqual(["1", "2"]);
    const next = setup({ leftRunning: { load: () => kept, save: () => {} } });
    expect(next.service.interrupted().map((where) => where.chatId)).toEqual(["1", "2"]);
    // One process stopped takes its own out, and leaves the other's.
    await service.processes.end(service.processes.running("coder").find((one) => one.account === "first")!);
    expect(Object.values(kept).map((where) => where.chatId)).toEqual(["2"]);
  });

  test("an update of its CLI waits for what is at work in either, and then stops both", async () => {
    const { service, chat, open } = setup();
    const long = chat("1");
    const working = long.send("HOLD:build");
    await eventually(() => long.read().includes("On it."), 4_000, "the long prompt at work");
    await chat("2").send("push the fix");
    const accounts = () => service.processes.running("coder").map((one) => one.account);
    expect(await service.updates.hold("fake")).toBe(1);
    expect(accounts()).toEqual(["first", "second"]);
    open("build");
    await working;
    expect(await service.updates.hold("fake")).toBe(0);
    expect(accounts()).toEqual([]);
    service.updates.release("fake");
  });

  test("an account signed in again stops the process on it, and not the one at work on the other", async () => {
    const { service, chat, open } = setup();
    const long = chat("1");
    const working = long.send("HOLD:build");
    await eventually(() => long.read().includes("On it."), 4_000, "the long prompt at work");
    await chat("2").send("push the fix");
    service.startAccountLogin("fake", "second", "ada");
    await eventually(() => service.processes.running("coder").length === 1, 10_000, "the second process stopped, for the next turn to start it with the new sign-in");
    expect(service.processes.running("coder").map((one) => one.account)).toEqual(["first"]);
    open("build");
    expect((await working).text).toBe("On it.Held: build");
    expect((await chat("2").send("and the tests")).text).toEndWith(`Mira: and the tests\n\n${CLOCK}`);
  });

  test("the agent's own sign-in made again stops the process on that account, and not the one at work on the other", async () => {
    const { service, agent, chat, open } = setup();
    await chat("1").send("LEAVES:download");
    await chat("2").send("push the fix");
    const long = chat("2");
    const working = long.send("HOLD:build");
    await eventually(() => long.read().includes("On it."), 4_000, "a prompt at work on the second account");
    service.startLogin(agent);
    await eventually(() => service.processes.running("coder").length === 1, 10_000, "the first process stopped");
    expect(service.processes.running("coder").map((one) => one.account)).toEqual(["second"]);
    open("build");
    expect((await working).text).toBe("On it.Held: build");
  });

  test("the use its CLI says is that of the account each process is on", async () => {
    const { service, row, agent, chat, open } = setup({ limited: "", env: { FAKE_USE: JSON.stringify({ "tok-first": 0.93, "tok-second": 0.2 }) }, external: { moveAt: 90 } });
    const long = chat("1");
    const working = long.send("HOLD:build");
    await eventually(() => long.read().includes("On it."), 4_000, "the long prompt at work");
    await chat("2").send("push the fix");
    await chat("2").send("and the tests");
    const used = async (account: string) => (await service.useOf(row, account, [agent])).seen?.use.limits[0]?.windows[0]?.usedPercent;
    expect([await used("first"), await used("second")]).toEqual([93, 20]);
    open("build");
    await working;
  });

  test("put to sleep, or its pack changed: both are stopped", async () => {
    const { service, chat } = setup();
    await chat("1").send("LEAVES:download");
    await chat("2").send("push the fix");
    expect(service.processes.running("coder")).toHaveLength(2);
    await service.stop("coder");
    expect(service.processes.running("coder")).toEqual([]);
  });
});
