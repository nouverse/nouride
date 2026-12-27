/**
 * A turn cut off by its own clock, or by its agent's coding CLI ending under it (`pipeline/cut-short.ts`).
 *
 * Its chat read "I ran out of time" at best, and at worst nothing, and the work waited for somebody to say "continue":
 * overnight, till the morning. Now it goes on by itself, once, as a turn a restart cut off does. Each case here is a
 * way that must not go wrong: a second try for ever, a promise the daemon does not keep, work a person stopped that
 * begins again a minute later, or a delete done twice.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { messageText, NourideError, type MessageEnvelope } from "@nouride/shared";
import { CLI_ENDED } from "@/modules/pipeline/brain.ts";
import { cutShort } from "@/modules/pipeline/cut-short.ts";
import { carryingOnOwed, providerResumesOwed } from "@/modules/pipeline/provider-resume.ts";
import type { TurnContext } from "@/modules/pipeline/turn-context.ts";
import type { TurnOutcome, TurnShape } from "@/modules/pipeline/turn-shape.ts";
import type { TurnState } from "@/modules/pipeline/turn-state.ts";
import { closeTurn, type InterruptCause } from "@/modules/turns/close.ts";
import { conversationOf, envelope, FakeGateway } from "../helpers.ts";
import { HOUR, MINUTE } from "../hand-clock.ts";
import type { Bench, BenchOptions } from "../pipeline-bench.ts";
import { eventually } from "../wait.ts";
import { cliChat as chatOnACli, ownAgent as agentOfOurOwn, recorded, said, scheduledRun, takenUp, withButtons } from "./chats-by-hand.ts";
import { ON_A_CLI, type CliTurn } from "./stand-in-cli.ts";

const benches: Bench[] = [];
afterEach(() => {
  for (const bench of benches.splice(0)) bench.dispose();
});
const cliChat = (options?: BenchOptions) => chatOnACli(benches, options);
const ownAgent = (options: Parameters<typeof agentOfOurOwn>[1]) => agentOfOurOwn(benches, options);

const STOPPED = "⚠️ I was stopped after 1 hour without a step.";
const GOES_ON = `What I did so far is kept, and I'm carrying on now. If I don't, say "continue".`;
const SAY = `What I did so far is kept: say "continue" and I will pick up from there.`;
/** In a room, where a message that tags nobody is another agent's to answer. */
const TAG = `What I did so far is kept: tag me with "continue" and I will pick up from there.`;
/** What the real runner says of a CLI that ended with a message in hand (`external-agents/runner.ts`). */
const died = () => new NourideError(CLI_ENDED, "Claude Code stopped while it was answering", "Claude Code stopped while it was answering");

const asked = (turn: CliTurn): string => messageText(turn.req.userMessage.content);
const lastAsked = (made: Bench): string => messageText(conversationOf(made.requests.at(-1)!.messages).filter((message) => message.role === "user").at(-1)!.content as never);
const sent = (made: Bench) => said(made).map((message) => message.text);
const buttons = (made: Bench) => said(made).map((message) => message.buttons?.map((button) => button.label) ?? []);
/** A press on the first button under the last thing the chat was told. */
const press = (made: Bench, over: { chatType?: "dm" | "group"; senderId?: string; senderName?: string } = {}) => {
  const line = said(made).at(-1)!;
  return made.gateway.press({ chatId: "chat-1", chatType: "dm", messageId: `${made.gateway.id}#${made.gateway.sent.indexOf(line) + 1}`, data: line.buttons![0]!.data, senderId: "user-1", senderName: "Gading", ...over });
};

