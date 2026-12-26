/**
 * What a turn waits on, and the turn's clock (`pipeline/turn-clock.ts`): a helper and another agent asked take steps of
 * their own, and each is a step of the turn that waits for them. That turn was stopped an hour after it had asked, with
 * the work it waited on still going and nobody told what came of it.
 *
 * And the other way: work that has gone silent is stopped wherever it is, waited on, behind its turn or with no turn
 * above it, and whoever asked for it is told and goes on with what it has.
 */

import { afterEach, describe, expect, test } from "bun:test";
import type { Tool, ToolContext } from "@nouride/shared";
import { HOUR, MINUTE, handClock } from "../hand-clock.ts";
import { pipelineBench } from "../pipeline-bench.ts";
import { eventually } from "../wait.ts";
import { askNox, cleanUp, daemon, lastUser, never, nouvas, replies, say, toolResults, wakeOf, type Body, type Said, type Who } from "./ask-bench.ts";
import { ON_A_CLI, standInCli, type CliTurn } from "./stand-in-cli.ts";

afterEach(cleanUp);

/** Longer than any test: what is asked or handed over stays waited on. */
const WAITED_ON = 60_000;
const SILENT = "it went too long without a step and was stopped before it finished";

const helperFor = (goal: string): Said => ({ toolCalls: [{ id: "d1", name: "delegate", args: { tasks: [{ goal, context: "The shop runs on one box.", deliverable: "What you found." }] } }] });

/** Forty minutes pass before each answer of `worker`, which checks four things and then says it has finished. */
function longWork(clock: ReturnType<typeof handClock>, worker: (who: Who) => boolean, asks: Said) {
  return (who: Who, body: Body): Said => {
    const done = toolResults(body);
    if (worker(who)) {
      clock.advance(40 * MINUTE);
      return done.length < 4 ? { toolCalls: [{ id: `p${done.length}`, name: "probe", args: { what: `part ${done.length}` } }] } : { text: "All four parts are fine." };
    }
    return done.length === 0 ? asks : { text: done.join("").includes("All four parts are fine.") ? "Aman semua." : `Belum beres: ${done.join("")}` };
  };
}

describe("a turn that waits on work of its own", () => {
  test("goes on while a helper it waits for takes steps, however long that takes", async () => {
    const clock = handClock();
    const d = await daemon({ answer: longWork(clock, (who) => who.kind === "helper", helperFor("Check the four parts")), beside: { turnTimers: clock.timers } });
    say(d.gateway, "cek empat bagiannya", "m1");
    await eventually(() => replies(d.gateway).length > 0, 4_000, "the answer");
    expect(replies(d.gateway)).toEqual(["Aman semua."]);
    expect(d.ran).toEqual(["part 0", "part 1", "part 2", "part 3"]);
    await d.bench.pipeline.idle();
    expect(clock.standing()).toBe(0);
  });

  test("and while another agent it asked does", async () => {
    const clock = handClock();
    const d = await daemon({ waitMs: WAITED_ON, answer: longWork(clock, (who) => who.kind === "agent" && who.id === "nox", askNox()), beside: { turnTimers: clock.timers } });
    say(d.gateway, "cek empat bagiannya", "m1");
    await eventually(() => replies(d.gateway).length > 0, 4_000, "the answer");
    expect(replies(d.gateway)).toEqual(["Aman semua."]);
    expect(d.ran).toHaveLength(4);
    await d.bench.pipeline.idle();
    expect(clock.standing()).toBe(0);
  });

  test("a helper of a run that has a longest time wraps up a reserve before it, so the run has its own to answer in", async () => {
    // With no end of its own a helper of such a run died on the run's abort, with nothing to hand back.
    const seen: (number | undefined)[] = [];
    const probe: Tool = {
      requiresApproval: false,
      definition: { name: "probe", description: "notes the time it has", parameters: { type: "object", properties: {} } },
      execute: async (_args, ctx) => (seen.push(ctx.deadlineAt), { content: "ok", isError: false }),
    };
    const made = await pipelineBench({
      agents: [{ id: "nouva", configToml: '[llm]\nprovider = "test"\n\n[tools]\nenabled = ["probe"]\n' }],
      turns: [{ toolCalls: [{ id: "c1", name: "probe", args: {} }] }, { text: "looked" }],
    });
    made.pipeline.setTools(new Map([["probe", probe]]));
    const deadlineAt = Date.now() + 20 * MINUTE;
    const ctx = { agentId: "nouva", gateway: "telegram", gatewayId: "telegram:main", chatId: "chat-1", chatType: "dm", senderId: "user-1", sessionId: "ses_1", signal: new AbortController().signal, deadlineAt } as unknown as ToolContext;
    expect(await made.pipeline.subagentRunner()({ brief: { goal: "look", context: "a test", deliverable: "what you saw" }, ctx })).toMatchObject({ status: "success", summary: "looked" });
    // Between 20 and 60 seconds earlier.
    const reserve = deadlineAt - seen[0]!;
    expect({ reserve, held: reserve >= 20_000 && reserve <= MINUTE }).toEqual({ reserve, held: true });
    made.dispose();
  });
});

