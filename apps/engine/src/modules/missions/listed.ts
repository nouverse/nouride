/**
 * What a list of missions holds, and in which order: the Missions page's, and the one a connected app is given.
 */

import type { Missions } from "./missions.ts";
import { seenAs, type Mission } from "./types.ts";

const DAY_MS = 24 * 60 * 60_000;
const ORDER = { needs_you: 0, working: 1, done: 2, ended: 2 } as const;

/**
 * How many days back an ended mission is listed: a week unless more is asked for, a month at most: a short list, never
 * every mission that ever ended. One still open is listed however old: it is what a person may have to act on.
 */
export const LISTED_DAYS = { usual: 7, most: 30 } as const;

/**
 * Every mission still open, however many were started after it, then the newest `limit` that ended, within `days`
 * (null: however long ago). Read from the newest alone, a draft old enough left the page while it still waited to be
 * started.
 */
export function listed(missions: Pick<Missions, "now" | "recent" | "stillOpen">, ask: { agent?: string | undefined; limit: number; days: number | null }): Mission[] {
  const now = missions.now();
  const ended = missions.recent(ask.limit, ask.agent).filter((mission) => mission.endedAt !== null && (ask.days === null || now - mission.endedAt < ask.days * DAY_MS));
  return [...missions.stillOpen(ask.agent), ...ended];
}

type Dated = Pick<Mission, "status" | "createdAt" | "endedAt">;

/**
 * What needs its person first, then what is at work, then what ended; the newest first in each. One that ended is as new
 * as its end, done or not: behind everything done, one that failed a minute ago stood under last week's.
 */
export const byNeed = (a: Dated, b: Dated): number => ORDER[seenAs(a.status)] - ORDER[seenAs(b.status)] || (b.endedAt ?? b.createdAt) - (a.endedAt ?? a.createdAt);
