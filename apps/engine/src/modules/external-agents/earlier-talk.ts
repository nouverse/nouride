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
 *
 * And where its work is (`EarlierWork`). What was said holds none of what was done: told the turns alone, an agent in
 * the middle of a task took its finished steps for not done, and transcribed a recording a second time whose
 * transcript was in its folder. So it is told the folder it worked in and the steps that wrote a file, as the turn
 * records name them, and to look there first.
 */

import { clip, createLogger, messageText, oneLine, plural, type ChatMessage } from "@nouride/shared";
import { groupTurns } from "@/modules/llm/context.ts";
import { withoutOpenedPictures } from "@/modules/llm/opened-pictures.ts";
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
  /** The steps that wrote a file it was told of, where it was told where its work is. */
  wrote?: number;
}

/** Where a conversation's earlier work is: the folder its CLI worked in, and its steps there that wrote a file, newest first. */
export interface EarlierWork {
  folder: string;
  wrote: readonly string[];
}

/** The steps that wrote a file a new session is told, the newest: a list to look through, not the record. */
const WROTE_SHOWN = 20;
/** One step's line at most: a file's path, not a command. */
const STEP_CHARS = 200;
/** The steps of a conversation read for it: the newest of them (`wroteIn`). */
const STEPS_READ = 1_000;

/** A step as the event stream keeps it, and the stream's read of a conversation's newest: what `wroteIn` needs of either. */
interface StepRow {
  agentId: string | null;
  data: Record<string, unknown>;
}
interface StepsOf {
  list(filter: { gatewayId: string; chatId: string; kinds: readonly string[]; newest: true; limit: number }): readonly StepRow[];
}

/**
 * The steps in `rows` (a conversation's `tool` rows, oldest first) that wrote a file and are the agent's own: each
 * one's line as the turn record has it ("Write notes/plan.md"), newest first, a line once. A CLI's step that changes
 * a file is marked as one (`like`); a command names no file it writes, and is not among them.
 */
export function stepsThatWrote(rows: readonly StepRow[], agentId: string): string[] {
  const lines = rows.flatMap((row) => (row.agentId === agentId && row.data.like === "edit" && typeof row.data.text === "string" && row.data.text.trim() ? [row.data.text.trim()] : []));
  return [...new Set(lines.reverse())];
}

/** The agent's steps that wrote a file in a conversation, read from where its turns' steps are kept. */
export function wroteIn(events: StepsOf, agentId: string, gatewayId: string, chatId: string): string[] {
  return stepsThatWrote(events.list({ gatewayId, chatId, kinds: ["tool"], newest: true, limit: STEPS_READ }), agentId);
}

/** Where the work is, as the new session reads it after the turns. */
function onDisk(work: EarlierWork): string {
  const shown = work.wrote.slice(0, WROTE_SHOWN).map((step) => clip(oneLine(step), STEP_CHARS));
  const before = work.wrote.length - shown.length;
  const wrote = shown.length === 0 ? "" : ` Your steps in this conversation that wrote a file, as the turn records name them, newest first (a path that does not start with / is from that folder): ${shown.join("; ")}${before > 0 ? `; and ${before} before these` : ""}.`;
  return `[What you did then is not in these words: the commands you ran and the files you made. Your work is on disk as you left it, in the folder you worked in: ${work.folder}.${wrote} Look at what is there before you do a step again.]`;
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
  return turn.flatMap((stored) => {
    const message = withoutOpenedPictures(stored);
    if (message?.role !== "user" && message?.role !== "assistant") return [];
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
export function earlierTalk(history: readonly ChatMessage[], hasSearch: boolean, budget = EARLIER_CHARS, work?: EarlierWork): EarlierTalk | null {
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
  const cut = left === 0 ? "" : ` The ${left === 1 ? "turn before these is" : `${left} turns before these are`} not shown${hasSearch ? ": `memory` finds what was said in them" : ""}.`;
  const opens = `[What was said in this conversation before your session began, oldest first. You were in it and answered already: it is here for you to know, not to answer again.${cut}]`;
  return { text: `${[opens, ...picked, ...(work ? [onDisk(work)] : []), "[End of what was said before. The message to answer now follows.]"].join("\n\n")}\n\n`, shown: picked.length, of: turns.length, ...(work ? { wrote: Math.min(work.wrote.length, WROTE_SHOWN) } : {}) };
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
 * its session go (`runner.ts`); reopened at the conversation's next turn, it is told again (`CliConnection.anew`). Not
 * where the agent goes on in another process, on its next account: the session holds the prompt refused at the limit.
 * `work` is asked only for a session that began new: where the conversation's earlier work is.
 */
export function newSessionOpens(cli: NewSessions, sessionId: string, history: readonly ChatMessage[], hasSearch: boolean, work?: () => EarlierWork): { text: string; answered: (agentId: string, note: (line: string) => void) => void } | null {
  if (!cli.beganNew(sessionId)) return null;
  const earlier = earlierTalk(history, hasSearch, EARLIER_CHARS, work?.());
  return {
    text: earlier?.text ?? "",
    answered: (agentId, note) => {
      cli.toldEarlier(sessionId);
      if (!earlier) return;
      log.info("a new session was told what its conversation said before it", { agent_id: agentId, shown: earlier.shown, of: earlier.of, chars: earlier.text.length, ...(earlier.wrote !== undefined ? { wrote: earlier.wrote } : {}) });
      note(`its session began new here, so it was told what was said before: the newest ${earlier.shown} of ${earlier.of} ${plural(earlier.of, "turn")}${earlier.wrote !== undefined ? `, and where its work is: its folder${earlier.wrote > 0 ? ` and ${earlier.wrote} ${earlier.wrote === 1 ? "step" : "steps"} that wrote a file` : ""}` : ""}`);
    },
  };
}