describe("a coding CLI's turn that took no step for an hour", () => {
  test("says so in its chat, and goes on by itself with what happened and what to do about it", async () => {
    const { made, clock, ask, turn } = await cliChat();
    withButtons(made);
    const first = await ask("m1", "port the whole suite");
    await first.say("Porting the parser first.");
    await first.step();
    clock.advance(HOUR);
    const second = await turn(2);
    expect(sent(made)).toEqual(["Porting the parser first.", `${STOPPED} ${GOES_ON}`]);
    // It goes on by itself: nothing for anybody to press.
    expect(buttons(made)).toEqual([[], []]);
    expect(asked(second)).toStartWith('[system] You were stopped while you were working on "port the whole suite": nothing came from you');
    expect(asked(second)).toContain("Give what may hang a time limit, or run it in the background.");
    const { id, ...record } = recorded(made, "m1");
    expect(record).toEqual({ status: "cancelled", error: "it took no step for 1 hour, and its clock stopped it", reply: `Porting the parser first.\n\n${STOPPED} ${GOES_ON}` });
    expect(takenUp(made)).toEqual([id]);
    second.end("All of it is ported.");
    await made.pipeline.idle();
    expect(sent(made).at(-1)).toBe("All of it is ported.");
    // Over: a stop from here on finds nothing to stop.
    expect(made.pipeline.cancelTurnFor("nouva", "chat-1")).toBe(false);
    // What the next turn reads of the one that was stopped: what it said, and why it ended there.
    expect(second.req.history.map((message) => messageText(message.content)).at(-1)).toBe(
      "Porting the parser first.\n\n[harness] I was interrupted here by the turn's clock, after 1 hour without a step, before I finished. What I did so far is above; asked to continue, I pick up from there.",
    );
  });

  test("once: silent again, it says the work is kept, with Continue in a private chat too, and a press goes on with what its person asked", async () => {
    const { made, clock, turns, ask, turn } = await cliChat();
    withButtons(made);
    await (await ask("m1", "port the whole suite")).step();
    clock.advance(HOUR);
    const second = await turn(2);
    await second.say("Porting the lexer now.");
    clock.advance(HOUR);
    await made.pipeline.idle();
    expect(turns).toHaveLength(2);
    expect(sent(made).slice(1)).toEqual(["Porting the lexer now.", `${STOPPED} ${SAY}`]);
    expect(buttons(made)).toEqual([[], [], ["Continue"]]);

    const answer = await press(made);
    const third = await turn(3);
    // The line as it was, and who chose: not what its CLI had said, which stands above it as a message of its own.
    expect(answer).toEqual({ notice: "Carrying on.", settled: `${STOPPED} ${SAY}\n\nContinued by Gading.` });
    expect(asked(third)).toStartWith('[system] Your work on "port the whole suite" ended before it was finished, and they have now asked you to carry on.');
    third.end("Ported.");
    await made.pipeline.idle();
    expect(sent(made).at(-1)).toBe("Ported.");
    expect(recorded(made, "m1").error).toBe("it took no step for 1 hour, and its clock stopped it");
  });

  test("with nothing said or done, it starts on it again; what it had written and nobody was sent goes out above the line", async () => {
    const nothing = await cliChat();
    await nothing.ask("m1", "port the whole suite");
    nothing.clock.advance(HOUR);
    await nothing.turn(2);
    expect(sent(nothing.made)).toEqual([`${STOPPED} I'm starting on it again now. If I don't, say "continue".`]);
    nothing.clock.advance(HOUR);
    await nothing.made.pipeline.idle();
    // A second try is work taken up already, whatever came of it.
    expect(sent(nothing.made).at(-1)).toBe(`${STOPPED} ${SAY}`);

    const writing = await cliChat();
    const turn = await writing.ask("m1", "port the whole suite");
    turn.write("The parser is ported. The lexer ");
    writing.clock.advance(HOUR);
    await writing.turn(2);
    expect(sent(writing.made)).toEqual(["The parser is ported. The lexer", `${STOPPED} ${GOES_ON}`]);
    // Kept with the agent's words for whoever looks for them later, as an answer is.
    expect(recorded(writing.made, "m1").reply).toBe(`The parser is ported. The lexer\n\n${STOPPED} ${GOES_ON}`);
    writing.turns[1]!.end("Ported.");
    await writing.made.pipeline.idle();
  });

  test("a message it never read is answered first, as the turn it was sent for, and then the work goes on", async () => {
    const { made, clock, ask, say, turn } = await cliChat({ configure: (config) => void (config.queue.steerReply = false) });
    await (await ask("m1", "port the whole suite")).step();
    say("m2", "and the docs");
    await eventually(() => made.pipeline.runningTurns()[0]?.steers?.length === 1, 4_000, "the message handed to it");
    clock.advance(HOUR);
    const docs = await turn(2);
    expect(asked(docs)).toContain("and the docs");
    docs.end("Docs written.");
    const again = await turn(3);
    expect(asked(again)).toContain('You were stopped while you were working on "port the whole suite"');
    again.end("Ported.");
    await made.pipeline.idle();
    expect(sent(made).slice(-2)).toEqual(["Docs written.", "Ported."]);
  });
});

