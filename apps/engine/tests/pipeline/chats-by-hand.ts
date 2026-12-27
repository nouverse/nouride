/**
 * Two chats a test winds by hand: one whose agent is on a coding CLI, its turns held open by the test
 * (`stand-in-cli.ts`), and one whose agent is Nouride's own and calls a tool round after round. The clock of their
 * turns is the test's as well (`hand-clock.ts`), so an hour without a step takes no time.
 */

import type { Tool } from "@nouride/shared";
import { routePresses } from "@/modules/gateways/presses.ts";
import { continuePresses } from "@/modules/pipeline/resume-ask.ts";
import { envelope } from "../helpers.ts";
import { MINUTE, handClock } from "../hand-clock.ts";
import { pipelineBench, type Bench, type BenchOptions } from "../pipeline-bench.ts";
import { eventually } from "../wait.ts";
import { ON_A_CLI, standInCli, type CliTurn } from "./stand-in-cli.ts";

type Over = Partial<Parameters<typeof envelope>[0]>;

/** A chat with an agent on a coding CLI. Its bench goes into `benches`, which the test empties when it is over. */
export async function cliChat(benches: Bench[], options: BenchOptions = {}) {
  const turns: CliTurn[] = [];
  const clock = handClock();
  const { deps, ...rest } = options;
  const made = await pipelineBench({ agentToml: ON_A_CLI, ...rest, deps: { externalAgents: standInCli(turns), turnTimers: clock.timers, ...(deps as object | undefined) } });
  benches.push(made);
  made.pipeline.attach();
  /** The `count`-th turn its CLI was given, once it has it. */
  const turn = async (count: number) => {
    await eventually(() => turns.length >= count, 4_000, `turn ${count} of its CLI`);
    return turns[count - 1]!;
  };
  const say = (id: string, text: string, over: Over = {}) => made.gateway.receive(envelope({ id, text, timestamp: Date.now(), ...over }));
  const ask = async (id: string, text: string, over: Over = {}) => {
    const before = turns.length;
    say(id, text, over);
    return await turn(before + 1);
  };
  return { made, clock, turns, turn, say, ask };
}

/**
 * An agent of Nouride's own that calls `slow` round after round and then says `last`: each call takes `minutes` of the
 * clock, or hangs until the turn is stopped where `hangs` names it. `name`: the tool is called something else.
 */
export async function ownAgent(benches: Bench[], options: { steps: number; minutes: number; last: string; hangs?: number | number[]; name?: string; bench?: BenchOptions }) {
  const clock = handClock();
  const { name = "slow" } = options;
  const hangs = [options.hangs ?? []].flat();
  let ran = 0;
  const slow: Tool = {
    requiresApproval: false,
    definition: { name, description: "takes a while", parameters: { type: "object", properties: { part: { type: "integer" } } } },
    async execute(_args, ctx) {
      ran += 1;
      if (hangs.includes(ran)) await new Promise<void>((resolve) => ctx.signal.addEventListener("abort", () => resolve(), { once: true }));
      else clock.advance(options.minutes * MINUTE);
      return { content: `part ${ran} done`, isError: false };
    },
  };
  // A call of its own each round: the same one answered the same ends a turn by itself.
  const rounds = Array.from({ length: options.steps }, (_, part) => ({ toolCalls: [{ id: `c${part}`, name, args: { part } }] }));
  const { deps, ...rest } = options.bench ?? {};
  const made = await pipelineBench({
    turns: [...rounds, { text: options.last }],
    agentToml: `[llm]\nprovider = "test"\n\n[tools]\nenabled = ["${name}"]\n`,
    ...rest,
    deps: { turnTimers: clock.timers, ...(deps as object | undefined) },
  });
  benches.push(made);
  made.pipeline.setTools(new Map([[name, slow]]));
  made.pipeline.attach();
  const say = (id: string, text: string, over: Over = {}) => made.gateway.receive(envelope({ id, text, timestamp: Date.now(), ...over }));
  /** Its `count`-th call at work: hanging, where it is one that does. */
  const call = (count: number) => eventually(() => ran === count, 4_000, `call ${count}`);
  return { made, clock, ran: () => ran, call, say };
}

export const sent = (bench: Bench): string[] => bench.gateway.sent.map((message) => message.text);

/** What the chat was told in words: its messages less the line that counts an agent's steps, there or not as time has it. */
export const said = (bench: Bench) => bench.gateway.sent.filter((message) => !message.text.startsWith("[nouva] "));

export const recorded = (bench: Bench, messageId: string) =>
  bench.db.prepare<{ id: string; status: string; error: string | null; reply: string }>("SELECT id, status, error, reply FROM turn_records WHERE message_id = ?").get(messageId)!;

/** The turns begun to take another up, by the turn each takes up. */
export const takenUp = (bench: Bench): string[] =>
  bench.db.prepare<{ message_id: string }>("SELECT message_id FROM turn_records WHERE message_id LIKE 'resume:%' ORDER BY started_at, rowid").all().map((row) => row.message_id.slice("resume:".length));

/** A schedule's run, in a conversation of its own that it keeps: what the scheduler is handed back. */
export function scheduledRun(made: Bench) {
  const job = {
    id: "job_report", name: "report", agentId: "nouva", session: "isolated", trigger: { kind: "cron", expr: "0 7 * * *" },
    payload: { kind: "agentTurn", message: "send the daily report" }, target: { gatewayId: "telegram:main", chatId: "chat-1" }, delivery: { mode: "none" }, enabled: true,
  };
  return made.pipeline.cronExecutors().runTurn({ job, session: { gatewayId: "telegram:main", chatId: "cron:job_report" }, message: "send the daily report", signal: new AbortController().signal } as never);
}

/** Its connection carries buttons, and a press on one goes where the boot sends it (`boot/turn-machine.ts`). */
export function withButtons(made: Bench): void {
  made.gateway.buttons = true;
  const waysOn = made.pipeline.waysOn();
  routePresses(made.gateways.values(), [
    continuePresses({ turns: made.turns, resume: (turn, why) => made.pipeline.resumeTurn(turn, why), isAdmin: () => false, handedOver: waysOn.handedOver }),
    waysOn.presses,
  ]);
}
