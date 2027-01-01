/**
 * Plans nobody has spoken of for long: whether each still holds is a person's to say.
 *
 * A plan with an end, `(until …)`, is over by its date (`fact-dates.ts`). One without stayed in every prompt for good:
 * "wants to learn the piano", said once in spring, was still somebody's plan the year after. So a plan with no end that
 * no conversation has touched for `OLD_AFTER_DAYS` waits on the Proposals list, still true or remove, and is never
 * removed by itself: not here, and not by the tidy of a profile (`consolidate.ts`).
 *
 * Touched is the day it was learned or last rewritten, the day somebody said it still holds, or the day it is dated. A
 * plan written by hand has no day and is not asked about until a conversation or a person gives it one.
 */

import { addDays, dayOn, endOf } from "./fact-dates.ts";
import { factsOf, readProfile, rewriteFacts, writeProfile, type Fact } from "./profile.ts";
import { episodeDay } from "./vault.ts";
import { rewriteProfile, type ProfileWrite, type ProfileWrites } from "./write.ts";

/** How long a plan stands before it is asked about: a season, long enough that one put off for a while is not nagged about. */
const OLD_AFTER_DAYS = 90;

type PlanLike = Pick<Fact, "section" | "text" | "source" | "still">;

/** Whether a fact is a plan with no end of its own: what is asked about, and what no tidy may take for over. */
export function isOpenPlan(fact: Pick<Fact, "section" | "text">): boolean {
  return /^plans?$/i.test(fact.section) && endOf(fact.text) === undefined && !dayOn(fact.text)?.startsWith("--");
}

/** The last day anything was heard of a plan, or undefined where the file does not say. */
export function lastHeardOf(fact: PlanLike): string | undefined {
  return [episodeDay(fact.source), fact.still, dayOn(fact.text)].filter((day) => day !== undefined).sort().at(-1);
}

export function isOldPlan(fact: PlanLike, today: string): boolean {
  const last = isOpenPlan(fact) ? lastHeardOf(fact) : undefined;
  return last !== undefined && addDays(last, OLD_AFTER_DAYS) <= today;
}

/** Write on a plan's line that it still held on `day`, where its line does not say so already. Only the line changes, not what it says: nothing for the changes feed. */
export async function markStill(deps: ProfileWrites, subject: string, plan: Pick<Fact, "text">, day: string, options: { keepVersion?: boolean } = {}): Promise<ProfileWrite> {
  return await rewriteProfile(
    deps,
    subject,
    (existing) => {
      const { front, body } = readProfile(existing);
      const fact = factsOf(body).find((candidate) => candidate.text === plan.text);
      if (!fact || !isOpenPlan(fact)) return { refused: "that plan has changed since" };
      if ((lastHeardOf(fact) ?? "") >= day) return { text: existing };
      return { text: writeProfile({ front, body: rewriteFacts(body, new Map([[fact.n, { ...fact, still: day }]])) }) };
    },
    options,
  );
}