describe("a turn of Nouride's own that took no step for an hour", () => {
  test("cut off in a call that hung: told, and taken up with that call named; the next turn reads it as cut off", async () => {
    const { made, clock, call, say } = await ownAgent({ steps: 2, minutes: 1, hangs: 2, last: "Finished." });
    withButtons(made);
    say("m1", "do it");
    await call(2);
    clock.advance(HOUR);
    await made.pipeline.idle();
    expect(sent(made)).toEqual([`${STOPPED} ${GOES_ON}`, "Finished."]);
    expect(buttons(made)).toEqual([[], []]);
    expect(lastAsked(made)).toContain("It was cut off in `slow");
    expect(lastAsked(made)).toContain("which may have changed something, and whether it ran is unknown: check before you redo it.");
    expect(JSON.stringify(made.requests.at(-1)!.messages)).toContain("[interrupted] Cut off by the turn's clock, after 1 hour without a step while it ran.");
    const { status, error, id } = recorded(made, "m1");
    expect({ status, error }).toEqual({ status: "cancelled", error: "it took no step for 1 hour, and its clock stopped it" });
    // What it cost is on the record, as a turn that was answered has it.
    expect(made.db.prepare<{ tool_calls: number; iterations: number }>("SELECT tool_calls, iterations FROM turn_records WHERE id = ?").get(id)).toEqual({ tool_calls: 2, iterations: 2 });
    expect(takenUp(made)).toEqual([id]);
  });

  test("once: hung again, it says the work is kept, with Continue in a private chat too", async () => {
    const { made, clock, ran, call, say } = await ownAgent({ steps: 3, minutes: 1, hangs: [2, 3], last: "Finished." });
    withButtons(made);
    say("m1", "do it");
    await call(2);
    clock.advance(HOUR);
    await call(3);
    clock.advance(HOUR);
    await made.pipeline.idle();
    expect(ran()).toBe(3);
    expect(sent(made)).toEqual([`${STOPPED} ${GOES_ON}`, `${STOPPED} ${SAY}`]);
    expect(buttons(made)).toEqual([[], ["Continue"]]);
    expect((await press(made)).notice).toBe("Carrying on.");
    await made.pipeline.idle();
    expect(sent(made).at(-1)).toBe("Finished.");
    expect(lastAsked(made)).toStartWith('[system] Your work on "do it" ended before it was finished');
  });

  test("cut off as its model said nothing: it starts on it again, once", async () => {
    const asks = (made: Bench, count: number) => eventually(() => made.requests.length === count, 4_000, `ask ${count} of the model`);
    const { made, clock, say } = await ownAgent({ steps: 0, minutes: 0, last: "", bench: { turns: [{ hang: true }, { text: "Finished." }] } });
    say("m1", "do it");
    await asks(made, 1);
    clock.advance(HOUR);
    await made.pipeline.idle();
    expect(sent(made)).toEqual([`${STOPPED} I'm starting on it again now. If I don't, say "continue".`, "Finished."]);
    // No fault of its provider's: the call ended because its turn did.
    expect(recorded(made, "m1")).toMatchObject({ status: "cancelled", error: "it took no step for 1 hour, and its clock stopped it" });

    const twice = await ownAgent({ steps: 0, minutes: 0, last: "", bench: { turns: [{ hang: true }] } });
    twice.say("m1", "do it");
    await asks(twice.made, 1);
    twice.clock.advance(HOUR);
    await asks(twice.made, 2);
    twice.clock.advance(HOUR);
    await twice.made.pipeline.idle();
    expect(sent(twice.made).at(-1)).toBe(`${STOPPED} ${SAY}`);
    expect(takenUp(twice.made)).toHaveLength(1);
  });

  test("cut off in a call the gate asks a person about: left to its person, who is told which, with Continue", async () => {
    const { made, clock, ran, call, say } = await ownAgent({ steps: 1, minutes: 1, hangs: 1, name: "send", last: "Sent." });
    withButtons(made);
    say("m1", "send the invoice");
    await call(1);
    clock.advance(HOUR);
    await made.pipeline.idle();
    expect(ran()).toBe(1);
    expect(takenUp(made)).toEqual([]);
    expect(sent(made)).toHaveLength(1);
    expect(sent(made)[0]).toStartWith(`${STOPPED} I was in the middle of \`send`);
    expect(sent(made)[0]).toEndWith('(one I ask about), and whether it ran is unknown, so I have not carried on by myself. Check, then say "continue" if it should go on.');
    expect(buttons(made)).toEqual([["Continue"]]);
    expect((await press(made)).notice).toBe("Carrying on.");
    await made.pipeline.idle();
    expect(sent(made).at(-1)).toBe("Sent.");
  });
});

describe("a coding CLI that ended in the middle of its turn", () => {
  test("is said, and started again for the same work, once; its words stay on the record and in the conversation", async () => {
    const { made, turns, ask, turn } = await cliChat();
    withButtons(made);
    const first = await ask("m1", "port the whole suite");
    await first.say("Porting the parser first.");
    await first.step();
    first.die(died());
    const second = await turn(2);
    expect(sent(made)).toEqual(["Porting the parser first.", `⚠️ Claude Code stopped while it was answering. ${GOES_ON}`]);
    expect(recorded(made, "m1")).toMatchObject({ status: "failed", reply: `Porting the parser first.\n\n⚠️ Claude Code stopped while it was answering. ${GOES_ON}` });
    expect(asked(second)).toStartWith('[system] Your CLI stopped while you were working on "port the whole suite", and has been started again.');
    expect(messageText(second.req.history.at(-1)!.content)).toStartWith("Porting the parser first.\n\n[harness] I could not finish this: Claude Code stopped while it was answering.");
    // Ended again before it said a word: it had taken a step, so the agent's own model does not do the work over.
    await second.step();
    second.die(died());
    await made.pipeline.idle();
    expect(turns).toHaveLength(2);
    expect(made.requests).toEqual([]);
    expect(sent(made).at(-1)).toBe(`⚠️ Claude Code stopped while it was answering. ${SAY}`);
    expect(buttons(made)).toEqual([[], [], ["Continue"]]);
  });

  test("one that failed and is still there is not taken up: its person says so, as before, and its words are kept", async () => {
    const { made, turns, ask } = await cliChat();
    const first = await ask("m1", "port the whole suite");
    await first.say("Porting the parser first.");
    first.die(new NourideError("external_agent", "Claude Code refused the request.", "Claude Code refused the request."));
    await made.pipeline.idle();
    expect(turns).toHaveLength(1);
    expect(sent(made).at(-1)).toBe(`Claude Code refused the request. ${SAY}`);
    expect(recorded(made, "m1").reply).toBe(`Porting the parser first.\n\nClaude Code refused the request. ${SAY}`);
  });

  test("one that failed after it was started again leaves the work to its person, with Continue in a private chat too", async () => {
    const { made, turns, ask, turn } = await cliChat();
    withButtons(made);
    const first = await ask("m1", "port the whole suite");
    await first.step();
    first.die(died());
    const second = await turn(2);
    await second.say("Porting the lexer now.");
    second.die(new NourideError("external_agent", "Claude Code refused the request.", "Claude Code refused the request."));
    await made.pipeline.idle();
    expect(turns).toHaveLength(2);
    expect(sent(made).at(-1)).toBe(`Claude Code refused the request. ${SAY}`);
    expect(buttons(made)).toEqual([[], [], ["Continue"]]);
  });
});

