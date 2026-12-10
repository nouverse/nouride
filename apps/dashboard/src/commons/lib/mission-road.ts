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

/**
 * The missions on the road: the ones at work or being checked first, then the ones queued to start, each in the order
 * they came. The first is drawn in full, and one that only waits its turn stood there over one an agent was on.
 */
export function onTheRoad<T extends Pick<MissionView, "status">>(missions: readonly T[]): T[] {
  const moving = missions.filter((mission) => MOVING.has(mission.status));
  return [...moving.filter((mission) => mission.status !== "queued"), ...moving.filter((mission) => mission.status === "queued")];
}

/**
 * Held up: its model could not answer (a plan's limit, a provider down), and it tries again by itself. Nothing is the
 * reader's to do, so it is not "Needs you" anywhere: a person shown one there, with Continue beside it, took the going
 * on for theirs to press and asked whether it ever tried again by itself.
 */
export function isHeldUp(mission: Pick<MissionView, "status" | "waitKind">): boolean {
  return mission.status === "waiting" && mission.waitKind === "retry";
}

/**
 * On the road as Home lists it: the ones at work, then one held up for its model (on its road still, since it goes on
 * by itself, and marked so), then the ones queued.
 */
export function roadsWithHeldUp<T extends Pick<MissionView, "status" | "waitKind">>(missions: readonly T[]): T[] {
  const road = onTheRoad(missions);
  return [...road.filter((mission) => mission.status !== "queued"), ...missions.filter(isHeldUp), ...road.filter((mission) => mission.status === "queued")];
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
