/**
 * A mission as a road (`MissionRoad`): which missions are on one, how far along each is, the stops its checklist names
 * and the line that says who is on it. Pure, so each answer is tested without a page.
 *
 * Nothing here guesses. How far is the checklist's own count, and a mission that has written none is at the start of
 * its road. The stops are the checklist's steps by name, which only a mission's own page answer carries, so a road
 * drawn from the list alone has none.
 */

import type { MissionView, NotesPlanStep } from "@nouride/wire";
import { howLong } from "@/commons/lib/format";

const MOVING = new Set<MissionView["status"]>(["queued", "running", "checking"]);

/** The missions at work: queued, running, or being checked. */
export function onTheRoad<T extends Pick<MissionView, "status">>(missions: readonly T[]): T[] {
  return missions.filter((mission) => MOVING.has(mission.status));
}

/** How far along, from 0 to 1: the steps done of the steps stated, and 0 where none are. */
export function roadShare(checklist: MissionView["checklist"]): number {
  if (!checklist || checklist.total <= 0) return 0;
  return Math.min(1, Math.max(0, checklist.done / checklist.total));
}

export interface RoadStop {
  name: string;
  state: NotesPlanStep["state"];
}

/** More stops than this cannot each keep a readable name under one road, so the road is the progress alone. */
const MAX_STOPS = 8;

/** The checklist's steps as the road's stops, or null where there are too few to be a road or too many to name. */
export function roadStops(steps: readonly Pick<NotesPlanStep, "text" | "state">[] | null | undefined): RoadStop[] | null {
  if (!steps || steps.length < 2 || steps.length > MAX_STOPS) return null;
  return steps.map((step) => ({ name: step.text.replace(/\s+/g, " ").trim(), state: step.state }));
}

/** "Nix is on it · 31 min so far · now at the upgrade run": who, how long, and the step at work where one is named. */
export function roadLine(mission: Pick<MissionView, "status" | "workedMs" | "checklist">, name: string): string {
  if (mission.status === "queued") return `${name} starts it soon`;
  const soFar = `${howLong(mission.workedMs ?? 0)} so far`;
  if (mission.status === "checking") return `${name} is checking the work · ${soFar}`;
  const active = mission.checklist?.active?.replace(/\s+/g, " ").trim();
  return [`${name} is on it`, soFar, ...(active ? [`now at ${active}`] : [])].join(" · ");
}
