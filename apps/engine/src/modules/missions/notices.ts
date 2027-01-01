/**
 * What the chat a mission came from is told — and only this: *started* with how to stop it; *needs you*,
 * with what; *done*, with its result; *ended*, with why. The whole report follows a result as `report.md`, and then the
 * files (`Missions.end`, `Missions.wait`). And, between them, a progress line
 * the daemon writes from the checklist, at most one every half hour. The chat stays quiet: the work is on the mission's
 * page.
 *
 * In words, answered by typing: what a chat is sent where that page does not open from it. Where it does, each goes as
 * a card instead (`cards.ts`, picked by `telling.ts`).
 */

import type { MissionWaitKind, MissionWorksOn } from "@nouride/wire";
import { clip, plural } from "@nouride/shared";
import { worktreeBranch } from "./worktree.ts";
import type { KeptPlan } from "@/modules/notes/store.ts";
import { retryRhythm } from "./decide.ts";
import { shortId } from "./page.ts";
import type { Answered, Mission } from "./types.ts";
import { worksOnLine } from "./works-on.ts";

/**
 * Between a notice's parts — its first line, the result or question, the branch, what to send, the page — an empty line
 * (0.8.11). Each on the next line, a done notice in WhatsApp read as one block: "Mission … done", the result and
 * "Branch: …" ran together; the empty line keeps them apart.
 */
export const GAP = "\n\n";

/**
 * A notice's own sentence, then what the agent or a person wrote, as a paragraph of its own. Joined by a colon, the
 * daemon's words and the agent's question read as one block in a chat: where the one ended and the other began was for
 * the person to find.
 */
const then = (sentence: string, words: string): string => `${sentence}${GAP}${words}`;

/** What follows who accepted it in the reason of a mission closed as done outside its checks, before the note. */
const OUTSIDE = ", done outside its checks";

/** That reason: who closed it, then the note saying where the work is (`person.ts` `acceptOutside`). */
export function outsideReason(by: string, where: string): string {
  return `accepted by ${by}${OUTSIDE}: ${where}`;
}

/**
 * A mission as a notice names it: its title, then the id its commands take. The id alone told a person with three
 * missions nothing of which one had spoken, and the goal in its place was an instruction. One with no title, by its id.
 */
export function called(mission: Pick<Mission, "id" | "title">): string {
  const id = shortId(mission.id);
  return mission.title?.trim() ? `${mission.title.trim()} (${id})` : `Mission ${id}`;
}

/**
 * *Started* (0.8.7): the goal, what decides it is done counted, how to stop it. The checks and the reviewer's words were
 * here in full, and a long brief made the notice a page the person scrolled past; they are in `/mission show`. The goal
 * is whole since 0.8.11: cut to its first hundred characters, a person read half of what they had asked for. It is at
 * most `GOAL_MAX`, and a gateway splits a long message itself.
 */
export function startedNotice(mission: Pick<Mission, "id" | "title" | "goal" | "checks" | "reviewOn">, worksOn?: MissionWorksOn | null, after?: Pick<Mission, "id" | "title"> | null): string {
  const id = shortId(mission.id);
  const judged = [
    mission.checks.length > 0 ? `${mission.checks.length} ${plural(mission.checks.length, "check")}` : "",
    mission.reviewOn ? "reviewer" : "",
  ].filter(Boolean);
  // Its name, then the goal whole, as before: a person who typed a goal reads it back, and one who read a draft knows it.
  // Then the model it works on, where the daemon can say: a stronger model costs more, and this is where a person learns it.
  // Told to start after another, it says that one is done: nobody pressed anything now, so why it began is said.
  const followed = after ? `It was to start after ${after.title.trim() || shortId(after.id)}, which is done.${GAP}` : "";
  return `▶ ${called(mission)}${GAP}${followed}${mission.goal.trim()}${GAP}${worksOn ? `${worksOnLine(worksOn)}\n` : ""}${judged.join(" + ")} · stop: /mission stop ${id}`;
}

/** How much of a question one notice carries; past it, the rest is named, never dropped unsaid. */
export const QUESTION_CHARS = 3000;

export function queuedNotice(mission: Pick<Mission, "id" | "title" | "again">, behind: string): string {
  // One opened again has started before: it goes on when its turn comes.
  return mission.again ? `⏳ ${called(mission)}, opened again by ${mission.again.by}, is queued: ${behind}. It goes on by itself.` : `⏳ ${called(mission)} is queued: ${behind}. It starts by itself.`;
}

/** *Goes on* again after it had ended: who opened it. What they said is missing is on its page, and its chat was told of its end. */
export function againNotice(mission: Pick<Mission, "id" | "title">, by: string): string {
  return `▶ ${called(mission)} goes on: ${by} opened it again.`;
}

