/**
 * Work's overview's missions, as its Missions card draws them (`MissionsCard`): what needs the person, what is on the
 * road with the held-up one among it, the one finished last today and the backlog, with a count for each state that
 * opens the Missions board on its column. And each row's line. Pure, so each mix is tested without a page.
 *
 * It showed the missions at work and nothing else: one that asked a question was a card of its own above, one that had
 * just finished and the drafts waiting to start were on the board alone.
 */

import type { MissionView } from "@nouride/wire";
import { ago, howLong } from "@/commons/lib/format";
import { isHeldUp, onTheRoad } from "@/commons/lib/mission-road";
import { missionsWaiting } from "@/commons/hooks/use-needs-you";
import { isDraft, openQuestion, stoppedOrDropped, waitingLine } from "@/commons/lib/mission-waits";
import { questionLine } from "@/commons/lib/question";
import { doneHow } from "@/commons/lib/mission-notices";
import { daysAgo } from "@/commons/lib/when";

const ENDED = new Set<MissionView["status"]>(["done", "failed", "stopped"]);

export interface OverviewMissions {
  /** A mission's question, a result to accept, a limit: what waits for the reader (`missionsWaiting`). */
  needs: MissionView[];
  /** At work and checking, then held up for its model, then queued. */
  road: MissionView[];
  heldUp: number;
  /** Ended today, the last first. */
  finished: MissionView[];
  /** Drafts, the newest first. */
  backlog: MissionView[];
}

export function overviewMissions(all: readonly MissionView[], now: number = Date.now()): OverviewMissions {
  const needs = missionsWaiting(all);
  // One at work that asked the reader something is theirs to answer: drawn once, under Needs you, as the board does.
  const road = onTheRoad(all).filter((mission) => !needs.includes(mission));
  const held = all.filter(isHeldUp);
  return {
    needs,
    road: [...road.filter((mission) => mission.status !== "queued"), ...held, ...road.filter((mission) => mission.status === "queued")],
    heldUp: held.length,
    finished: all.filter((mission) => ENDED.has(mission.status) && mission.endedAt !== null && daysAgo(mission.endedAt, now) === 0).sort((a, b) => (b.endedAt ?? 0) - (a.endedAt ?? 0)),
    backlog: all.filter(isDraft).sort((a, b) => b.createdAt - a.createdAt),
  };
}

/** The board's column a count opens (`board.ts`, `fromLink`). */
export type BoardTab = "needs" | "working" | "backlog" | "finished";

/** A count over the groups: how many, in words, and the board's column it opens. None at zero. */
export function overviewCounts(groups: OverviewMissions): { key: string; count: number; words: string; tab: BoardTab }[] {
  return [
    { key: "needs", count: groups.needs.length, words: "needs you", tab: "needs" as const },
    { key: "held", count: groups.heldUp, words: "held up", tab: "working" as const },
    { key: "road", count: groups.road.length, words: "on the road", tab: "working" as const },
    { key: "backlog", count: groups.backlog.length, words: "in the backlog", tab: "backlog" as const },
    { key: "finished", count: groups.finished.length, words: "finished today", tab: "finished" as const },
  ].filter((one) => one.count > 0);
}

/** A clock time, as a row says when something is: "21:58". */
const clockOf = (at: number) => new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

/** "Nero asks: “Which region…?” · asked 12 min ago", or what else it waits for. */
export function needsLine(mission: MissionView, name: string, now: number = Date.now()): string {
  const asked = openQuestion(mission);
  if (asked) return `${name} asks: “${questionLine(asked.question)}” · asked ${ago(asked.at, now)}`;
  return `${name} · ${waitingLine(mission)}`;
}

/**
 * "Nix · 1 h so far · at step 5 of 9: the Overview from the mockup"; held up, why and when it tries again, and how far
 * it is: "its model did not answer, it tries again at 23:10 · 3 of 10 steps".
 */
export function roadRowLine(mission: MissionView, name: string): string {
  const list = mission.checklist;
  const counted = list && list.total > 0;
  if (isHeldUp(mission)) {
    const when = mission.retryAt !== undefined ? `, it tries again at ${clockOf(mission.retryAt)}` : ", it tries again by itself";
    return [`${name} · its model did not answer${when}`, ...(counted ? [`${list.done} of ${list.total} steps`] : [])].join(" · ");
  }
  // What it waits for, in the words its page and its chat say it by: "starts soon" alone named nothing, and a mission
  // queued behind another read on Work as if it were about to start.
  // A reason that names the agent already ("Nero works on one mission at a time…") is not led by its name twice.
  if (mission.status === "queued" && mission.queuedFor) return mission.queuedFor.startsWith(`${name} `) ? `queued: ${mission.queuedFor}` : `${name} · queued: ${mission.queuedFor}`;
  // One opened again after its end had started long before.
  if (mission.status === "queued") return `${name} · ${mission.startedAt === null ? "starts" : "goes on"} soon`;
  if (mission.status === "checking") return `${name} · ${howLong(mission.workedMs ?? 0)} so far · checking the work`;
  const active = list?.active ? oneLine(list.active) : "";
  const at = counted ? `at step ${Math.min(list.done + 1, list.total)} of ${list.total}${active ? `: ${active}` : ""}` : active ? `at ${active}` : "";
  return [`${name} · ${howLong(mission.workedMs ?? 0)} so far`, ...(at ? [at] : [])].join(" · ");
}

/** "Nix · done at 21:58 · checks passed, reviewed": how it ended and when. */
export function finishedLine(mission: MissionView, name: string): string {
  const at = clockOf(mission.endedAt ?? mission.updatedAt);
  if (mission.status === "failed") return [`${name} · failed at ${at}`, ...(mission.reason ? [oneLine(mission.reason)] : [])].join(" · ");
  if (mission.status === "stopped") return `${name} · ${stoppedOrDropped(mission)} at ${at}`;
  const how = doneHow(mission);
  return [`${name} · done at ${at}`, ...(how ? [how] : [])].join(" · ");
}

/** "Nix · drafted 4 days ago · waits for you to start it", the last where it is the reader's to start. */
export function backlogLine(mission: MissionView, name: string, now: number = Date.now()): string {
  return [`${name} · drafted ${ago(mission.createdAt, now)}`, ...(mission.changeable !== false ? ["waits for you to start it"] : [])].join(" · ");
}