describe("work that has gone silent", () => {
  /** Nouva asks Nox, on a coding CLI or not, and then says what she was told of it. */
  const asking = (nox: () => Promise<Said>, args: Record<string, unknown> = {}) => (who: Who, body: Body): Said | Promise<Said> => {
    if (who.kind === "agent" && who.id === "nox") return nox();
    if (lastUser(body).includes("[System event")) return { text: "Nox berhenti di tengah jalan." };
    const told = toolResults(body);
    if (told.length === 0) return askNox(args);
    return { text: told.join("").includes(SILENT) ? "Nox diam terlalu lama, jadi gw kerjain sendiri." : "Nox lagi ngerjain." };
  };

  test("an asked agent is stopped an hour after its last step, and the agent that asked is told and answers", async () => {
    for (const onCli of [false, true]) {
      const clock = handClock();
      const turns: CliTurn[] = [];
      let asked = false;
      const d = await daemon({
        waitMs: WAITED_ON,
        answer: asking(() => ((asked = true), never())),
        beside: { turnTimers: clock.timers, externalAgents: standInCli(turns) },
        ...(onCli ? { packs: { nox: ON_A_CLI } } : {}),
      });
      say(d.gateway, "deploy ya", "m1");
      await eventually(() => asked || turns.length === 1, 4_000, "Nox at work");
      clock.advance(HOUR);
      await eventually(() => replies(d.gateway).length > 0, 4_000, "Nouva's answer");
      expect({ onCli, said: replies(d.gateway) }).toEqual({ onCli, said: ["Nox diam terlalu lama, jadi gw kerjain sendiri."] });
      expect(toolResults(nouvas(d).at(-1)!.body).join("")).toContain(SILENT);
      await d.bench.pipeline.idle();
      expect(clock.standing()).toBe(0);
    }
  });

  test("one asked in the background is stopped too, on a coding CLI, and wakes the agent that asked", async () => {
    // Its turn is over, so nothing of that turn stops it, and a CLI's own prompt has no end: it held Nox, and its place
    // among the agent's jobs, for good.
    const clock = handClock();
    const turns: CliTurn[] = [];
    const d = await daemon({ answer: asking(never, { background: true }), beside: { turnTimers: clock.timers, externalAgents: standInCli(turns) }, packs: { nox: ON_A_CLI } });
    say(d.gateway, "deploy ya", "m1");
    await eventually(() => turns.length === 1 && replies(d.gateway).length === 1, 4_000, "Nox at work, and Nouva's turn over");
    clock.advance(50 * MINUTE);
    await turns[0]!.step();
    clock.advance(59 * MINUTE);
    expect(turns[0]!.stopped()).toBe(false);
    clock.advance(MINUTE);
    expect(turns[0]!.stopped()).toBe(true);
    await eventually(() => replies(d.gateway).length === 2, 4_000, "Nouva woken");
    expect(replies(d.gateway)[1]).toBe("Nox berhenti di tengah jalan.");
    expect(lastUser(wakeOf(d)!.body)).toContain(SILENT);
  });

  test("a review has no turn above it, so it is stopped by a clock of its own", async () => {
    // A mission's reviewer on a coding CLI that hung left the mission at its review: its twenty minutes are what it is
    // told, and nothing but its own rounds held it to them.
    const clock = handClock();
    const turns: CliTurn[] = [];
    const made = await pipelineBench({
      config: { providers: {}, llm: { defaults: { provider: "", model: "" } } },
      agents: [{ id: "nouva", configToml: '[external]\ncli = "fake"\n' }],
      deps: { turnTimers: clock.timers, externalAgents: standInCli(turns) },
    });
    const ctx = { agentId: "nouva", gateway: "local", gatewayId: "mission:local", chatId: "msn_1", chatType: "dm", senderId: "system", sessionId: "ses_1", signal: new AbortController().signal, deadlineAt: Date.now() + 20 * MINUTE } as unknown as ToolContext;
    const started = () => made.pipeline.subagentRunner()({ brief: { goal: "Review the work.", context: "The mission is done.", deliverable: "A verdict." }, ctx, tier: "high", readOnly: true });
    const review = started();
    await eventually(() => turns.length === 1, 4_000, "the reviewer at work");
    clock.advance(50 * MINUTE);
    await turns[0]!.step();
    clock.advance(59 * MINUTE);
    expect(turns[0]!.stopped()).toBe(false);
    clock.advance(MINUTE);
    expect(await review).toMatchObject({ status: "incomplete", reason: SILENT });

    // One that gives its verdict leaves none behind.
    const next = started();
    await eventually(() => turns.length === 2, 4_000, "the next reviewer at work");
    expect(clock.standing()).toBe(1);
    turns[1]!.end("Approved: it holds.");
    expect(await next).toMatchObject({ status: "success", summary: "Approved: it holds." });
    expect(clock.standing()).toBe(0);
    made.dispose();
  });
});