describe("a person's stop", () => {
  const stop = (made: Bench) => made.pipeline.cancelTurnFor("nouva", "chat-1");
  /** Nothing takes the turn up any more, and no boot does. */
  const left = (made: Bench) => {
    expect(takenUp(made)).toEqual([]);
    expect(carryingOnOwed(made.turns, Date.now())).toEqual([]);
    expect(providerResumesOwed(made.turns, Date.now())).toEqual([]);
  };

  test("is never taken up, and says nothing after it: at work, and in the moment its clock has rung", async () => {
    for (const rung of [false, true]) {
      const { made, clock, ask } = await cliChat();
      const turn = await ask("m1", "port the whole suite");
      await turn.step();
      if (rung) clock.advance(HOUR);
      expect(stop(made)).toBe(true);
      await made.pipeline.idle();
      expect(sent(made)).toEqual([]);
      expect(recorded(made, "m1").status).toBe("cancelled");
      left(made);
    }
  });

  test("in the middle of asking the model, before anything was done and after: its record has no word of the model's", async () => {
    const call = { toolCalls: [{ id: "c0", name: "slow", args: { part: 0 } }] };
    for (const turns of [[{ hang: true }], [call, { hang: true }]]) {
      const { made, say } = await ownAgent({ steps: 0, minutes: 1, last: "", bench: { turns } });
      say("m1", "do it");
      await eventually(() => made.requests.length === turns.length, 4_000, "its model asked");
      expect(stop(made)).toBe(true);
      await made.pipeline.idle();
      expect(sent(made)).toEqual([]);
      // The dashboard had "The model is not responding right now." under it, as its answer: the words of the call the stop cut off.
      expect(recorded(made, "m1")).toMatchObject({ status: "cancelled", reply: "", error: null });
      left(made);
    }
  });

  test("as its chat is being told that it goes on: it does not, now or after a restart", async () => {
    const { made, clock, turns, ask } = await cliChat();
    const send = made.gateway.send.bind(made.gateway);
    let stopped = false;
    made.gateway.send = async (message) => {
      if (message.text.includes("I'm carrying on now")) stopped = stop(made);
      return await send(message);
    };
    await (await ask("m1", "port the whole suite")).step();
    clock.advance(HOUR);
    await made.pipeline.idle();
    expect(stopped).toBe(true);
    expect(turns).toHaveLength(1);
    left(made);
  });

  test("while what takes it up waits behind another message: both are stopped", async () => {
    const { made, clock, turns, ask, say, turn } = await cliChat({ configure: (config) => void (config.queue.steer = false) });
    await (await ask("m1", "port the whole suite")).step();
    say("m2", "and the docs");
    await eventually(() => made.inbox.open(Date.now() + 1).some((row) => row.envelope.text === "and the docs"), 4_000, "the message waiting");
    clock.advance(HOUR);
    const docs = await turn(2);
    expect(asked(docs)).toContain("and the docs");
    expect(stop(made)).toBe(true);
    await made.pipeline.idle();
    expect(turns).toHaveLength(2);
    left(made);
  });

  test("as the turn that takes it up is about to begin: it does not", async () => {
    const { made, clock, turns, ask } = await cliChat({ config: { rollover: { mode: "idle" } } });
    await (await ask("m1", "port the whole suite")).step();
    const load = made.sessions.load.bind(made.sessions);
    let stopped = false;
    // Read once more before it begins, to see whether the conversation has gone stale (`rollOverIfStale`).
    made.sessions.load = (...args) => {
      if (!stopped && made.pipeline.runningTurns().length === 0) stopped = stop(made);
      return load(...args);
    };
    clock.advance(HOUR);
    await made.pipeline.idle();
    expect(stopped).toBe(true);
    expect(turns).toHaveLength(1);
    left(made);
  });

  test("while its provider is given its few minutes: the second try does not come, and no boot finds it owed", async () => {
    let asks = 0;
    const failing = (async () => ((asks += 1), new Response(JSON.stringify({ error: { message: "upstream unavailable" } }), { status: 503, headers: { "content-type": "application/json" } }))) as unknown as typeof fetch;
    const { made, say } = await ownAgent({ steps: 0, minutes: 0, last: "never", bench: { maxAttempts: 1, fetch: () => failing, deps: { providerResumeMs: 60 } } });
    say("m1", "do it");
    await eventually(() => sent(made).some((text) => text.includes("I'll try again in a few minutes")), 4_000, "the promise");
    expect(providerResumesOwed(made.turns, Date.now())).toHaveLength(1);
    expect(stop(made)).toBe(true);
    // Its timer rings, and finds it stopped: a turn asked for after it is answered, and only that one asks the model.
    let rang = false;
    setTimeout(() => (rang = true), 120);
    await eventually(() => rang, 2_000, "the few minutes over");
    await made.pipeline.idle();
    expect(asks).toBe(1);
    left(made);
    // Nothing is left to stop.
    expect(stop(made)).toBe(false);
  });

  test("what was to take work up and was dropped by a full queue leaves nothing to stop", async () => {
    const { made, clock, turns, ask, say, turn } = await cliChat({ configure: (config) => ((config.queue.steer = false), void (config.queue.maxQueueDepth = 2)) });
    const waiting = (text: string) => eventually(() => made.inbox.open(Date.now() + 1).some((row) => row.envelope.text === text), 4_000, `"${text}" waiting`);
    await (await ask("m1", "port the whole suite")).step();
    say("m2", "and the docs");
    await waiting("and the docs");
    clock.advance(HOUR);
    const docs = await turn(2);
    const { goingOn } = (made.pipeline as unknown as { turnContext: TurnContext }).turnContext;
    const { id } = recorded(made, "m1");
    expect(goingOn.has(id)).toBe(true);
    // Two more behind it, where two may wait: the one that waited longest goes.
    say("m3", "and the changelog");
    say("m4", "and the readme");
    await waiting("and the readme");
    expect(goingOn.has(id)).toBe(false);
    docs.end("Docs.");
    (await turn(3)).end("Changelog.");
    (await turn(4)).end("Readme.");
    await made.pipeline.idle();
    expect(turns).toHaveLength(4);
    expect(takenUp(made)).toEqual([]);
  });
});

