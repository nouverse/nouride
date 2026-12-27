/**
 * `replace_check`: a mission's agent proposes one check in place of another, for its person to agree to
 * (`missions/check-change.ts`); and what a turn is told that asked its person and goes on.
 */

import type { ToolResult } from "@nouride/shared";
import { openQuestion, type AnswerReach } from "@/modules/missions/asking.ts";
import type { Missions } from "@/modules/missions/missions.ts";
import type { Mission } from "@/modules/missions/types.ts";
import { claimed, refused, text } from "./mission-claims.ts";

/**
 * What a turn is told after `ask` with `keep_working`: where the question is, what it may go on with, how the answer
 * will reach it, and how the mission comes to wait. The last by what its turn takes while it works: told "the answer
 * comes into your turn", a CLI that takes no words mid-prompt would wait in a turn the answer cannot enter.
 */
export function keepsWorking(reach: AnswerReach | null): string {
  const answer =
    reach === "after_prompt"
      ? "Your CLI takes no words while it works: the answer reaches you only once this turn has ended."
      : reach === null
        ? "The answer reaches this turn when they give it, or your next one."
        : "The answer comes into this turn as soon as they give it.";
  return (
    "Asked: the question is in their chat now, and this mission stays at work. Go on with what does not depend on the answer, and do nothing that does until it comes. " +
    `${answer} When nothing is left that can move without it, end your turn: the mission then waits for the answer.`
  );
}

/** The change put to the person, or why it is none. Its words say what each of their two answers leads to. */
export function askToReplace(missions: Missions, mission: Mission, args: Record<string, unknown>): ToolResult {
  const question = text(args.question);
  if (!question) return refused("`replace_check` needs a `question`: why no work can pass the old check and what the new one proves, in the person's language. They agree or refuse from it.");
  const change = { old: text(args.check), new: text(args.new_check) };
  const asked = missions.ask(mission.id, { question, meanwhile: args.keep_working === true, check: change });
  if ("refused" in asked) return refused(asked.refused);
  if ("stuck" in asked) return claimed("You have proposed this three times in a row, so it was not sent again. This turn ends here, and a person decides how the mission goes on.", `Proposed again: ${change.new}`);
  if (asked.meanwhile) return { content: `${keepsWorking(asked.reach)} Where nothing is left but this, call \`mission\` done: the checks run on that result as soon as they agree.`, isError: false };
  // Its result is in, and this check alone failed it: the person's yes is all that is left.
  const next = openQuestion(missions.get(mission.id) ?? mission)?.finished
    ? "Once they agree, the checks run at once on the result you handed back; refused, the old check stays and your next turn says so."
    : "Their word is your next turn: agreed, the new check is the mission's; refused, the old one stays.";
  return claimed(`Proposed. This turn ends here and the mission waits for the person. ${next}`, `Proposed another check: ${change.new}`);
}
