/**
 * Closing a turn that did not finish.
 *
 * One function for every way a turn ends early: `/stop`, a provider error after its retries, the
 * turn's own clock, a shutdown, and — at the next boot — a process that died without a signal. It takes
 * what the journal holds and returns messages a provider accepts:
 *
 * - **Every tool call gets exactly one result.** Both providers refuse a call without one, and an
 *   unclosed call poisons every later turn in the conversation. A call that was running when the turn
 *   was cut off is said to be cut off, and may have partly run; one that never started is said to have
 *   done nothing. Neither is run again — the harness never repeats a call on the model's behalf.
 * - **The last word is the assistant's,** a note saying what happened, so the next message from the
 *   person never sits next to a question or a tool result.
 *
 * Pure, so the crash at every boundary can be tested by closing every prefix of a journal.
 */

import { messageText, type ChatMessage } from "@nouride/shared";
import type { CutCall } from "./cut-calls.ts";
import { describeToolCall } from "@/commons/activity.ts";
import { goOnSentence, goOnWords } from "./go-on-words.ts";
import type { JournalEntry } from "./journal.store.ts";

/** Why a turn ended before it finished. */
export type InterruptCause =
  | { kind: "restart" }
  /** By a person; `asleep`: by its agent being put to sleep. */
  | { kind: "stopped"; asleep?: true }
  /** Its clock: it took no step for as long as one may (`pipeline/turn-clock.ts`). `after`: how long, "1 hour". */
  | { kind: "silent"; after: string }
  /** `cliEnded`: its agent's coding CLI stopped, and the turn with it. `message` says so. */
  | { kind: "error"; message: string; cliEnded?: true };

export interface ClosedTurn {
  /** The turn's messages, from the question on: every call answered, the assistant's word last. */
  messages: ChatMessage[];
  /**
   * The answer, when the journal already held it: the turn finished and only its settle was lost, so
   * this is delivered rather than reported as an interruption.
   */
  answer?: string;
  /** The calls that returned, described the way the progress line describes them. */
  done: string[];
  /** The calls that were running when the turn was cut off. They may have partly run. */
  cut: string[];
  /** The same calls as they were made — what taking the turn up again reads (`cut-calls.ts`). */
  cutCalls: CutCall[];
  /** The calls asked for but never started. Nothing happened. */
  notStarted: string[];
  /** It did or said something a next turn goes on from. A coding CLI's steps are in no journal: its caller says so. */
  worked: boolean;
  /**
   * Set when the journal has a hole — a write that failed. What it held is not here, so no call is said
   * not to have started, and the report says the list may be short.
   */
  incomplete?: true;
}

/** How the cause reads inside a sentence: "cut off by a restart". */
function phrase(cause: InterruptCause): string {
  switch (cause.kind) {
    case "restart":
      return "a restart";
    case "stopped":
      return "a stop";
    case "silent":
      return `the turn's clock, after ${cause.after} without a step`;
    case "error":
      return "an error";
  }
}

/** How the note on work that may be gone on with ends, by whether any of it was done: what `leftToGoOn` knows it by. */
const GO_ON_FROM = { worked: "What I did so far is above; asked to continue, I pick up from there.", asked: "The request above still stands; asked to continue, I start on it." } as const;

/** The assistant's last word on a turn that did not finish — written into the conversation. */
function closingNote(cause: InterruptCause, worked: boolean): string {
  // The words `/stop` has always left, kept: they are what the next turn reads, and they are right.
  if (cause.kind === "stopped") {
    return "[harness] They stopped me here, before I answered. The request above still stands unless they say otherwise.";
  }
  const why = cause.kind === "error" ? `I could not finish this: ${cause.message}` : `I was interrupted here by ${phrase(cause)}, before I finished`;
  // A cause that ends its own sentence gets no second full stop: "…to continue.. The request above" was written.
  const said = /[.!?]$/.test(why) ? why : `${why}.`;
  return `[harness] ${said} ${worked ? GO_ON_FROM.worked : GO_ON_FROM.asked}`;
}

/** Whether a conversation ends on work that was cut off and may be gone on with. Not on work its person stopped. */
export function leftToGoOn(messages: readonly ChatMessage[]): boolean {
  const last = messages.at(-1);
  const said = last?.role === "assistant" ? messageText(last.content).trimEnd() : "";
  return Object.values(GO_ON_FROM).some((words) => said.endsWith(words));
}