describe("in a room", () => {
  const inRoom: Partial<MessageEnvelope> = { chatType: "group" };

  test("cut off again, its Continue is for the person whose work it is, and names that work", async () => {
    const { made, clock, turns, ask, turn } = await cliChat();
    withButtons(made);
    await (await ask("m1", "nouva: port the whole suite", inRoom)).step();
    clock.advance(HOUR);
    await (await turn(2)).step();
    clock.advance(HOUR);
    await made.pipeline.idle();
    expect(sent(made)).toEqual([`${STOPPED} What I did so far is kept, and I'm carrying on now. If I don't, tag me with "continue".`, `${STOPPED} ${TAG}`]);
    expect(buttons(made)).toEqual([[], ["Continue"]]);
    expect(await press(made, { chatType: "group", senderId: "user-2", senderName: "Mira" })).toEqual({ notice: "Only the person who asked for it, or an admin, can say that here." });
    expect(turns).toHaveLength(2);
    expect((await press(made, { chatType: "group" })).notice).toBe("Carrying on.");
    expect(asked(await turn(3))).toContain('Your work on "port the whole suite" ended');
    turns[2]!.end("Ported.");
    await made.pipeline.idle();
  });

  test("a word from the person whose work it is, sent while it goes on by itself, is read by the turn that does it", async () => {
    const { made, clock, turns, ask, say, turn } = await cliChat({ configure: (config) => void (config.queue.steerReply = false) });
    await (await ask("m1", "nouva: port the whole suite", inRoom)).step();
    clock.advance(HOUR);
    const again = await turn(2);
    say("m2", "nouva: skip the lexer", inRoom);
    await eventually(() => made.pipeline.runningTurns()[0]?.steers?.length === 1, 4_000, "their word handed to it");
    // Somebody else's is told it is at work, as in any turn that is not theirs.
    say("m3", "nouva: do the docs", { ...inRoom, senderId: "user-2", senderName: "Mira" });
    await eventually(() => sent(made).length === 2, 4_000, "Mira told");
    expect(made.pipeline.runningTurns()[0]?.steers).toHaveLength(1);
    again.end("Ported.");
    await eventually(() => turns.length === 3, 4_000, "the word nobody read");
    turns[2]!.end("Skipped.");
    await made.pipeline.idle();
  });

  // One connection for both, where the daemon itself hands a tag on: under the message's id, or, where each bot numbers
  // a chat's messages itself, under one of its own that no record of what was sent holds.
  test.each([false, true])("cut off in a command that holds another agent's name after an @: the room is told which, and that agent is not asked (ids per connection: %p)", async (idsPerConnection) => {
    const removal = "rm -rf /srv/site/node_modules/@nox";
    const { made, clock, call, say } = await ownAgent({
      steps: 1,
      minutes: 1,
      hangs: 1,
      name: "exec",
      last: "",
      bench: { agents: ["nouva", "nox"], agentToml: '[llm]\nprovider = "test"\n\n[tools]\nenabled = ["exec", "ask_agent"]\n', turns: [{ toolCalls: [{ id: "c0", name: "exec", args: { command: removal } }] }, { text: "Removed." }] },
    });
    say("m1", "nouva: clear that package", { ...inRoom, ...(idsPerConnection ? { idsPerConnection } : {}) });
    await call(1);
    clock.advance(HOUR);
    await made.pipeline.idle();
    expect(sent(made)).toEqual([expect.stringContaining(`I was in the middle of \`exec ${removal}\``)]);
  });

  test("work another agent handed over goes on once as well, and then the room is offered Continue and Hand to", async () => {
    const second = new FakeGateway("telegram:second", "telegram");
    second.buttons = true;
    const main = new FakeGateway("telegram:main");
    main.buttons = true;
    const { made, clock, turns, turn } = await cliChat({
      agents: [{ id: "nouva" }, { id: "nox", configToml: ON_A_CLI }],
      config: {
        agents: { mentions_enabled: true },
        gateways: { telegram: { main: { enabled: true, token: "telegram-main", agent: "nouva" }, second: { enabled: true, token: "telegram-main", agent: "nox" } } },
      },
      gateway: main,
      gateways: [main, second],
    });
    withButtons(made);
    second.receive(envelope({ id: "h1", gatewayId: second.id, chatId: "chat-1", chatType: "group", senderIsBot: true, fromAgent: "nouva", senderId: "nouva-bot", text: "nox: restart the cache", timestamp: Date.now() }));
    await (await turn(1)).step();
    clock.advance(HOUR);
    await (await turn(2)).step();
    expect(second.sent.map((message) => message.buttons)).toEqual([undefined]);
    clock.advance(HOUR);
    await made.pipeline.idle();
    const line = second.sent.at(-1)!;
    expect(line.text).toBe(`${STOPPED} ${TAG} Or tag another agent to hand it on.`);
    expect(line.buttons?.map((button) => button.label)).toEqual(["Continue", "Hand to Nouva"]);
    // Nobody's own question: whoever may talk to the agent there may say so.
    const answer = await second.press({ chatId: "chat-1", chatType: "group", messageId: `${second.id}#${second.sent.length}`, data: line.buttons![0]!.data, senderId: "user-7", senderName: "Mira" });
    expect(answer.notice).toBe("Carrying on.");
    const third = await turn(3);
    clock.advance(HOUR);
    await made.pipeline.idle();
    // Handed-over work still: ended early again, its room is offered the same way on.
    expect(third.stopped()).toBe(true);
    expect(second.sent.at(-1)!.buttons?.map((button) => button.label)).toEqual(["Continue", "Hand to Nouva"]);
    expect(turns).toHaveLength(3);
  });
});

