/**
 * The turns the daemon is about to take up by itself: one its clock or its CLI's end cut off (`cut-short.ts`), one its
 * provider ended (`provider-resume.ts`), one a restart did (`restart-resume.ts`), and one whose person pressed Continue.
 * Each is here from the moment its chat is told until the turn that does it begins, which may be a while: a provider is
 * given minutes, a plan's limit hours, and an agent at work or asleep takes nothing.
 *
 * A person who says stop in that time means this work as well. Its turn is over by then, so there was nothing to stop,
 * and it began again a minute after they were told it had stopped.
 */

import { createLogger } from "@nouride/shared";
import { takenUpBy } from "./restart-resume.ts";

const log = createLogger("pipeline.going-on");

/** Where a turn's agent answers. */
interface At {
  agentId: string;
  chatId: string;
  gatewayId: string;
}

export class GoingOn {
  private readonly turns = new Map<string, At & { queued: boolean }>();

  /** `leave`: written down for one a person stopped, so that no boot takes it up either. */
  constructor(private readonly leave: (turnId: string) => void) {}

  /** `queued`: the message that takes it up is on its way into its chat's queue. */
  add(turn: At & { id: string }, queued = false): void {
    this.turns.set(turn.id, { agentId: turn.agentId, chatId: turn.chatId, gatewayId: turn.gatewayId, queued });
  }

  /** Whether the message that takes it up waits for its turn already. */
  queued(turnId: string): boolean {
    return this.turns.get(turnId)?.queued === true;
  }

  has(turnId: string): boolean {
    return this.turns.has(turnId);
  }

  /** Whether `messageId` takes up a turn that is not to be taken up any more: its person said stop. False for any other message. */
  left(messageId: string): boolean {
    const turnId = takenUpBy(messageId);
    return turnId !== null && !this.turns.has(turnId);
  }

  /** The turn that takes it up has begun, or will not. */
  over(turnId: string): void {
    this.turns.delete(turnId);
  }

  /** The message that was to take one up was dropped before its turn came, as a full queue drops it. */
  dropped(messageId: string): void {
    const turnId = takenUpBy(messageId);
    if (turnId !== null) this.turns.delete(turnId);
  }

  /** A person's stop, of each one `match` picks. How many. */
  stop(match: (at: At) => boolean): number {
    const stopped = [...this.turns].filter(([, at]) => match(at));
    for (const [turnId, at] of stopped) {
      this.turns.delete(turnId);
      this.leave(turnId);
      log.info("a turn about to be taken up was stopped", { turn_id: turnId, agent_id: at.agentId, chat_id: at.chatId });
    }
    return stopped.length;
  }
}
