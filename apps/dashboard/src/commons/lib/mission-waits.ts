/**
 * A mission among the things that wait for the person (Home's cards, Work, the count in the menu): which missions
 * those are, and what each waits for in a few words of its own.
 *
 * Every one of them used to say "Waiting for your answer". A draft the person had asked to be kept for later stood
 * there as a question, and a mission that had asked one while it went on working was not there at all.
 */

import type { MissionAnswered, MissionView } from "@nouride/wire";
import { questionLine } from "@/commons/lib/question";

type Asking = Pick<MissionView, "status" | "waitKind"> & { answers?: readonly MissionAnswered[] };

/**
 * The question it asked that nobody has answered, by the daemon's own rule (`missions/asking.ts`): one asked since
 * questions leave when they are asked, or the one a mission is waiting on. Never an old unanswered line of a mission
 * doing something else, and nothing once it has ended.
 */
export function openQuestion(mission: Asking): MissionAnswered | null {
  const last = mission.answers?.at(-1);
  const ended = mission.status === "done" || mission.status === "failed" || mission.status === "stopped";
  if (!last || last.answer !== undefined || ended) return null;
  return last.asked !== undefined || (mission.status === "waiting" && mission.waitKind === "input") ? last : null;
}

/** At work with a question open: it asked and went on with what did not depend on the answer. */
export function asksWhileWorking(mission: Asking): boolean {
  return mission.status === "running" && openQuestion(mission) !== null;
}

/** A draft: written by an agent or a person, waiting for someone to start it. Nothing of it has run. */
export function isDraft(mission: Pick<MissionView, "status" | "waitKind" | "startedAt">): boolean {
  return mission.status === "waiting" && mission.waitKind === "accept" && mission.startedAt === null;
}

/** What came of one that was stopped: dropped, where nothing of it had run, as the button under it in a chat says. */
export function stoppedOrDropped(mission: Pick<MissionView, "startedAt">): "stopped" | "dropped" {
  return mission.startedAt === null ? "dropped" : "stopped";
}

/**
 * Whether it waits for the reader. One at work with a question open does. An approval is counted and answered as one,
 * and a mission paused because its model could not answer tries again by itself: neither is a card. Nor is one the
 * reader only reads, which waits for its own person, nor a draft: it is in the Missions board's backlog until
 * someone starts it. Nor one somebody paused: it waits as long as they like, on the Missions board under its own tag,
 * and a count that stood for days over a wait they chose would be a reminder.
 */
export function waitsForReader(mission: Asking & Pick<MissionView, "seen" | "changeable" | "startedAt">): boolean {
  if (mission.changeable === false) return false;
  if (asksWhileWorking(mission)) return true;
  if (isDraft(mission)) return false;
  return mission.seen === "needs_you" && mission.waitKind !== "approval" && mission.waitKind !== "retry" && mission.waitKind !== "paused";
}

/** What it asks, on one line under the word "Asks": its question, or that it wants another check in place of one, and why. */
export function asksLine(asked: MissionAnswered): string {
  return asked.check ? `to replace a check: ${questionLine(asked.question)}` : questionLine(asked.question);
}

/** What it waits for, as its card says it: the question where it asked one, else the wait in its own words. */
export function waitingLine(mission: Asking): string {
  const open = openQuestion(mission);
  if (asksWhileWorking(mission) && open) return `${open.check ? "Wants to replace a check" : "Asks"}, and works on meanwhile: ${questionLine(open.question)}`;
  switch (mission.waitKind) {
    case "input":
      return open ? `Waiting for your ${open.check ? "yes to replace a check" : "answer"}: ${questionLine(open.question)}` : "Waiting for your answer";
    case "accept":
      return "Its result is ready. Accept it or send it back";
    case "limit":
      return "Stopped at a limit. Let it go on or end it";
    case "stuck":
      return "Stuck. See what stopped it";
    case "unknown_outcome":
      return "Cut off by a restart. Check it, then let it go on";
    case "paused":
      return "Paused. Resume it when you like";
    case "after":
      return "Not started: the one it was to follow did not end done. Start it anyway or drop it";
    default:
      return "Waiting for you";
  }
}