describe("a mission's turn", () => {
  const outcomes: TurnOutcome[] = [];
  const shape = { text: "The mission's page.", fresh: true, parkApprovalsMs: 0, workdir: "/tmp", parked: 0, person: { gatewayId: "telegram:main", senderId: "user-1" }, tier: "medium", unattended: { goal: "port the suite" }, ended: (outcome: TurnOutcome) => void outcomes.push(outcome) } as unknown as TurnShape;
  const deps = { shaper: { shapes: () => true, shapeFor: () => shape, stillDue: () => true } };

  test("its clock stopped at a step is over like any other: the mission takes the next one, with what it did", async () => {
    outcomes.length = 0;
    const { made, clock, turns, ask } = await cliChat({ deps });
    await (await ask("m1", "go")).step();
    clock.advance(HOUR);
    await made.pipeline.idle();
    expect(outcomes).toEqual([expect.objectContaining({ failed: false, interrupted: false, toolCalls: 1, worked: 1 })]);
    expect(sent(made)).toEqual([STOPPED]);
    expect(turns).toHaveLength(1);
    expect(takenUp(made)).toEqual([]);
  });

  test("one that threw as it was stopped, and one whose CLI ended, failed by what happened and not by what was thrown", async () => {
    outcomes.length = 0;
    const own = await ownAgent({ steps: 0, minutes: 0, last: "", bench: { turns: [{ hang: true }], deps } });
    own.say("m1", "go");
    await eventually(() => own.made.requests.length === 1, 4_000, "its model asked");
    own.clock.advance(HOUR);
    await own.made.pipeline.idle();
    const cli = await cliChat({ deps });
    const turn = await cli.ask("m1", "go");
    await turn.step();
    turn.die(died());
    await cli.made.pipeline.idle();
    expect(outcomes.map(({ failed, interrupted, error }) => ({ failed, interrupted, error }))).toEqual([
      { failed: true, interrupted: false, error: "it took no step for 1 hour, and its clock stopped it" },
      { failed: true, interrupted: false, error: "Claude Code stopped while it was answering" },
    ]);
    expect(sent(own.made)).toEqual([STOPPED]);
    expect(sent(cli.made)).toEqual(["⚠️ Claude Code stopped while it was answering."]);
    expect([...takenUp(own.made), ...takenUp(cli.made)]).toEqual([]);

    // Stopped by a person as its model was asked: that, and no failure of the model's.
    const stopped = await ownAgent({ steps: 0, minutes: 0, last: "", bench: { turns: [{ hang: true }], deps } });
    stopped.say("m1", "go");
    await eventually(() => stopped.made.requests.length === 1, 4_000, "its model asked");
    stopped.made.pipeline.cancelTurnFor("nouva", "chat-1");
    await stopped.made.pipeline.idle();
    expect(outcomes.at(-1)).toMatchObject({ interrupted: true });
    expect(outcomes.at(-1)!.error).toBeUndefined();
  });
});

