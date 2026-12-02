/**
 * What was said in a conversation before a coding CLI's session began in it, for that session's first prompt.
 *
 * A CLI keeps its own context, by session, and Nouride keeps the conversation. A session that begins new in a
 * conversation that has turns knew nothing of them: the kept one could not be reopened, the agent's instructions
 * changed, the agent moved to another CLI or from a model to one. Counted on one install's own records, a month of
 * them: a session began so 71 times for one agent, in conversations that had 322 turns at the median by then.
 *
 * So the newest turns are said in the new session's first prompt, picked here with no model asked: whole turns, the
 * newest first, within a budget of characters. They are said as what was said before, not as messages to answer;
 * what did not fit is counted, with the tool that finds it where the turn has one. A tool's call and its result were
 * the session's own doing and are not said again: what came in and what the agent answered are.
 */

import { createLogger, messageText, type ChatMessage } from "@nouride/shared";
import { groupTurns } from "@/modules/llm/context.ts";
import { isSummary, SUMMARY_PREFIX } from "@/modules/llm/summarize.ts";

const log = createLogger("external-agents");

/**
 * The characters a new session is told of what came before. The newest ten turns of a conversation, asked and
 * answered, took 15,143 characters at the median where a session began new, and 22,228 at nine in ten (the same
 * count): rounded up, ten turns nearly every time. Paid once a session, not once a turn.
 */
export const EARLIER_CHARS = 24_000;

/** One message's share of it at most, a sixth: a long answer keeps its head and its end, not the place of the turns around it. */
const MESSAGE_CHARS = EARLIER_CHARS / 6;

export interface EarlierTalk {
  /** What the first prompt opens with: the turns, between two lines that say what they are. */
  text: string;
  /** The turns said, of the turns the conversation had. */
  shown: number;
  of: number;
}

/** A message longer than its share: its head and its end, with how much between them is not said. */
function fitted(words: string): string {
  if (words.length <= MESSAGE_CHARS) return words;
  const head = Math.floor((MESSAGE_CHARS * 2) / 3);
  const end = MESSAGE_CHARS - head;
  return `${words.slice(0, head)}\n[… ${words.length - MESSAGE_CHARS} characters here are not shown …]\n${words.slice(-end)}`;
}

/**
 * A turn as it is said: what came in, and what the agent said to it. A compaction's summary is kept as a message from
 * the person, and is none: it is said as what it is.
 */
function said(turn: readonly ChatMessage[]): string[] {
  return turn.flatMap((message) => {
    if (message.role !== "user" && message.role !== "assistant") return [];
    const summary = isSummary(message);
    const text = messageText(message.content);
    const words = fitted((summary ? text.slice(SUMMARY_PREFIX.length) : text).trim());
    if (!words) return [];
    return [`${summary ? "Before that, in short" : message.role === "user" ? "To you" : "You said"}: ${words}`];
  });
}

/**
 * The newest turns of `history` as a new session's first prompt opens with them, or null where nothing was said
 * before. The newest turn is always said, however long; the ones before it while they fit `budget`.
 */
export function earlierTalk(history: readonly ChatMessage[], hasSearch: boolean, budget = EARLIER_CHARS): EarlierTalk | null {
  const turns = groupTurns([...history]).map((turn) => said(turn).join("\n")).filter((turn) => turn !== "");
  if (turns.length === 0) return null;
  const picked: string[] = [];
  let used = 0;
  for (let at = turns.length - 1; at >= 0; at -= 1) {
    if (picked.length > 0 && used + turns[at]!.length > budget) break;
    picked.unshift(turns[at]!);
    used += turns[at]!.length;
  }
  const left = turns.length - picked.length;
  const cut = left === 0 ? "" : ` The ${left === 1 ? "turn before these is" : `${left} turns before these are`} not shown${hasSearch ? ": `memory_search` finds what was said in them" : ""}.`;
  const opens = `[What was said in this conversation before your session began, oldest first. You were in it and answered already: it is here for you to know, not to answer again.${cut}]`;
  return { text: `${[opens, ...picked, "[End of what was said before. The message to answer now follows.]"].join("\n\n")}\n\n`, shown: picked.length, of: turns.length };
}

/** What says a session began new and marks it told: the agent's CLI (`CliConnection`). */
interface NewSessions {
  beganNew(sessionId: string): boolean;
  toldEarlier(sessionId: string): void;
}

/**
 * A prompt in a session: null where the session holds its conversation already (reopened, or answered before). For
 * one that began new, what its prompt opens with (nothing, where nothing was said before), and `answered`, called once
 * the CLI answered that prompt: the session has read it, and the turn's record says so. A prompt the CLI refused lets
 * its session go (`runner.ts`); reopened at the conversation's next turn, it is told again (`CliConnection.anew`).
 */
export function newSessionOpens(cli: NewSessions, sessionId: string, history: readonly ChatMessage[], hasSearch: boolean): { text: string; answered: (agentId: string, note: (line: string) => void) => void } | null {
  if (!cli.beganNew(sessionId)) return null;
  const earlier = earlierTalk(history, hasSearch);
  return {
    text: earlier?.text ?? "",
    answered: (agentId, note) => {
      cli.toldEarlier(sessionId);
      if (!earlier) return;
      log.info("a new session was told what its conversation said before it", { agent_id: agentId, shown: earlier.shown, of: earlier.of, chars: earlier.text.length });
      note(`its session began new here, so it was told what was said before: the newest ${earlier.shown} of ${earlier.of} turns`);
    },
  };
}
