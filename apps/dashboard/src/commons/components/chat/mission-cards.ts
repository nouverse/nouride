/**
 * A mission's notices in a conversation, as the cards they are drawn as (`MissionNotice`): which event carries one, and
 * which of them still says how its mission stands. A chat keeps every one, and only the last word on a mission wears
 * that word's colour: five cards of one mission, each amber or green, read as five things to look at.
 *
 * Pure.
 */

import type { ChatEvent, MissionCard, MissionMark, RunningJob } from "@nouride/wire";
import { standingOfRow } from "@/commons/components/chat/MissionRow";

/** What opens in the pane beside a conversation: a mission's page, by its id. */
export const MISSION_KIND = "mission";

const MARKS: readonly MissionMark[] = ["draft", "working", "needs_you", "held", "done", "failed", "stopped"];

/** The card an event carries and the mission it opens; null for every other event, and for a notice from before there were cards. */
export function missionCardOf(event: ChatEvent): { missionId: string; card: MissionCard } | null {
  const { mission, card } = (event.details ?? {}) as { mission?: unknown; card?: Partial<MissionCard> };
  if (typeof mission !== "string" || !card || typeof card.title !== "string" || typeof card.state !== "string" || !MARKS.includes(card.mark as MissionMark)) return null;
  return { missionId: mission, card: { mark: card.mark as MissionMark, title: card.title, state: card.state, ...(typeof card.words === "string" ? { words: card.words } : {}) } };
}

/**
 * The cards that still hold, by their event: each mission's newest. One that says its mission needs its person holds
 * while the mission's row in the conversation still says so: answered on its page, it is over, though no newer card
 * came. `jobs` is undefined until those rows are read once, and the newest is taken at its word until then.
 */
export function cardsInForce(events: readonly ChatEvent[], jobs: readonly RunningJob[] | undefined): ReadonlySet<string> {
  const newest = new Map<string, { event: ChatEvent; mark: MissionMark }>();
  for (const event of events) {
    const found = missionCardOf(event);
    if (!found) continue;
    const held = newest.get(found.missionId);
    if (!held || event.at >= held.event.at) newest.set(found.missionId, { event, mark: found.card.mark });
  }
  const needsYou = (missionId: string): boolean => {
    if (!jobs) return true;
    const row = jobs.find((job) => job.id === missionId);
    return row !== undefined && (standingOfRow(row) === "needs you" || row.mission?.asks === true);
  };
  return new Set([...newest].filter(([missionId, { mark }]) => mark !== "needs_you" || needsYou(missionId)).map(([, { event }]) => event.id));
}