/**
 * *Needs you*, by what it waits for. `detail` is the question, the limit, the call — whatever the wait is about; `gives`,
 * at a limit, what going on gives it ("100M more tokens").
 */
export function needsYouNotice(mission: Pick<Mission, "id" | "title" | "checks" | "workdir" | "branch" | "summary">, kind: MissionWaitKind, detail: string, gives?: string): string {
  const id = shortId(mission.id);
  const name = called(mission);
  switch (kind) {
    case "input":
      // In words first: a reply reaches the agent, which answers the mission for the person (`mission` answer) — live on
      // Discord, "blue" did. Only the command was said, so a person took it for the one way (0.8.12).
      return `${then(`❓ ${name} asks:`, questionShown(id, detail))}${GAP}Answer: reply to this in your own words, or /mission answer ${id} <your answer> · or accept it as it is: /mission accept ${id}`;
    case "approval":
      return `✋ ${name} needs you: nothing else can move until you answer ${detail}.`;
    case "limit":
      return `⏸ ${name} reached ${detail}, and waits.${GAP}/mission continue ${id} ${gives ? `gives it ${gives}` : "lets it go on"}, /mission accept ${id} accepts it as it is, /mission stop ${id} ends it.`;
    case "accept": {
      // What it passed, not a stock line: one with no checks passed none. Then its result (its whole report follows as
      // `report.md`), what else the person decides on — the reviewer's notes, words told and not read — and in a
      // worktree, the branch to look at first.
      const branch = worktreeBranch(mission);
      const passed = mission.checks.length > 0 ? "passed its checks" : "is done";
      return [`☑ ${name} ${passed}.`, mission.summary?.trim() ?? "", detail.trim(), branch ? `Branch: ${branch}` : "", `Accept: /mission accept ${id}, or /mission continue ${id} with what is missing.`]
        .filter(Boolean)
        .join(GAP);
    }
    case "unknown_outcome":
      return `⚠ ${name} was cut off by a restart in the middle of ${detail}, and whether it ran is unknown.${GAP}Check, then /mission continue ${id} or /mission stop ${id}.`;
    case "stuck":
      return `${then(`⚠ ${name} is stuck:`, clip(detail.trim(), 600))}${GAP}/mission continue ${id} to try again, /mission accept ${id} to accept it as it is, /mission stop ${id} to end it.`;
    case "retry":
      // Said once, when it is held up: each try after is quiet, and only its going on again or a person's turn is told.
      // "Paused" is not its word: that is a mission someone paused, which does nothing until someone says to go on.
      return `${then(`⏳ ${name} is held up because its model could not answer:`, clip(detail.trim(), 400))}${GAP}It tries again by itself, ${retryRhythm()}, for about a day. /mission continue ${id} to try now, /mission stop ${id} to end it.`;
    case "after":
      // `detail` names the one it was to follow and how that ended. Asked once: work that needed the first is likely
      // wrong without it, and whether it did is the person's to know.
      return `⚠ ${name} has not started: ${detail}.${GAP}/mission continue ${id} starts it anyway, by itself · /mission stop ${id} drops it.`;
    case "paused":
      // `detail` says who paused it ("paused by Sam"). What it keeps is said, since a stop keeps none of it going.
      return `⏸ ${name} is ${detail}. Its work so far and its folder are kept, and the time it is paused is not counted.${GAP}/mission continue ${id} goes on from its checklist, whenever you like · /mission stop ${id} ends it.`;
  }
}

/**
 * A question as a notice carries it. Never clipped unsaid (0.8.7): a question cut at 800 characters lost the options it
 * ended with, and the person answered half a question. Past what one notice carries, it says where the whole of it is.
 */
function questionShown(id: string, question: string): string {
  const whole = question.trim();
  const cut = clip(whole, QUESTION_CHARS, QUESTION_CHARS);
  return cut === whole ? whole : `${cut}\n(The question goes on: /mission show ${id} has all of it)`;
}

/**
 * A question asked by a mission that goes on with other work (`keep_working`): said so, since its person otherwise
 * reads a question as work held up. No "accept it as it is": it has not stopped.
 */
export function asksMeanwhileNotice(mission: Pick<Mission, "id" | "title">, question: string): string {
  const id = shortId(mission.id);
  return `${then(`❓ ${called(mission)} asks, and works on meanwhile:`, questionShown(id, question))}${GAP}Answer: reply to this in your own words, or /mission answer ${id} <your answer>`;
}