function cutOff(cause: InterruptCause): string {
  return `[interrupted] Cut off by ${phrase(cause)} while it ran. It was not run again, and it may have partly run: check before running it again.`;
}

function neverStarted(cause: InterruptCause): string {
  return `[interrupted] Not started: the turn was cut off by ${phrase(cause)} before this ran. Nothing happened.`;
}

/** The calls a conversation's last round was cut off in by a restart, read back from the results `closeTurn` gave them. */
export function cutByRestart(messages: readonly ChatMessage[]): CutCall[] {
  const round = messages.findLastIndex((message) => message.role === "assistant" && (message.toolCalls?.length ?? 0) > 0);
  const words = cutOff({ kind: "restart" });
  const cut = new Set(messages.slice(round + 1).flatMap((message) => (message.role === "tool" && message.content === words ? [message.toolCallId] : [])));
  return (messages[round]?.toolCalls ?? []).filter((call) => cut.has(call.id)).map((call) => ({ name: call.name, arguments: call.arguments }));
}

/**
 * Close a turn from its journal entries.
 *
 * Synthetic results go right after the real results of the round that asked for them, in the order
 * the model asked — the shape the executor itself produces, so nothing downstream can tell a closed
 * round from a finished one except by reading what the result says.
 */
export function closeTurn(
  entries: readonly JournalEntry[],
  cause: InterruptCause,
  options: {
    now?: number;
    complete?: boolean;
    /** The entries are what a coding CLI's turn was sent and said so far, so its last words are no answer. */
    said?: boolean;
    /** It did something the entries do not hold. */
    worked?: boolean;
  } = {},
): ClosedTurn {
  const now = options.now ?? Date.now();
  const complete = options.complete ?? true;
  // An empty reply with no calls carries nothing, and kept it would sit beside the answer that replaced it.
  const journaled = entries.flatMap((entry) =>
    "message" in entry && !(entry.message.role === "assistant" && !entry.message.toolCalls?.length && !messageText(entry.message.content).trim()) ? [entry.message] : [],
  );
  const started = new Set(entries.flatMap((entry) => ("started" in entry ? entry.started : [])));
  const answered = new Set(journaled.flatMap((message) => (message.role === "tool" && message.toolCallId ? [message.toolCallId] : [])));

  const messages: ChatMessage[] = [];
  const done: string[] = [];
  const cut: string[] = [];
  const cutCalls: CutCall[] = [];
  const notStarted: string[] = [];

  for (let i = 0; i < journaled.length; i += 1) {
    const message = journaled[i]!;
    messages.push(message);
    const calls = message.role === "assistant" ? (message.toolCalls ?? []) : [];
    if (calls.length === 0) continue;
    // The round's own results follow the assistant message; a closed call goes after the last of them.
    while (i + 1 < journaled.length && journaled[i + 1]!.role === "tool") messages.push(journaled[++i]!);
    for (const call of calls) {
      const described = describeToolCall(call.name, call.arguments);
      if (answered.has(call.id)) {
        done.push(described);
        continue;
      }
      // Past a hole, a start that was not recorded may still have happened: cut off, never "nothing happened".
      const running = started.has(call.id) || !complete;
      (running ? cut : notStarted).push(described);
      if (running) cutCalls.push({ name: call.name, arguments: call.arguments });
      messages.push({ role: "tool", toolCallId: call.id, content: running ? cutOff(cause) : neverStarted(cause), timestamp: now });
    }
  }

  const last = messages.at(-1);
  const words = last && last.role === "assistant" && !last.toolCalls?.length ? messageText(last.content).trim() : "";
  const worked = options.worked === true || done.length + cut.length > 0 || words !== "";
  const closed = { messages, done, cut, cutCalls, notStarted, worked, ...(complete ? {} : { incomplete: true as const }) };
  // The answer was written and the turn simply never settled: there is nothing to close.
  if (words && !options.said && cut.length + notStarted.length === 0) return { ...closed, answer: messageText(last!.content) };
  const note = closingNote(cause, worked);
  // Onto the words it ends on, where it does: two messages of the assistant's never sit side by side.
  if (words) messages[messages.length - 1] = { ...last!, content: `${words}

${note}` };
  else messages.push({ role: "assistant", content: note, timestamp: now });
  return closed;
}

/** At most this many calls named per list; the rest are counted. */
const LISTED = 4;

function list(items: readonly string[]): string {
  const shown = items.slice(0, LISTED).map((item) => `\`${item}\``).join(", ");
  return items.length > LISTED ? `${shown} and ${items.length - LISTED} more` : shown;
}

