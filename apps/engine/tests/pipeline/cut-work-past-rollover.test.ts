/**
 * Work that was cut off is kept until it is gone on with, whatever `[rollover]` says of the conversation's age.
 *
 * Its chat is told "What I did so far is kept", and by the time somebody says to go on, or the daemon does so by itself,
 * the conversation may be past its hour: work stopped in the evening is gone on with in the morning. The message that
 * did so cleared the conversation first, as any message there would, and the agent was told to look above at nothing.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { messageText } from "@nouride/shared";
import { HOUR } from "../hand-clock.ts";
import { envelope } from "../helpers.ts";
import { pipelineBench, type Bench } from "../pipeline-bench.ts";
import { cliChat as chatOnACli, said, withButtons } from "./chats-by-hand.ts";
import type { CliTurn } from "./stand-in-cli.ts";

const benches: Bench[] = [];
afterEach(() => {
  for (const bench of benches.splice(0)) bench.dispose();
});
/** A conversation is cleared six hours after its last word. */
const PAST_SIX_HOURS = { config: { rollover: { mode: "idle", idle_minutes: 360 } } };
const chat = () => chatOnACli(benches, PAST_SIX_HOURS);

/** The night passes: the conversation was last written yesterday. */
const nightPasses = (made: Bench) => void made.db.prepare("UPDATE sessions SET updated_at = updated_at - ?").run(12 * HOUR);
/** What its agent has in front of it as a turn begins. */
const above = (turn: CliTurn): string => turn.req.history.map((message) => messageText(message.content)).join("\n");

/** Work that got as far as one step and was stopped by its clock twice: from there it is its person's to go on with. */
async function cutTwice() {
  const it = await chat();
  withButtons(it.made);
  const first = await it.ask("m1", "port the whole suite");
  await first.say("Porting the parser first.");
  it.clock.advance(HOUR);
  const second = await it.turn(2);
  await second.say("Porting the lexer now.");
  it.clock.advance(HOUR);
  await it.made.pipeline.idle();
  expect(said(it.made).at(-1)!.text).toContain(`What I did so far is kept: say "continue"`);
  return it;
}

describe("work that was cut off, gone on with when its conversation is past its hour", () => {
  test("by the daemon itself", async () => {
    const { made, clock, ask, turn } = await chat();
    const first = await ask("m1", "port the whole suite");
    await first.say("Porting the parser first.");
    // Written as the turn is closed, and old by the time it is taken up: a plan's limit, or a night of no provider.
    const save = made.sessions.save.bind(made.sessions);
    made.sessions.save = (...args) => (save(...args), nightPasses(made));
    clock.advance(HOUR);
    const second = await turn(2);
    expect(above(second)).toContain("Porting the parser first.");
    second.end("Ported.");
    await made.pipeline.idle();
  });

  test("by a press on Continue", async () => {
    const { made, turn } = await cutTwice();
    nightPasses(made);
    const line = said(made).at(-1)!;
    await made.gateway.press({ chatId: "chat-1", chatType: "dm", messageId: `${made.gateway.id}#${made.gateway.sent.indexOf(line) + 1}`, data: line.buttons![0]!.data, senderId: "user-1", senderName: "Gading" });
    const third = await turn(3);
    expect(above(third)).toContain("Porting the lexer now.");
    third.end("Ported.");
    await made.pipeline.idle();
  });

  test("by a person who says so, and once it is over the conversation is as old as any", async () => {
    const { made, ask } = await cutTwice();
    nightPasses(made);
    const third = await ask("m2", "continue");
    expect(above(third)).toContain("Porting the lexer now.");
    third.end("Ported.");
    await made.pipeline.idle();
    nightPasses(made);
    const next = await ask("m3", "what is for lunch?");
    expect(above(next)).toBe("");
    next.end("Soto.");
    await made.pipeline.idle();
  });

  test("by a person who says so, where none of it was done yet: what they asked still stands", async () => {
    let refuses = true;
    const fetch = (scripted: typeof globalThis.fetch) => (async (...args: Parameters<typeof globalThis.fetch>) => (refuses ? new Response("no such key", { status: 401 }) : await scripted(...args))) as typeof globalThis.fetch;
    const made = await pipelineBench({ ...PAST_SIX_HOURS, fetch, maxAttempts: 1, turns: [{ text: "Ported." }] });
    benches.push(made);
    made.pipeline.attach();
    const say = async (id: string, text: string) => {
      made.gateway.receive(envelope({ id, text, timestamp: Date.now() }));
      await made.pipeline.idle();
    };
    await say("m1", "port the whole suite");
    nightPasses(made);
    refuses = false;
    await say("m2", "continue");
    expect(made.requests).toHaveLength(1);
    expect(JSON.stringify(made.requests[0]!.messages)).toContain("port the whole suite");
  });

  test("taken up after something else was asked there and answered", async () => {
    const { made, ask, turn } = await cutTwice();
    const between = await ask("m2", "what is for lunch?");
    between.end("Soto.");
    await made.pipeline.idle();
    nightPasses(made);
    // The second try, which was cut off too: the first was taken up already.
    const cut = made.db.prepare<{ id: string }>("SELECT id FROM turn_records WHERE message_id LIKE 'resume:%'").get()!.id;
    expect(made.pipeline.resumeTurn(made.turns.get(cut)!, "ended")).toBe(true);
    const taken = await turn(4);
    expect(above(taken)).toContain("Porting the lexer now.");
    taken.end("Ported.");
    await made.pipeline.idle();
  });
});

test("work its person stopped is over: the next day's message begins afresh", async () => {
  const { made, ask } = await chat();
  const first = await ask("m1", "port the whole suite");
  await first.say("Porting the parser first.");
  expect(made.pipeline.cancelTurnFor("nouva", "chat-1")).toBe(true);
  await made.pipeline.idle();
  nightPasses(made);
  const next = await ask("m2", "what is for lunch?");
  expect(above(next)).toBe("");
  next.end("Soto.");
  await made.pipeline.idle();
});