/** How a change of a check is answered from a chat: by the person's own word, which no agent there passes on. */
const agreeOrRefuse = (id: string): string => `Answer: /mission answer ${id} agree, or /mission answer ${id} refuse`;

/**
 * Its agent proposes one check in place of another (`check-change.ts`). `question` names both, whole: what is agreed to
 * is never cut. An automation's run says whose check changes, since the automation starts the next run with its own.
 */
export function changeNotice(mission: Pick<Mission, "id" | "title" | "jobId">, agent: string, question: string, meanwhile: boolean): string {
  const asks = `❓ ${called(mission)}: ${agent} wants to replace a check${meanwhile ? ", and works on meanwhile" : ""}.`;
  const run = mission.jobId ? "Agreed, it is replaced for this run. The automation keeps its own check for the next one." : "";
  return [then(asks, question.trim()), run, agreeOrRefuse(shortId(mission.id))].filter(Boolean).join(GAP);
}

/** A question said again, with how it is answered: cut to its start, but a change of a check, which is agreed to whole. */
function askedAgain(id: string, asked: Pick<Answered, "question" | "check">): { words: string; answer: string } {
  const words = asked.question.trim();
  return asked.check ? { words, answer: agreeOrRefuse(id) } : { words: clip(words, 400), answer: `Answer: reply to this in your own words, or /mission answer ${id} <your answer>` };
}

/** Its turn ended with that question still open: what it could do without the answer is done, and it waits now. Said once. */
export function nowWaitsNotice(mission: Pick<Mission, "id" | "title">, asked: Pick<Answered, "question" | "check">): string {
  const id = shortId(mission.id);
  const { words, answer } = askedAgain(id, asked);
  return `${then(`⏸ ${called(mission)} has done what it could without your answer, and waits for it now:`, words)}${GAP}${answer} · or accept it as it is: /mission accept ${id}`;
}

/**
 * It said it was done with that question still open: nothing is checked and nothing is offered for acceptance until the
 * answer, which may change the work. Said once, in place of the result the person would otherwise be asked to accept.
 */
export function finishedWaitsNotice(mission: Pick<Mission, "id" | "title">, asked: Pick<Answered, "question" | "check">): string {
  const id = shortId(mission.id);
  const { words, answer } = askedAgain(id, asked);
  return `${then(`⏸ ${called(mission)} has finished everything else, and waits for your answer before it says it is done:`, words)}${GAP}${answer} · or accept it as it is: /mission accept ${id}`;
}

/** A mission held up for its model answered again (`retry`): said once, so the person knows it is no longer stalled. */
export function goesOnNotice(mission: Pick<Mission, "id" | "title">, tries: number): string {
  return `▶ ${called(mission)} goes on: its model answered again${tries > 1 ? ` after ${tries} tries` : ""}.`;
}

/** The files a notice names of what was left uncommitted: the first few say what kind of thing it is, the count says the rest. */
const LEFT_NAMED = 6;

/**
 * What a mission left uncommitted in its own folder, and the day the folder goes with it: said once, as it ends, the
 * one time a person can still have it committed. The folder is a workbench and is removed whatever it holds; kept for
 * good where anything was uncommitted, seven such folders held 1.4 GB on a live box for a file a framework writes
 * again and the missions' own reports. `left`: the files by name; `goes`: that day. Nothing where nothing was left.
 */
export function leftLine(mission: Pick<Mission, "id" | "workdir" | "branch">, left: readonly string[], goes: string): string {
  if (left.length === 0) return "";
  const named = left.slice(0, LEFT_NAMED).join(", ");
  const more = left.length > LEFT_NAMED ? ` and ${left.length - LEFT_NAMED} more` : "";
  const branch = worktreeBranch(mission);
  return `Not committed in its folder${branch ? `, so not on ${branch}` : ""}: ${named}${more}. The folder is removed on ${goes} with whatever is in it: have what should be kept committed before then.`;
}

/**
 * Told once to the chat of a mission that ended before its folder was a workbench and was kept for files nobody
 * committed: its own notice said the folder was kept while they were there. It has a day now, and this says which.
 */
export function keptUntilNotice(mission: Pick<Mission, "id" | "title" | "workdir" | "branch">, left: readonly string[], goes: string): string {
  return `${called(mission)} ended a while ago, and its folder was kept for files nobody committed. A mission's folder is now removed a week after it ends, whatever is in it. ${leftLine(mission, left, goes)}`;
}

/** What an ended mission's folder holds that nobody committed, by name, and the day the folder goes. */
export interface Left {
  files: readonly string[];
  goes: string;
}