/**
 * How a turn a restart cut off goes on from there, which is what its report ends on. It used to end on one promise
 * whatever came next, "I'll carry on once I'm back": true of a daemon back in minutes, and after a power cut of an
 * hour the last thing its person heard.
 */
export type Onward =
  /** Said as the daemon stops: it cannot know how long it will be down, so it says what each case brings. */
  | { kind: "if-soon"; withinMs: number }
  /** Said at boot of a turn lost moments ago, which is being taken up. */
  | { kind: "now" }
  /** Said at boot of a turn cut off too long ago to take up unasked: its person is asked. */
  | { kind: "asked"; agoMs: number }
  /** Of a turn that was itself taking another up: work is taken up by itself once, and then left to its person. */
  | { kind: "once" }
  /**
   * Of one cut off in a call the gate asks about, named: its person checks what it did, and says whether the rest goes
   * on. Said here and not in a message of its own: the dashboard reads a chat from its turns, and that one had no reader.
   */
  | { kind: "check"; call: string }
  /** Of a turn that is neither: a mission's, which goes on from its page, and at boot a schedule's or one too old to ask about. */
  | { kind: "kept"; agoMs?: number };

/** A stretch of time as a person says it: "20 minutes", "1 hour", "2 days". */
function span(ms: number): string {
  const said = (count: number, unit: string) => `${count} ${unit}${count === 1 ? "" : "s"}`;
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < 60) return said(minutes, "minute");
  const hours = Math.round(minutes / 60);
  return hours < 24 ? said(hours, "hour") : said(Math.round(hours / 24), "day");
}

/** How a report or a question opens: by what cut the turn off, or, once that is a while ago, by how long ago. */
function opening(agoMs: number | undefined): string {
  return agoMs === undefined ? "I was interrupted by a restart" : `I was cut off ${span(agoMs)} ago`;
}

const askToCarryOn = (room: boolean): string => `I have not carried on by myself, since it was a while ago. ${goOnSentence(room)} and I will pick it up.`;

/** What it was at work on, by the words it was asked in. Nothing to quote is work the daemon began (`askedWords`). */
const workingOn = (about: string): string => (about ? `while working on "${about}"` : "while working");

/**
 * What the person is told about a turn a restart cut off — built from the journal, never asked of the
 * model, so it cannot claim work that did not happen. It ends on what happens next (`Onward`), and promises
 * nothing that may not. `about`: what was asked, as `askedWords` has it.
 */
export function interruptionReport(closed: ClosedTurn, about: string, onward: Onward, room: boolean): string {
  const goOn = goOnWords(room);
  const unrecorded = closed.incomplete ? ` Part of what I did could not be recorded, so this may not be all of it. Check before running anything again.` : "";
  const ago = onward.kind === "asked" || onward.kind === "kept" ? onward.agoMs : undefined;
  if (!closed.worked) {
    // Work the daemon began is nobody's message, and there is no answer to it that anybody waits for.
    const said = about
      ? { before: `answer "${about}"`, kept: "Your message is kept", will: "answer it", am: "answering it", have: "answered it" }
      : { before: "begin", kept: "What I was to do is kept", will: "do it", am: "doing it", have: "done it" };
    const next =
      onward.kind === "once"
        ? `${said.kept}: ${goOn} and I will ${said.will}.`
        : onward.kind === "if-soon"
        ? `${said.kept}. If I'm back within ${span(onward.withinMs)} I'll ${said.will} by myself; after that I'll ask you first.`
        : onward.kind === "now"
          ? `${said.kept}, and I'm ${said.am} now. If I don't, ${goOn}.`
          : onward.kind === "asked"
            ? `${said.kept}. I have not ${said.have} by myself, since it was a while ago. ${goOnSentence(room)} and I will.`
            : `${said.kept}.`;
    return `⚠️ ${opening(ago)} before I could ${said.before}.${unrecorded} ${next}`;
  }
  const parts = [`⚠️ ${opening(ago)} ${workingOn(about)}.`];
  if (closed.done.length) parts.push(`Done: ${list(closed.done)}.`);
  if (closed.cut.length) parts.push(`Cut off: ${list(closed.cut)} (${closed.cut.length === 1 ? "it" : "they"} may have partly run).`);
  if (closed.notStarted.length) parts.push(`Not started: ${list(closed.notStarted)}.`);
  if (unrecorded) parts.push(unrecorded.trim());
  parts.push(
    onward.kind === "once"
      ? `Everything I did is kept: ${goOn} and I will pick up from there.`
      : onward.kind === "if-soon"
      ? `Everything I did is kept. If I'm back within ${span(onward.withinMs)} I'll carry on by myself; after that I'll ask you first.`
      : onward.kind === "now"
        ? `Everything I did is kept, and I'm carrying on now. If I don't, ${goOn}.`
        : onward.kind === "asked"
          ? `Everything I did is kept. ${askToCarryOn(room)}`
          : onward.kind === "check"
            ? `Everything I did is kept. I ask before \`${onward.call}\`, so I leave it to you: check what it did, then ${goOn} if it should go on.`
            : "Everything I did is kept.",
  );
  return parts.join(" ");
}