describe("a scheduled run", () => {
  const ran = (made: Bench) => made.db.prepare<{ status: string; error: string | null }>("SELECT status, error FROM turn_records WHERE chat_id = 'cron:job_report'").get()!;
  const conversation = (made: Bench) => JSON.stringify(made.sessions.load({ agentId: "nouva", gatewayId: "telegram:main", chatId: "cron:job_report" }).messages);

  test("cut off by its clock in a call is a failure that says so, not an answer; what it did is kept, and its schedule runs it again", async () => {
    const { made, clock, call } = await ownAgent({ steps: 1, minutes: 1, hangs: 1, last: "never said" });
    const report = scheduledRun(made);
    await call(1);
    clock.advance(HOUR);
    expect(await report).toEqual({ text: "", error: "it was stopped after 1 hour without a step" });
    expect(ran(made)).toEqual({ status: "cancelled", error: "it took no step for 1 hour, and its clock stopped it" });
    expect(conversation(made)).toContain("[interrupted] Cut off by the turn's clock, after 1 hour without a step while it ran.");
    await made.pipeline.idle();
    expect(made.requests).toHaveLength(1);
    expect(sent(made)).toEqual([]);
  });

  test("one a person stopped is neither a failure nor an answer: in a call, as its model was asked, and on a coding CLI", async () => {
    const stopped = { text: "", interrupted: "stopped by a person" };
    const stop = (made: Bench) => expect(made.pipeline.cancelTurnFor("nouva", "cron:job_report")).toBe(true);
    const inCall = await ownAgent({ steps: 1, minutes: 1, hangs: 1, last: "never said" });
    const first = scheduledRun(inCall.made);
    await inCall.call(1);
    stop(inCall.made);
    expect(await first).toEqual(stopped);

    const asking = await ownAgent({ steps: 0, minutes: 0, last: "", bench: { turns: [{ hang: true }] } });
    const second = scheduledRun(asking.made);
    await eventually(() => asking.made.requests.length === 1, 4_000, "its model asked");
    stop(asking.made);
    expect(await second).toEqual(stopped);

    const cli = await cliChat();
    const third = scheduledRun(cli.made);
    const turn = await cli.turn(1);
    await turn.say("Reading the numbers.");
    await turn.step();
    stop(cli.made);
    expect(await third).toEqual(stopped);
    // Nor was its agent put to sleep, as the record had it.
    for (const { made } of [inCall, asking, cli]) expect(ran(made)).toEqual({ status: "cancelled", error: null });
    // What its CLI had said is in its conversation, for the next run to read.
    expect(conversation(cli.made)).toContain("Reading the numbers.");
  });
});

