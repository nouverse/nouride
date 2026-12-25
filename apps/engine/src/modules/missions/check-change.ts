/**
 * A check of a mission put in place of another, with its person's yes.
 *
 * A check is written before the work it judges, and one can be wrong: it reads the wrong page, or a file the work was
 * never going to leave. A mission cannot change its own checks, or "done" would be its agent's word, so its agent could
 * only say done into the same failure until the mission was stuck and a person took it unchecked. Its agent proposes
 * the one to put in its place, with why, as a question of its own kind (`asking.ts`). The person agrees, and the new one
 * is the mission's check and judges it as any other; or refuses, and the old one stays. The question keeps both checks
 * and the word on them, which is how the mission's page says who agreed to what.
 *
 * The word is the person's own: a button, the mission's page or `/mission answer`. No agent passes it on, as none
 * answers an approval.
 */

import { createLogger } from "@nouride/shared";
import { failedAs } from "./checking.ts";
import type { MissionsDeps } from "./deps.ts";
import { CHECK_MAX } from "./limits.ts";
import type { Missions } from "./missions.ts";
import type { Acted } from "./person.ts";
import { checkWrong, type CheckJudges } from "./start.ts";
import { handOver } from "./tell.ts";
import { saidBy, type Answered, type CheckChange, type Mission, type SaidBy } from "./types.ts";

const log = createLogger("missions");

/** What the person picks from, as its buttons say it. */
export const AGREE = "Agree";
export const REFUSE = "Refuse";

const YES = /^(?:a\)?|(?:a\)\s*)?(?:agree|agreed|yes))[.!]?$/i;
const NO = /^(?:b\)?|(?:b\)\s*)?(?:refuse|refused|no))[.!]?$/i;

/** The word in an answer, or null where it is neither. The whole answer or nothing: "yes, but" is not a yes to this. */
export function agreedIn(answer: string): boolean | null {
  const word = answer.trim();
  if (YES.test(word)) return true;
  return NO.test(word) ? false : null;
}

/** A command as a chat shows it: one that would end the marks it is put between, or runs over lines, in a block. */
function shown(command: string): string {
  return /[\n`]/.test(command) ? `\n\`\`\`\n${command}\n\`\`\`` : ` \`${command}\``;
}

function listed(change: CheckChange): string {
  return `\n\nNow:${shown(change.old)}\nNew:${shown(change.new)}`;
}

/** The question as the person reads it: why, then the check there is and the one proposed, each whole. */
export function withChange(question: string, change: CheckChange): string {
  return `${question.trim()}${listed(change)}`;
}

/** The question alone, without that list: for a page, which draws the two checks itself. */
export function withoutChange(question: string, change: CheckChange): string {
  const list = listed(change);
  return question.endsWith(list) ? question.slice(0, -list.length) : question;
}

/** Why a change cannot be put to the person, in words for the agent that proposes it, or null. */
export function changeRefusal(mission: Pick<Mission, "agentId" | "workdir" | "checks" | "answers">, change: CheckChange, judges: CheckJudges): string | null {
  if (mission.checks.length === 0) return "This mission has no checks to replace: the reviewer judges its result.";
  const has = `Its checks are: ${mission.checks.map((check) => `\`${check}\``).join("; ")}.`;
  if (!mission.checks.includes(change.old)) return `\`check\` names none of this mission's checks. ${has} Name the one to replace exactly as it is written there.`;
  if (!change.new) return "Give the command to put in its place as `new_check`: one that exits 0 only when the work is really done.";
  if (mission.checks.includes(change.new)) return `\`new_check\` is one of its checks already. ${has}`;
  if (change.new.length > CHECK_MAX || change.new.includes("\n")) return `\`new_check\` is one command on one line, under ${CHECK_MAX} characters: the person reads the whole of it before they agree.`;
  if (mission.answers.some((one) => one.check?.agreed === false && one.check.old === change.old && one.check.new === change.new)) {
    return "The person refused this change, so the old check stays. Propose another only if it differs, or go on with the check as it is.";
  }
  return checkWrong(mission, change.new, judges);
}

/** The person's word on a change, as the mission's agent reads it. */
function wordOn(by: string, change: CheckChange, agreed: boolean): string {
  return agreed
    ? `${by} agreed to replace a check: \`${change.new}\` is the mission's check now, in place of \`${change.old}\`.`
    : `${by} refused to replace a check: \`${change.old}\` stays, and \`${change.new}\` is not used.`;
}

/**
 * The person's word on a proposed change, taken. Agreed, the new check stands where the old one stood. A mission that
 * had finished everything else is checked at once, on the result it handed back; any other goes on, told what was said,
 * as an answer to any question is (`person.ts` `answerMission`).
 */
export function answerChange(missions: Missions, deps: MissionsDeps, mission: Mission, open: Answered, change: CheckChange, answer: string, who: SaidBy, came: Pick<Answered, "files">): Acted {
  const by = who.name;
  const id = mission.id.slice(0, 10);
  const agreed = agreedIn(answer);
  if (agreed === null) {
    return { refused: `Mission ${id} asks to replace a check, which takes agree or refuse: /mission answer ${id} agree, or /mission answer ${id} refuse. Anything else you want it to know: /mission tell ${id} <words>.`, why: "agree-or-refuse" };
  }
  Object.assign(open, { answer: agreed ? AGREE : REFUSE, check: { ...change, agreed }, answeredAt: (deps.now ?? Date.now)(), ...saidBy(who), ...came });
  if (agreed) {
    mission.checks = mission.checks.map((check) => (check === change.old ? change.new : check));
    // How the check that is gone failed is not said of the one that stands there now.
    if (mission.lastCheck?.startsWith(failedAs(change.old))) mission.lastCheck = null;
  }
  log.info("a person's word on replacing a mission's check", { mission: mission.id, by, agreed, old: change.old, new: change.new });
  const word = wordOn(by, change, agreed);
  if (mission.status !== "waiting" || mission.waitKind !== "input") {
    const handed = handOver(deps, mission, word, who, { answers: open.at, ...came });
    return { mission: deps.store.get(mission.id) ?? mission, said: `${agreed ? "Agreed" : "Refused"}. ${handed.said.replace(/^Told\. /, "")}`, where: handed.where };
  }
  missions.resume(mission);
  if (agreed && open.finished) {
    missions.judge(mission);
    return { mission: deps.store.get(mission.id) ?? mission };
  }
  deps.store.save(mission);
  deps.changed?.(mission);
  missions.queueTurn(mission, `${word} ${agreed ? "Go on, and call `mission` done once the work is done." : "Do not propose that one again. Go on with the check as it is; where the work can never pass it, propose one that differs, ask the person, or end with `fail` and what is left."}`);
  return { mission };
}
