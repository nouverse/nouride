/**
 * Whether an agent takes work from an app now, said before any is given: a message to it (`conversations.ts`), or a
 * call made as it (`direct-tools.ts`). Each is counted, for one connection on its own: as many messages a minute as one
 * person may send (`[security.rate_limit] messages_per_minute`), and as many calls as a program at work makes.
 */

import { type AgentStatus, plural } from "@nouride/shared";
import { rateLimiter, type RateLimiter, retryAfterSeconds } from "@nouride/rate-limit";
import type { AppPerson } from "./app-person.ts";
import type { AgentSource } from "./tool-group.ts";

export interface WorkDoorSources {
  agents: AgentSource;
  /** What an agent does now, and why it could not work where it cannot. */
  status(agentId: string): Pick<AgentStatus, "activity" | "unavailable">;
  /** Switched off, or its pack did not load: nothing is done as it, with or without its model. */
  off(agentId: string): boolean;
  /** Whether its list of who may write to it has this person. */
  takesFrom(agentId: string, senderId: string): boolean;
  messagesPerMinute: () => number;
  /** The clock the minutes are counted by: a test moves its own. */
  now?: () => number;
}

/** A call uses no model, so it is not held to the messages' number; one that is made in a loop with no end is stopped here. */
const CALLS_PER_MINUTE = 60;

export class WorkDoor {
  private messages: RateLimiter<"token"> | undefined;
  private readonly calls: RateLimiter<"token">;

  constructor(private readonly from: WorkDoorSources) {
    this.calls = this.perMinute(CALLS_PER_MINUTE);
  }

  private perMinute(limit: number): RateLimiter<"token"> {
    return rateLimiter([{ by: "token", limit, window: "1m" }], { now: this.from.now ?? Date.now });
  }

  /**
   * Why it would not take it, or null where it does, which is then counted. `answers`: the agent has to answer, so what
   * its model or its coding CLI lacks stops it; a call made as it runs without either.
   */
  refusal(connection: string, person: AppPerson, agentId: string, { answers }: { answers: boolean }): string | null {
    const name = this.from.agents.get(agentId)?.config.displayName || agentId;
    const { activity, unavailable } = this.from.status(agentId);
    if (unavailable && (answers || this.from.off(agentId))) return `${name} cannot work now: ${unavailable}.`;
    if (activity === "asleep") return `${name} is asleep, and takes no work until a person wakes it.`;
    if (!this.from.takesFrom(agentId, person.id)) return `${name} does not take messages from ${person.name}.`;
    const counted = answers ? (this.messages ??= this.perMinute(this.from.messagesPerMinute())) : this.calls;
    const verdict = counted.check({ token: connection });
    if (verdict.ok) return null;
    const seconds = retryAfterSeconds(verdict);
    return `Too many ${answers ? "messages" : "calls"} in a minute from this app. Try again in ${seconds} ${plural(seconds, "second")}.`;
  }
}