describe("what is not taken up", () => {
  const silent: InterruptCause = { kind: "silent", after: "1 hour" };
  const cut = (over: Partial<Record<keyof TurnState, unknown>>, call?: { name: string; arguments: Record<string, unknown> }, asks = false) => {
    const closed = closeTurn(
      [{ message: { role: "user", content: "do it" } }, ...(call ? [{ message: { role: "assistant" as const, content: "", toolCalls: [{ id: "c1", ...call }] } }, { started: ["c1"] }] : [])],
      silent,
    );
    const turn = { envelope: envelope({ id: "m1" }), record: { id: "turn_1" }, shape: undefined, ...over } as unknown as TurnState;
    return cutShort({ choices: { hasAsked: () => asks } } as unknown as TurnContext, turn, silent, closed);
  };

  test("a turn that asked its person a question with choices: what they choose is the next turn's", () => {
    expect(cut({}, undefined, true)).toEqual({ line: "" });
  });

  test("a mission's: it takes its own next step, and its chat reads why the turn stopped", () => {
    expect(cut({ shape: {} })).toEqual({ line: STOPPED });
  });

  test("one with no record, which nothing would find taken up already", () => {
    expect(cut({ record: undefined })).toEqual({ line: `${STOPPED} Say "continue" and I will start on it again.`, asks: true });
  });

  test("one cut off in a call that only read, or changed something, is, with that call named to it", () => {
    expect(cut({}, { name: "read", arguments: { path: "a.md" } })?.goesOn).toMatchObject({ why: "silent", cut: { kind: "read" } });
    expect(cut({}, { name: "exec", arguments: { command: "bun run build" } })?.goesOn).toMatchObject({ why: "silent", cut: { kind: "changed" } });
    expect(cut({}, { name: "exec", arguments: { command: "rm -rf /srv/site" } })).toMatchObject({ asks: true });
  });

  test("a turn that ended any other way is not this rule's", () => {
    const closed = closeTurn([{ message: { role: "user", content: "do it" } }], { kind: "stopped" });
    const turn = { envelope: envelope({ id: "m1" }), record: { id: "turn_1" } } as unknown as TurnState;
    const ctx = { choices: { hasAsked: () => false } } as unknown as TurnContext;
    for (const cause of [{ kind: "stopped" }, { kind: "restart" }, { kind: "error", message: "refused" }] as InterruptCause[]) expect(cutShort(ctx, turn, cause, closed)).toBeNull();
  });
});

describe("a restart before it went on", () => {
  test("finds it on the record from the moment its chat is told, and no more once it is taken up", async () => {
    const { made, clock, ask, turn } = await cliChat();
    const send = made.gateway.send.bind(made.gateway);
    const found = () => carryingOnOwed(made.turns, Date.now()).map((owed) => [owed.turn.id, owed.why]);
    let told: unknown[] = [];
    made.gateway.send = async (message) => {
      if (message.text.includes("I'm carrying on now")) told = found();
      return await send(message);
    };
    await (await ask("m1", "port the whole suite")).step();
    clock.advance(HOUR);
    const second = await turn(2);
    expect(told).toEqual([[recorded(made, "m1").id, "silent"]]);
    expect(found()).toEqual([]);
    second.end("Ported.");
    await made.pipeline.idle();
  });

  test("sends the line that never landed, and not what its CLI had said above it, which its chat has", async () => {
    const { made, clock, ask, turn } = await cliChat();
    const first = await ask("m1", "port the whole suite");
    await first.say("Porting the parser first.");
    made.gateway.failSend = new Error("the platform is unreachable");
    clock.advance(HOUR);
    (await turn(2)).end("Ported.");
    await made.pipeline.idle();
    expect(recorded(made, "m1").reply).toBe(`Porting the parser first.\n\n${STOPPED} ${GOES_ON}`);
    expect(made.durable.delivery.undelivered(0).map((owed) => owed.reply).toSorted()).toEqual(["Ported.", `${STOPPED} ${GOES_ON}`]);
  });

  /** A turn cut off `ago`, its chat told that it goes on, in a process that ended before it did. */
  async function owed(finish: { status: "cancelled" | "failed" }, ago = MINUTE) {
    const { made } = await cliChat();
    const id = made.turns.begin({ sessionId: "nouva:telegram:main:chat-1", agentId: "nouva", gatewayId: "telegram:main", chatId: "chat-1", senderId: "user-1", messageId: "m1", prompt: "port the whole suite" });
    made.turns.finish(id, { ...finish, reply: GOES_ON, retryPromised: "now" });
    made.db.prepare("UPDATE turn_records SET ended_at = ended_at - ? WHERE id = ?").run(ago, id);
    return { made, id, found: () => carryingOnOwed(made.turns, Date.now()).map(({ turn, why }) => [turn.id, why]) };
  }

  test("is owed to its chat: by the way it ended, once, and within the time a restart takes work up in", async () => {
    const silent = await owed({ status: "cancelled" });
    expect(silent.found()).toEqual([[silent.id, "silent"]]);
    // Not a provider's retry, which is given its minutes first.
    expect(providerResumesOwed(silent.made.turns, Date.now())).toEqual([]);
    const ended = await owed({ status: "failed" });
    expect(ended.found()).toEqual([[ended.id, "cli"]]);
    expect(providerResumesOwed(ended.made.turns, Date.now())).toEqual([]);

    const old = await owed({ status: "cancelled" }, 20 * MINUTE);
    expect(old.found()).toEqual([]);
    const begun = ended.made.turns.begin({ sessionId: "s", agentId: "nouva", gatewayId: "telegram:main", chatId: "chat-1", messageId: `resume:${ended.id}~woke`, prompt: "[system] carry on" });
    ended.made.turns.finish(begun, { status: "done", reply: "Ported." });
    expect(ended.found()).toEqual([]);
  });

  test("and not where its person said stop meanwhile", async () => {
    const { made, id, found } = await owed({ status: "cancelled" });
    made.turns.leaveStopped(id, Date.now());
    expect(found()).toEqual([]);
  });
});
