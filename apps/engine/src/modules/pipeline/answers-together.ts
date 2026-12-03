/**
 * The background answers of one `ask_agent` call, held until they can come together.
 *
 * Asked in one call, several agents that moved to the background answered as jobs of their own, and each job's end woke
 * the asking agent (`job-wakes.ts`): on the box, Nix and Nox asked together answered nine seconds apart and the asking
 * agent posted two messages where one summary was wanted. Now the jobs one call moved are a group, said by the tool as
 * they move (`ask_agent`'s `together`), and an answer whose siblings are still owed waits for them:
 *
 * - **Once all are in**, they go as one wake-up.
 * - **Up to a bound**, `TOGETHER_WAIT_MS` from the first answer held: the ones in go then, naming those still at work,
 *   whose answers come on their own after it. An agent at work for an hour does not keep the others' answers that long.
 * - **A person's message does not wait.** Its turn, for the asking agent in that chat, takes the answers already in
 *   (`take`), and the rest come together when they end.
 *
 * Kept in memory: a restart forgets the group, and each answer is told on its own then, as every job a restart crossed is
 * (`boot/jobs.ts`). The decision is a job id's group, owed by its ending, and that is all this holds.
 */

import { contained, createLogger } from "@nouride/shared";
import type { JobCompletion } from "@/modules/jobs/jobs.store.ts";

const log = createLogger("pipeline.answers-together");

/**
 * How long answers that are in wait for the rest of their call: five minutes from the first held. A design value, not a
 * measured one: the one call seen on the box answered nine seconds apart, and a person still hears within five minutes,
 * sooner when they write.
 */
const TOGETHER_WAIT_MS = 5 * 60_000;

interface Group {
  /** The jobs whose end is still owed. */
  owed: Set<string>;
  /** The ends already in, oldest first. */
  held: JobCompletion[];
  timer?: ReturnType<typeof setTimeout>;
}

/** What goes out: the ends in, and the agents still at work when the wait ran out. */
export type Release = (completions: JobCompletion[], waiting: string[]) => void;

export class AnswersTogether {
  private readonly groups = new Map<string, Group>();

  constructor(
    private readonly release: Release,
    /** Who each owed job asked, for the words naming those still at work. */
    private readonly askedOf: (jobId: string) => string | undefined,
    private readonly waitMs = TOGETHER_WAIT_MS,
  ) {}

  /** The jobs one call moved to the background: a group when there are two or more. */
  together(jobIds: readonly string[]): void {
    const ids = [...new Set(jobIds)];
    if (ids.length < 2) return;
    const group: Group = { owed: new Set(ids), held: [] };
    for (const id of ids) this.groups.set(id, group);
  }

  /** A job's end: held, or let through (false) when it is no group's, to be woken about as always. */
  hold(completion: JobCompletion): boolean {
    const group = this.groups.get(completion.job.id);
    if (!group) return false;
    this.groups.delete(completion.job.id);
    group.owed.delete(completion.job.id);
    group.held.push(completion);
    if (group.owed.size === 0) {
      this.out(group, []);
      return true;
    }
    group.timer ??= setTimeout(
      contained(log, "could not release answers that waited for the rest of their call", () => this.expire(group)),
      this.waitMs,
    );
    return true;
  }

  /**
   * What a person's turn takes: the ends held for this agent in this chat, now, so its turn passes them on. Those still
   * owed stay a group, and come together when they end.
   */
  take(at: { agentId: string; gatewayId: string; chatId: string }): JobCompletion[] {
    const taken: JobCompletion[] = [];
    for (const group of this.distinct()) {
      const job = group.held[0]?.job;
      if (!job || job.agentId !== at.agentId || job.gatewayId !== at.gatewayId || job.chatId !== at.chatId) continue;
      taken.push(...group.held.splice(0));
      if (group.timer) clearTimeout(group.timer);
      delete group.timer;
    }
    return taken;
  }

  /** The wait ran out: the ends in go, and the ones still owed answer on their own. */
  private expire(group: Group): void {
    const waiting = [...group.owed];
    for (const id of waiting) this.groups.delete(id);
    if (group.held.length === 0) return;
    log.info("answers waited for the rest of their call and go without them", { in: group.held.length, waiting: waiting.length });
    this.out(group, waiting.map((id) => this.askedOf(id) ?? id));
  }

  private out(group: Group, waiting: string[]): void {
    if (group.timer) clearTimeout(group.timer);
    delete group.timer;
    const held = group.held.splice(0);
    if (held.length > 0) this.release(held, waiting);
  }

  /** Each group once: it is keyed by each job it still owes. */
  private distinct(): Group[] {
    return [...new Set(this.groups.values())];
  }
}
