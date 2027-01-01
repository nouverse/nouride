/**
 * A coding CLI's turn that its person stops, at each moment beside its prompts. Nothing is sent to its CLI from then on:
 * a prompt sent after the stop has nothing to end it but its CLI closed, under every conversation at work there. And
 * what was written or said is not lost with it: what its CLI had taken is the conversation's, and what it had not, or
 * still waited, is left for the next (`mid-prompt.test.ts`).
 */

import { afterEach, describe, expect, test } from "bun:test";
import type { ChatMessage } from "@nouride/shared";
import { withoutReminders } from "@/modules/llm/executor/reminders.ts";
import { eventually } from "../wait.ts";
import { setup, stopAll } from "./fixtures/two-accounts.ts";

afterEach(stopAll);

describe("a coding CLI's turn, stopped", () => {
  test("as its session opens: nothing is read there, and what the CLI had said by itself is left for the next", async () => {
    const stop = new AbortController();
    const run = setup({ limited: "" });
    const here = run.chat("1");
    await here.send("LEAVES:download");
    run.open("download");
    await eventually(() => run.said("p1s1"), 4_000, "what came of the command said");
    const syncSkills = run.service.syncSkills.bind(run.service);
    run.service.syncSkills = async (...asked) => (stop.abort(), await syncSkills(...asked));
    expect((await here.send("push the fix", { signal: stop.signal })).text).toBe("");
    expect((await here.send("is it there?")).text).toStartWith("Finished: download\n\nDone: ");
    expect(run.sent("push the fix")).toEqual([]);
  });

  test("as its chat is told what the CLI had said by itself: that is the turn's, and the message is kept as it came, and not sent", async () => {
    const stop = new AbortController();
    const run = setup({ limited: "" });
    const here = run.chat("1", async (words) => (words.startsWith("Finished: ") && stop.abort(), false));
    await here.send("LEAVES:download");
    run.open("download");
    await eventually(() => run.said("p1s1"), 4_000, "what came of the command said");
    const done = await here.send("push the fix", { signal: stop.signal });
    expect([run.sent("push the fix"), done.text]).toEqual([[], "Finished: download"]);
    // None of the turn's notes with it: the CLI read none, and the next message says them.
    expect(done.turnMessages[0]).toEqual({ role: "user", content: "push the fix" });
  });

  test("and its CLI closed for not ending its prompt: a message that CLI had not taken goes back to be the next turn's", async () => {
    const stop = new AbortController();
    const waiting: string[] = [];
    const back: ChatMessage[] = [];
    let poke = () => {};
    const run = setup({ limited: "", env: { FAKE_MODE: "steer", FAKE_STEER: "promptRequired" } });
    const here = run.chat("1");
    const turn = here.send("HOLD:one", {
      signal: stop.signal,
      steer: () => (waiting.length > 0 ? { role: "user", content: waiting.shift()! } : null),
      steerListen: (listener) => ((poke = listener), () => {}),
      unsteer: (messages) => void back.push(...messages),
    });
    await eventually(() => here.read().includes("On it."), 4_000, "the prompt at work");
    const { cli } = run.service.processes.running("coder")[0]!;
    waiting.push("and the totals");
    poke();
    await eventually(() => cli.stderrTail.includes("steer:and the totals"), 4_000, "the message sent into it");
    stop.abort();
    await cli.close("it did not stop when asked");
    const { turnMessages } = await turn;
    expect(turnMessages.flatMap((message) => (message.role === "user" ? [withoutReminders(message).content] : []))).toEqual(["HOLD:one"]);
    expect(back.map((message) => message.content)).toEqual(["and the totals"]);
  });

  test("as the CLI starts on its agent's next account: the chat is told of no move, and nothing is opened there", async () => {
    const stop = new AbortController();
    const run = setup();
    const goesTo = run.service.rotation.goesTo.bind(run.service.rotation);
    run.service.rotation.goesTo = (row, agent, account, model) => (goesTo(row, agent, account, model), account === "second" && stop.abort());
    const here = run.chat("1");
    expect((await here.send("push the fix", { signal: stop.signal })).text).toBe("");
    expect(here.read()).not.toContain("second");
    expect(run.did().filter((line) => line.startsWith("tok-second"))).toEqual(["tok-second started"]);
  });
});