/**
 * What a chat is asked at boot about a turn the last process's shutdown stopped longer ago than a turn is taken up
 * unasked. Its person was told what it had done as it stopped, so this says only what, how long ago, and how to go on.
 */
export function resumeQuestion(about: string, agoMs: number, room: boolean): string {
  return `${opening(agoMs)} ${workingOn(about)}. ${askToCarryOn(room)}`;
}

/** What that question's message reads once its Continue was pressed: taken up now, or already taken up before. */
export function resumeSettled(about: string, now: boolean): string {
  return `I was cut off ${workingOn(about)}. ${now ? "Carrying on now, as asked." : "I have carried on with it already."}`;
}

/**
 * What a turn that ended early said of its end: the last paragraph of its reply (`pipeline/turn-endings.ts`). What its
 * coding CLI had said may stand above it on the record, and is in the chat as messages of its own.
 */
export const lineOf = (turn: { reply: string }): string => turn.reply.slice(turn.reply.lastIndexOf("\n\n") + 1).trim();

/** The sentence added to an error reply when the turn had done work worth keeping. */
export function keptSentence(closed: Pick<ClosedTurn, "worked">, room: boolean): string | null {
  return closed.worked ? `What I did so far is kept: ${goOnWords(room)} and I will pick up from there.` : null;
}

/** Under a turn its clock or its CLI's end cut off (`pipeline/cut-short.ts`): it is taken up now, by itself. */
export function carryingOnSentence(closed: Pick<ClosedTurn, "worked">, room: boolean): string {
  return `${closed.worked ? "What I did so far is kept, and I'm carrying on now." : "I'm starting on it again now."} If I don't, ${goOnWords(room)}.`;
}

/** Under the same, once it has been taken up by itself already: how its person goes on with it. */
export function sayContinueSentence(closed: Pick<ClosedTurn, "worked">, room: boolean): string {
  return keptSentence(closed, room) ?? `${goOnSentence(room)} and I will start on it again.`;
}

/**
 * What a turn its provider ended promises its person, last in its reply — `pipeline/provider-resume.ts`. Only said:
 * that a turn promised it is a mark on its record (`FinishTurn.retryPromised`), so these words are free to change.
 */
const retryPromise = (room: boolean): string => `I'll try again in a few minutes, or ${goOnWords(room)}.`;

/** The same, for a turn held until the limit it was refused for ends, which what it was told says. */
const heldPromise = (room: boolean): string => `I'll go on by myself once that limit ends, or ${goOnWords(room)}.`;

/**
 * The words that promise was made in before a turn's record carried the mark, and the only trace of one made then.
 * Never reworded, whatever `retryPromise` says: a turn that failed under them minutes before the update that
 * brought the mark is found by them at that update's own restart, and by nothing else. The next minor deletes this
 * and its reader: a promise is kept within the few minutes its timer waits, so none made then is still owed.
 */
const RETRY_PROMISE_BEFORE_THE_MARK = `I'll try again in a few minutes, or say "continue".`;

/** The same, for a turn its provider ended that will be tried again by itself — `pipeline/provider-resume.ts`. */
export function retrySentence(closed: Pick<ClosedTurn, "worked">, held: boolean, room: boolean): string {
  const promise = (held ? heldPromise : retryPromise)(room);
  return closed.worked ? `What I did so far is kept, and ${promise}` : promise;
}

/**
 * Whether a turn's stored reply made that promise in the words it had before the record carried a mark. Read at boot,
 * for a turn the mark does not find: the timer that kept the promise lived in the process a restart ended.
 */
export function promisedRetryBeforeTheMark(reply: string): boolean {
  return reply.endsWith(RETRY_PROMISE_BEFORE_THE_MARK);
}