/** How a mission came to be done, in a few words, and the note of whoever closed it outside its checks. */
export function howDone(mission: Pick<Mission, "reviewed" | "checks" | "reason">, accepted: boolean): { how: string; note: string } {
  // What happened, not what was asked for: a reviewer that could not run left a person to accept, and is not "reviewed".
  // A done mission has a reason only when a person closed it without its checks passing — done outside them, or
  // accepted as it stood (`person.ts`): the reason says which, and by whom. Saying they passed would be the one claim
  // the notice must not make.
  const reason = mission.reason ?? [mission.checks.length > 0 ? "checks passed" : "", mission.reviewed ? "reviewed" : "", accepted ? "accepted" : ""].filter(Boolean).join(", ");
  // Closed as done outside its checks: the note saying where is whoever closed it's own words, and long. In the
  // brackets with the rest, the first line ran on for a paragraph before the result began.
  const at = reason.indexOf(`${OUTSIDE}: `);
  return at < 0 ? { how: reason, note: "" } : { how: reason.slice(0, at + OUTSIDE.length), note: reason.slice(at + OUTSIDE.length + 2).trim() };
}

/**
 * *Done* (0.8.11): how it ended, its result, its branch. Its whole report follows as `report.md`, then its files; the
 * report cut to 1,500 characters here, and a `Files:` line naming the code it changed, are gone. Where something of the
 * work is still missing, it is opened again (`again.ts`), and only a person who knows the command would.
 */
export function doneNotice(mission: Pick<Mission, "id" | "title" | "summary" | "reviewed" | "checks" | "workdir" | "branch" | "reason">, accepted: boolean, left: Left = { files: [], goes: "" }): string {
  const { how, note } = howDone(mission, accepted);
  // A mission in a worktree of its own ends with its branch: where its work is, whether or not it was merged.
  const branch = worktreeBranch(mission);
  return [`✓ ${called(mission)} done${how ? ` (${how})` : ""}.`, note, mission.summary?.trim() ?? "", branch ? `Branch: ${branch}` : "", leftLine(mission, left.files, left.goes), `Something still missing? /mission continue ${shortId(mission.id)} <what is missing>`].filter(Boolean).join(GAP);
}

/** Who stopped or dropped it (" by Sam"), of the reason that says so and nothing else (`person.ts` `stopMission`). */
export function stoppedBy(mission: Pick<Mission, "status">, why: string): string | undefined {
  return mission.status === "stopped" ? /^(?:stopped|dropped)( by .+)$/.exec(why.trim())?.[1] : undefined;
}

/**
 * *Ended*, failed, stopped or, where nothing of it had run, dropped: by whom, or why, in place of a result. A report it
 * has follows as `report.md`. `left`: the files of its folder nobody committed, with the day the folder goes. A stop
 * cuts its turn in the middle of whatever it was doing: Nix's mission was stopped with seven files staged and the notice
 * said "stopped by agent nix" and nothing of them. Said, the person knows the work is there, what it is, and until when.
 */
export function endedNotice(mission: Pick<Mission, "id" | "title" | "status" | "startedAt" | "workdir" | "branch">, why: string, left: Left = { files: [], goes: "" }): string {
  const by = stoppedBy(mission, why);
  const verb = mission.status !== "stopped" ? "ended" : mission.startedAt === null ? "dropped" : "stopped";
  const first = `✗ ${called(mission)} ${verb}${by ? `${by}.` : `: ${clip(why.trim(), 600)}`}`;
  return [first, leftLine(mission, left.files, left.goes)].filter(Boolean).join(GAP);
}

/** A progress line, written from the checklist — never by the model, so it costs nothing and claims nothing more. */
export function progressNotice(mission: Pick<Mission, "id" | "title">, plan: KeptPlan): string {
  const finished = plan.steps.filter((step) => step.state === "done" || step.state === "skipped");
  const last = finished.at(-1);
  return `… ${called(mission)}: ${finished.length} of ${plan.steps.length} steps done${last ? ` (last: ${clip(last.text.trim(), 160)})` : ""}`;
}

export function warnNotice(mission: Pick<Mission, "id" | "title">, what: string): string {
  return `${called(mission)} has used 80% of ${what}.`;
}

/**
 * A wait followed up. `asked` is what it waits on in somebody's words, its question above all; where there is none,
 * `waitsFor` says it in the daemon's ("your answer").
 */
export function followUpNotice(mission: Pick<Mission, "id" | "title">, asked: string | null | undefined, waitsFor: string): string {
  const words = asked?.trim();
  return words ? then(`⏰ ${called(mission)} is still waiting for you:`, clip(words, 400)) : `⏰ ${called(mission)} is still waiting for ${waitsFor}.`;
}
