/**
 * What an asked agent is handed of the asks the same agent made of it earlier in this conversation, before the new one.
 *
 * An asked agent answers with no session of its own (`peer-turn.ts`, "No session"): asked "check again" five minutes
 * after it answered, it knew nothing of the first ask, and looked again from nothing or asked what was meant. A session
 * kept per asking agent was weighed and left for later: this is the middle way, the earlier asks
 * and their answers, said as what was said before, not as work to do, as a coding CLI's new session is told the
 * conversation it joins (`external-agents/earlier-talk.ts`).
 *
 * Only the asks this agent made of that one, in this conversation: another agent's asks are that agent's business, and
 * a conversation started over with `/new` leaves its asks behind.
 */

import type { EarlierAsk } from "@/modules/turns/earlier-asks.store.ts";

/**
 * The characters the earlier asks take at most. Counted on one install's own records, 22 asks: an ask and its answer were 940
 * characters at the median and 2,924 at nine in ten, and the most one agent asked another in one conversation was 8.
 * So the newest four nearly always fit, and eight at the median. Paid on each ask, not each turn.
 */
export const EARLIER_ASKS_CHARS = 12_000;

/** Rows read back, the newest first, before the length decides: past the most seen in one conversation. */
export const EARLIER_ASKS_READ = 12;

/** One ask's share at most, a third: a long answer keeps its head and its end, not the place of the asks before it. */
const ASK_CHARS = EARLIER_ASKS_CHARS / 3;

/** What the earlier asks open with: they were answered already, and are not to be answered again. */
export const EARLIER_ASKS_OPEN = (by: string) =>
  `[Earlier in this conversation ${by} asked you these, oldest first, and this is what you answered. That work is done: ` +
  "it is here so you know what you found and said, not to answer again. Asked about the same thing now, start from it.]";

const ENDED: Record<EarlierAsk["status"], string> = {
  done: "",
  failed: "(It failed before you finished.)",
  cancelled: "(You were stopped before you finished.)",
  interrupted: "(A restart cut you off before you finished.)",
};

/** A text past its share: its head and its end, with how much between them is not said. */
function fitted(words: string): string {
  if (words.length <= ASK_CHARS) return words;
  const head = Math.floor((ASK_CHARS * 2) / 3);
  const end = ASK_CHARS - head;
  return `${words.slice(0, head)}\n[… ${words.length - ASK_CHARS} characters here are not shown …]\n${words.slice(-end)}`;
}

function said(ask: EarlierAsk): string {
  const answer = [ask.answer.trim(), ENDED[ask.status]].filter(Boolean).join("\n");
  return fitted(`Asked: ${ask.task.trim()}\nYou answered: ${answer || "(nothing)"}`);
}

/**
 * The block the asked agent's message opens with, or null where it was asked nothing before here. `asks` the newest
 * first, as read; the newest is always said, the ones before it while they fit `budget`.
 */
export function earlierAsksText(asks: readonly EarlierAsk[], by: string, budget = EARLIER_ASKS_CHARS): string | null {
  const picked: string[] = [];
  let used = 0;
  for (const ask of asks) {
    const text = said(ask);
    if (picked.length > 0 && used + text.length > budget) break;
    picked.unshift(text);
    used += text.length;
  }
  if (picked.length === 0) return null;
  return [EARLIER_ASKS_OPEN(by), ...picked, `[End of the earlier asks. ${by}'s new ask follows.]`].join("\n\n");
}
