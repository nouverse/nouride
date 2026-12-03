/**
 * The words that bring the answers of several agents asked in one `ask_agent` call to the asking agent together.
 *
 * Each asked agent that moved to the background answered as a job of its own, and each job's end woke the asking agent
 * (`ask-wake-text.ts`): three agents asked for one summary, and the person was told three things, each a reply apart.
 * Now their answers wait for each other (`pipeline/answers-together.ts`) and come in one turn, said here: each answer
 * under its agent, any that ended with nothing named first, any still at work when the wait ran out named as coming on
 * its own. A person's message does not wait for them: the answers already in go into that message's turn, said by
 * `answersTakenNote`.
 */

import { goalLine } from "@/modules/tools/builtins/delegate-brief.ts";
import { renderHandoff } from "@/modules/tools/handoff.ts";
import { localTime, safeTimeZone } from "@/commons/clock.ts";
import { SAY_NOTHING } from "@/commons/silence.ts";
import { MISSION_GATEWAY_ID } from "@/modules/missions/gateway.ts";
import { duration, type WakeChain } from "./wake-text.ts";
import type { JobCompletion } from "./jobs.store.ts";

/** How one ended, in a few words, beside its agent. */
function ended({ job, stop }: JobCompletion): string {
  if (stop?.by === "deadline") return `stopped at this install's limit for a background job, after ${duration(stop.limitMs)}`;
  switch (job.status) {
    case "succeeded":
      return "answered";
    case "killed":
      return "stopped before it finished";
    case "interrupted":
      return "cut off by a restart before it finished";
    default:
      return job.report?.reason ? `stopped before it finished: ${job.report.reason}` : "stopped before it finished";
  }
}

/** One that ended with nothing to pass on as an answer: failed, stopped, cut off. */
function endedWithNothing({ job, stop }: JobCompletion): boolean {
  return stop !== undefined || job.status !== "succeeded";
}

const asked = (completion: JobCompletion): string => completion.job.ask?.agent ?? completion.job.agentId;

/** Each answer under its agent and what it was asked, the handoff whole. */
function answers(completions: readonly JobCompletion[]): string {
  return completions
    .map((completion) => {
      const { job } = completion;
      return [
        `── ${asked(completion)}: "${goalLine({ goal: job.ask?.task ?? job.command }, 160)}" (${job.id}, ${ended(completion)})`,
        job.report ? renderHandoff(job.report) : "(nothing came back)",
      ].join("\n");
    })
    .join("\n\n");
}

/** Who ended with nothing, named before the answers, so a summary of the others does not read as everyone's. */
function nothingFrom(completions: readonly JobCompletion[]): string | null {
  const empty = completions.filter(endedWithNothing);
  if (empty.length === 0) return null;
  return `Ended with nothing to pass on as an answer: ${empty.map((completion) => `${asked(completion)} (${ended(completion)})`).join("; ")}.`;
}

/** What the reply does with them: the words that carry the rule, asserted by a test. */
export const ONE_REPLY_FOR_ALL =
  "Pass these answers on to the person now, in ONE reply, in their language: what you had asked them, then what each " +
  "found, said as one account rather than one message per agent. For one that ended with nothing, say so plainly and " +
  "what you propose. Translate, do not paste.";

/**
 * The wake-up of the asking agent with the answers of one call: `completions` the ones in, oldest first; `waiting` the
 * agents still at work when the wait ran out, whose answers come on their own.
 */
export function answersTogetherMessage(
  completions: readonly JobCompletion[],
  waiting: readonly string[],
  context: { timeZone: string; now: number; chain?: WakeChain },
): string {
  const first = completions[0]!;
  const startedAt = Math.min(...completions.map((completion) => completion.job.startedAt));
  const at = localTime(startedAt, safeTimeZone(context.timeZone)).time;
  const exhausted = context.chain !== undefined && context.chain.limit > 0 && context.chain.position >= context.chain.limit;
  const count = completions.length + waiting.length;
  return [
    "[System event: not a message from a person. Nobody is waiting on a reply.]",
    `@${first.job.agentId}`,
    `The agents you asked together at ${at} (${duration(Math.max(0, context.now - startedAt))} ago), in one call, have come ` +
      `back: ${completions.length} of ${count}, in this one message rather than one each.`,
    ...(waiting.length > 0 ? [`Still at work after the wait: ${waiting.join(", ")}. Each of those answers comes to you as a message of its own: you have not seen it, so do not say what it will be.`] : []),
    ...[nothingFrom(completions)].filter((line): line is string => line !== null),
    "",
    answers(completions),
    "",
    // A mission's turn has no person reading its reply: the answers are the work's, as a single one's are.
    first.job.gatewayId === MISSION_GATEWAY_ID
      ? "This turn is the mission's: nobody reads its reply. Use these answers in the work. What the person needs from them goes in the mission's report when it ends."
      : `${ONE_REPLY_FOR_ALL} If you already passed on these exact answers, ${SAY_NOTHING}.\n\nNo greeting, no name, no "what else can I help with".`,
    `\nFull logs: ${completions.map((completion) => completion.job.logPath).join(", ")}`,
    ...(exhausted
      ? [
          `\n[This is wake-up ${context.chain!.position} in a chain with no message from a person in it, and the limit for this` +
            ` install is ${context.chain!.limit}. Report these results, then STOP: do not start any further background work until` +
            ` somebody replies. Say plainly that you are pausing and why.]`,
        ]
      : []),
  ].join("\n");
}

/** What the reply owes, read last: one account of every answer, before anything else. */
export const ANSWERS_TOGETHER_OWED =
  "The answers of several agents you asked together woke this turn. Open with them, in ONE account, in the person's " +
  "language: what you had asked, what each found, and which ended with nothing. Only after those may you mention anything else.";

/**
 * The block a person's message carries when answers were in and waiting for the rest: its turn takes them instead of a
 * turn of their own, so the person is not kept waiting behind them and hears them now.
 */
export function answersTakenNote(completions: readonly JobCompletion[]): string {
  return [
    "[Before this message came, these answers arrived from agents you asked together with ask_agent, while others of " +
      "that call were still at work. They are given to you here instead of in a message of their own. Answer the person's " +
      "message below, and pass these answers on in the same reply, in their language; the rest come to you when they end.]",
    ...[nothingFrom(completions)].filter((line): line is string => line !== null),
    answers(completions),
    "[End of the answers. The person's message follows.]",
  ].join("\n\n");
}
