/**
 * What of a conversation is older than the part its page opens on.
 *
 * A page opens on a conversation's newest turns (`Transcript.more` says when those begin), and reads the rest when
 * somebody goes there. The newest part is read again at each turn's end, and moves on as turns come; the older one is
 * not, and stands before it: whatever is in both is drawn as the newest part has it.
 */

import type { Transcript } from "@nouride/wire";

/** How many turns the newest part holds, and how many lines of a room (`turns/newest.ts` in the engine). */
const TURNS = 30;
const LINES = 120;

interface Named {
  id: string;
}

const idsOf = (list: readonly Named[] | undefined): ReadonlySet<string> => new Set(list?.map(({ id }) => id));

/** What was put together of a newest part, and with which older one: each draw has the same lists while neither changed. */
const joined = new WeakMap<Transcript, { older: Transcript; whole: Transcript }>();

/** The conversation with its older part before its newest, where that was read. */
export function withOlder(newest: Transcript, older: Transcript | undefined): Transcript {
  if (newest.more === undefined || !older) return newest;
  const was = joined.get(newest);
  if (was?.older === older) return was.whole;
  const whole = join(newest, older, newest.more);
  joined.set(newest, { older, whole });
  return whole;
}

function join(newest: Transcript, older: Transcript, from: number): Transcript {
  const { more: _, made: __, ...rest } = newest;
  const [turns, lines] = [idsOf(newest.turns), idsOf(newest.messages)];
  // Two agents asked in one message begin after it: the one left out began after `from`, and no later than the first here.
  const first = newest.turns[0]?.startedAt ?? from;
  return {
    ...rest,
    earlier: older.earlier,
    turns: [...older.turns.filter((turn) => turn.startedAt <= first && !turns.has(turn.id)), ...newest.turns],
    messages: [...(older.messages ?? []).filter((line) => line.at < from && !lines.has(line.id)), ...(newest.messages ?? [])],
    events: [...(newest.events ?? []), ...(older.events ?? []).filter((event) => event.at < from)],
  };
}

/** Whether so much has come since the older part was read that the newest is about to begin after it ends. */
export function isOutrun(newest: Transcript, older: Transcript): boolean {
  const since = (now: readonly Named[] | undefined, then: readonly Named[] | undefined) => {
    const known = idsOf(then);
    return (now ?? []).filter(({ id }) => !known.has(id)).length;
  };
  return since(newest.turns, older.turns) > (TURNS * 2) / 3 || since(newest.messages, older.messages) > (LINES * 2) / 3;
}
