/**
 * What a chat waits on now: each agent a turn asked and each helper it handed work to, while that turn waits for the
 * answer. The chat's strip draws them from the first second, beside the jobs (`routes/chat.ts`), with a Stop each.
 *
 * Without it the first 45 seconds of an ask were a step of the asking turn and nothing else: the person saw the
 * asking agent at work, not that it waited on Nox, on what, or that Nox needed them. Once the work moves to the
 * background it is a job, and the job is what shows it; an entry leaves here then.
 *
 * Held in memory only. A restart ends every turn that waits, and with it everything here.
 */

import { newId } from "@nouride/shared";
import type { ToolContext } from "@nouride/shared";
import type { HelperOutcome } from "@/modules/jobs/helper-jobs.ts";
import type { MovableTurn } from "./background-move.ts";
import { STOPPED_BY_PERSON } from "./active-turns.ts";

export type WaitedState = "working" | "done" | "failed";

export interface WaitedWork {
  id: string;
  /** An agent asked, or a helper handed work. */
  kind: "ask" | "helper";
  /** The agent asked; for a helper, the agent whose helper it is. */
  agentId: string;
  /** What it was asked, or the helper's goal. */
  task: string;
  gatewayId: string;
  chatId: string;
  /** The turn that waits on it: its other asks are its siblings. */
  turnId?: string;
  startedAt: number;
  state: WaitedState;
}

interface Entry extends WaitedWork {
  stop: AbortController;
}

export class Waited {
  private readonly entries = new Map<string, Entry>();

  /**
   * Shown from now until it ends or moves to the background. `start` is handed the signal to run it under: the
   * waiting turn's, and this entry's Stop. A finished one stays while a sibling is still waited on, so a turn that
   * asked two agents shows the first as done while the second works; it goes with the last.
   */
  watch(
    at: Pick<ToolContext, "gatewayId" | "chatId" | "turnId" | "signal">,
    what: { kind: WaitedWork["kind"]; agentId: string; task: string },
    start: (signal: AbortSignal) => MovableTurn,
  ): MovableTurn {
    const stop = new AbortController();
    const entry: Entry = {
      id: newId("wait"),
      ...what,
      gatewayId: at.gatewayId,
      chatId: at.chatId,
      ...(at.turnId ? { turnId: at.turnId } : {}),
      startedAt: Date.now(),
      state: "working",
      stop,
    };
    this.entries.set(entry.id, entry);
    const turn = start(AbortSignal.any([at.signal, stop.signal]));
    turn.ended.then(
      (outcome) => this.end(entry, outcome),
      () => this.end(entry),
    );
    return {
      ...turn,
      detach: (job) => {
        const moved = turn.detach(job);
        // A job from here: the strip draws it as one, and its Stop is the job's.
        if (moved) this.leave(entry);
        return moved;
      },
    };
  }

  /** What this chat waits on, the oldest first. */
  in(gatewayId: string, chatId: string): WaitedWork[] {
    return [...this.entries.values()]
      .filter((entry) => entry.gatewayId === gatewayId && entry.chatId === chatId)
      .sort((a, b) => a.startedAt - b.startedAt)
      .map(({ stop: _stop, ...work }) => work);
  }

  find(id: string): WaitedWork | undefined {
    const entry = this.entries.get(id);
    if (!entry) return undefined;
    const { stop: _stop, ...work } = entry;
    return work;
  }

  /** Stop one that is still working: it ends as stopped, and the turn that waits reads that and goes on. */
  stop(id: string): boolean {
    const entry = this.entries.get(id);
    if (!entry || entry.state !== "working") return false;
    entry.stop.abort(STOPPED_BY_PERSON);
    return true;
  }

  private end(entry: Entry, outcome?: HelperOutcome): void {
    if (!this.entries.has(entry.id)) return;
    // Stopped from its row: the person knows, and "failed" would say something else went wrong. The row goes.
    if (entry.stop.signal.aborted) return this.leave(entry);
    entry.state = outcome?.report.status === "success" ? "done" : "failed";
    if (this.siblings(entry).some((other) => other.state === "working")) return;
    this.leave(entry);
  }

  /** Gone, and its finished siblings with it once none of them is still waited on here. */
  private leave(entry: Entry): void {
    this.entries.delete(entry.id);
    const siblings = this.siblings(entry);
    if (siblings.some((other) => other.state === "working")) return;
    for (const other of siblings) this.entries.delete(other.id);
  }

  private siblings(entry: Entry): Entry[] {
    return [...this.entries.values()].filter((other) => other !== entry && entry.turnId !== undefined && other.turnId === entry.turnId);
  }
}
