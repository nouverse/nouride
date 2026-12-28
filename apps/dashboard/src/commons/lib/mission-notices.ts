/**
 * What a mission is announced for (`use-mission-notices.ts`): it ended done, failed or stopped, or it waits for the
 * reader. Held up is not: it tries again by itself, and Work shows it. Which change is new is decided against what this
 * browser already announced, kept by mission, so a reload announces nothing it announced before, and a browser that
 * has never kept any announces nothing on its first look: what was already so when it came is not news.
 *
 * Pure, so each change is tested without a page.
 */

import type { MissionView } from "@nouride/wire";
import { openQuestion, stoppedOrDropped, waitingLine, waitsForReader } from "@/commons/lib/mission-waits";
import { questionLine } from "@/commons/lib/question";

export type Announced = "done" | "failed" | "stopped" | "needs you";

/** What a mission is announced as now, or nothing. */
export function announcedAs(mission: MissionView): Announced | null {
  if (mission.status === "done" || mission.status === "failed" || mission.status === "stopped") return mission.status;
  // A draft waits for its start, which is no call on the reader: `waitsForReader` leaves it out.
  if (waitsForReader(mission)) return "needs you";
  return null;
}

/** By mission, what it was last announced as; "" for one seen and not announced. */
export type Kept = Record<string, Announced | "">;

/**
 * The missions to announce now, and what to keep after. `kept` null is a browser that keeps none yet: everything is
 * taken as seen. Only the missions listed are kept, so the record is as long as the list.
 */
export function newNotices(missions: readonly MissionView[], kept: Kept | null): { announce: { mission: MissionView; as: Announced }[]; kept: Kept } {
  const next: Kept = {};
  const announce: { mission: MissionView; as: Announced }[] = [];
  for (const mission of missions) {
    const now = announcedAs(mission) ?? "";
    next[mission.id] = now;
    if (kept && now && kept[mission.id] !== now) announce.push({ mission, as: now });
  }
  return { announce, kept: next };
}

/**
 * How a done mission ended, for a line under its name: "checks passed, reviewed". A done mission has a reason only
 * where a person closed it without its checks passing (accepted as it stood, or done outside them): then the reason
 * is the line, since "checks passed" is the one thing that cannot be said of it. A mission a person had accepted
 * while its check kept failing was announced as "checks passed".
 */
export function doneHow(mission: Pick<MissionView, "checks" | "reviewed" | "reason">): string {
  if (mission.reason) return mission.reason.replace(/\s+/g, " ").trim();
  return [mission.checks.length > 0 ? "checks passed" : "", mission.reviewed ? "reviewed" : ""].filter(Boolean).join(", ");
}

/** A notice's words: the word over it, the cat's pose, and the line under its name. */
export function noticeWords(mission: MissionView, as: Announced, agent: string): { label: string; pose: "trophy" | "stuck" | "waiting"; tone: "success" | "accent" | "plain"; line: string } {
  if (as === "done") {
    const how = doneHow(mission);
    return { label: "Mission done", pose: "trophy", tone: "success", line: [agent, ...(how ? [how] : [])].join(" · ") };
  }
  if (as === "needs you") {
    const asked = openQuestion(mission);
    return { label: "Mission needs you", pose: "waiting", tone: "accent", line: asked ? `${agent} ${asked.check ? "wants to replace a check" : "asks"}: “${questionLine(asked.question)}”` : `${agent} · ${waitingLine(mission)}` };
  }
  return { label: `Mission ${as === "failed" ? "failed" : stoppedOrDropped(mission)}`, pose: "stuck", tone: "plain", line: [agent, ...(mission.reason ? [mission.reason.replace(/\s+/g, " ").trim()] : [])].join(" · ") };
}
