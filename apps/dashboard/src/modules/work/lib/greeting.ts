/**
 * The overview's greeting in words: how many things wait for the person, as a heading, and under it what is moving
 * meanwhile, in one sentence built from the counts. A part that is zero is left out, so the sentence never says
 * "0 helpers". Pure, so each mix of counts is tested without a page.
 */

const COUNTED = ["Nothing", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];

/** "Two things are waiting for you": the count in a word up to ten, as a sentence starts. */
export function waitingTitle(waiting: number): string {
  if (waiting <= 0) return "Nothing is waiting for you";
  if (waiting === 1) return "One thing is waiting for you";
  return `${COUNTED[waiting] ?? waiting} things are waiting for you`;
}

/** "a, b, and c", "a and b", "a". */
function listed(parts: readonly string[]): string {
  if (parts.length <= 2) return parts.join(" and ");
  return `${parts.slice(0, -1).join(", ")}, and ${parts.at(-1)}`;
}

export interface Moving {
  /** What waits for the person: it decides who "everyone else" is. */
  waiting: number;
  missions: number;
  /** Of those, held up for their model: they try again by themselves. */
  heldUp?: number;
  /** Helpers, background jobs, asks and services running, counted together. */
  helpers: number;
  /** When the next automation runs, as it reads after "the next automation": "at 22:00", "tomorrow at 06:30". Null with none to come. */
  next: string | null;
}

/**
 * "Everyone else is busy: 1 mission on the road, 3 helpers at work, and the next automation at 22:00." With nothing
 * waiting there is no "else". With only an automation to come nobody is busy, and it says when that one runs.
 */
export function busyLine({ waiting, missions, heldUp = 0, helpers, next }: Moving): string {
  // In brackets: the sentence lists its parts with commas.
  const held = heldUp <= 0 ? "" : heldUp === missions ? (missions === 1 ? " (held up)" : " (all held up)") : ` (${heldUp} held up)`;
  const busy = [
    ...(missions > 0 ? [`${missions} ${missions === 1 ? "mission" : "missions"} on the road${held}`] : []),
    ...(helpers > 0 ? [`${helpers} ${helpers === 1 ? "helper" : "helpers"} at work`] : []),
  ];
  if (busy.length === 0) return next ? `The next automation runs ${next}.` : waiting > 0 ? "Nothing else is moving right now." : "";
  const who = waiting > 0 ? "Everyone else is busy" : "Your agents are busy";
  return `${who}: ${listed([...busy, ...(next ? [`the next automation ${next}`] : [])])}.`;
}
