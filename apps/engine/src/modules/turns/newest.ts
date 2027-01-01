/**
 * The newest part of a conversation, which is what a page draws of it at first.
 *
 * All that is kept of one was read, sent and drawn each time it was opened, a hundred turns with every step of each, for
 * the few at its end that somebody looks at. What is older is asked for when they go there, and the steps of a turn
 * when they open its list.
 */

import { isCounted } from "./counted-steps.store.ts";
import { historyOf, type EarlierMessage, type TurnPayload } from "./transcript.ts";
import type { TurnView } from "./turns.store.ts";

/** What of a conversation is asked for: so many of its newest turns, and whether the steps of each are folded. */
export interface Part {
  limit?: number;
  folded: boolean;
}

/** How many of a room's turns its transcript holds where nobody asks for fewer, and the most that a part holds. */
export const ROOM_TURNS = 200;
/** How many lines of a room a part holds for each of its turns: where people mostly talk to each other, few are answered. */
const LINES_A_TURN = 4;

/** `?limit=` and `?steps=fold`, as a client asks for them. One that names neither is answered with all there is. */
export function partAsked(query: Record<string, string>): Part {
  const limit = Number.parseInt(query.limit ?? "", 10);
  return { ...(limit > 0 ? { limit: Math.min(limit, ROOM_TURNS) } : {}), folded: query.steps === "fold" };
}

/**
 * The newest `limit` finished turns, and what was said since the oldest of them: sent on their own, older messages read
 * as if nobody had answered them. Where more was said than a part holds, it begins at the oldest line of those it does.
 * `from` is when it begins, where something older than that was left out.
 */
export function newestOf<Said extends { id: string; at: number }>(read: (limit: number) => TurnView[], said: Said[], limit: number): { turns: TurnView[]; messages: Said[]; from?: number } {
  let asked = limit + 1;
  let rows = read(asked);
  // A turn still at work is the live view's, and takes the place of none that is over: as many more are read.
  while (rows.length === asked && historyOf(rows).length <= limit) {
    asked = limit + 1 + rows.length - historyOf(rows).length;
    rows = read(asked);
  }
  const finished = historyOf(rows);
  const newest = finished.slice(-limit);
  const [oldest] = newest;
  const byTurns = oldest && finished.length > limit ? (said.find((message) => message.id === oldest.messageId)?.at ?? oldest.startedAt) : undefined;
  const byLines = said.length > LINES_A_TURN * limit ? said.at(-LINES_A_TURN * limit)!.at : undefined;
  if (byTurns === undefined && byLines === undefined) return { turns: newest, messages: said };
  const from = Math.max(byTurns ?? 0, byLines ?? 0);
  const turns = newest.filter((turn) => turn.startedAt >= from);
  // And any that a turn sent here answers, however long it waited.
  const answered = new Set(turns.map((turn) => turn.messageId));
  return { turns, messages: said.filter((message) => message.at >= from || answered.has(message.id)), from };
}

/** Of what the session alone still has from before its turns, as much as makes up the part: a question and an answer for each turn it is short of. */
export function makingUp(earlier: EarlierMessage[], turns: number, { limit }: Part): EarlierMessage[] {
  return limit === undefined ? earlier : earlier.slice(Math.max(0, earlier.length - 2 * (limit - turns)));
}

/** What is drawn of a turn's steps while their list is closed: what was said to it as it worked, and what it made. */
const isDrawn = (step: TurnPayload["steps"][number]): boolean => step.kind === "steer" || step.kind === "steer_reply" || step.page !== undefined || step.liveEdit !== undefined;

/** A turn with its steps folded: how many it took, and of them only what is drawn before somebody opens the list. */
export function withStepsFolded<T extends Pick<TurnPayload, "steps">>(turn: T): T & { folded: number } {
  return { ...turn, steps: turn.steps.filter(isDrawn), folded: turn.steps.filter(isCounted).length };
}

/** Turns left out of a part, as what they made: the steps that wrote a page, and when. */
export function pagesOf(turns: TurnPayload[]): Pick<TurnPayload, "steps" | "startedAt" | "endedAt">[] {
  return turns.map(({ steps, startedAt, endedAt }) => ({ steps: steps.filter((step) => step.page !== undefined), startedAt, ...(endedAt === undefined ? {} : { endedAt }) }));
}
