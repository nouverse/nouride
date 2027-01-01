/**
 * The messages of a conversation, each as what can be done with it: copied, pinned, made a topic. Pure.
 *
 * Its words are what is drawn of it. Its id is the one the daemon finds it by: a person's message has its own, an
 * agent's answer has its turn's (`web/control/said-here.ts` in the engine).
 */

import type { ChatTurn, QuotedMessage, RoomMessage, TurnStep } from "@nouride/wire";
import type { Entry } from "./interleave";
import { plainLine } from "./markdown/plain";
import { splitThinking } from "./steps";
import { saidAsDrawn, wordsOf } from "./turn-display";

export interface SaidMessage {
  /** None for one the daemon kept no id of: it is copied, and nothing else. */
  id?: string;
  from: "agent" | "person";
  /** The agent that said it. */
  agentId?: string;
  /** The person who said it, by the name the daemon kept. */
  name?: string;
  /** Empty for files alone. */
  text: string;
  /** What was sent with it, by name. */
  files: string[];
}

/** Who said it, as the page calls them. */
export const whoSaid = ({ agentId, name }: SaidMessage, nameOf: (agentId: string) => string): string => (agentId ? nameOf(agentId) : (name ?? "Someone"));

/** What it is called by: its words, and with none its files' names, as the daemon calls it. */
export const callOf = ({ text, files }: SaidMessage): string => text || files.join(", ");

/** The line under a table's head, or a rule across the page. */
const RULE = /^(?=[^-\n]*-)(?=[^|\n]*\||[^-\n]*-{3})[ \t|:-]+\r?$/;
/** A row written with its outer bars, read so where the cut took the head it stood under. */
const ROW = /^[\s>]*\|.*\|\s*$/;

/** The text without its tables' rules and bars. Any other bar is a command's or a sum's, and stays. */
function withoutTables(text: string): string {
  const lines = text.split("\n");
  let table = false;
  return lines
    .map((line, at) => {
      const under = lines[at + 1] ?? "";
      table = line.includes("|") && (table || (under.includes("|") && RULE.test(under)));
      if (RULE.test(line)) return " ";
      return table || ROW.test(line) ? line.replaceAll("|", " ") : line;
    })
    .join("\n");
}

/** A message on one line, without the marks of its Markdown. */
export const preview = (text: string): string => plainLine(withoutTables(text));

/** A message that another one answers, with the id the daemon finds it by. */
export type Answered = QuotedMessage & { id: string };

/** One line of it is drawn. The agent reads it whole: the daemon finds it by its id. */
const ANSWERED_MAX = 300;

/** A message as the one that answers it holds it. None for one the daemon kept no id of. */
export function answeredAs(said: SaidMessage): Answered | null {
  const { id, agentId, name } = said;
  if (!id) return null;
  return { id, ...(agentId ? { agentId } : name ? { name } : {}), text: callOf(said).slice(0, ANSWERED_MAX) };
}

const orEmpty = (text: string): string => (text.trim() ? text : "");
const by = (name: string | undefined): { name?: string } => (name?.trim() ? { name: name.trim() } : {});

/** A person's line of a room or a group, whoever answered it. */
export const saidInRoom = ({ id, senderName, text, attachments = [] }: RoomMessage): SaidMessage => ({ id, from: "person", ...by(senderName), text: orEmpty(text), files: attachments.map((file) => file.name) });

const filesOf = (turn: ChatTurn, direction: "in" | "out"): string[] => (turn.attachments ?? []).filter((file) => file.direction === direction).map((file) => file.name);

/** What a turn was asked, where a person asked it. */
export function askedIn(turn: ChatTurn): SaidMessage | null {
  if (turn.system) return null;
  return { ...(turn.messageId ? { id: turn.messageId } : {}), from: "person", ...by(turn.senderName), text: orEmpty(wordsOf(turn)), files: filesOf(turn, "in") };
}

/** What a person said while a turn worked. */
export const saidAtWork = (step: TurnStep): SaidMessage => ({ ...(step.messageId ? { id: step.messageId } : {}), from: "person", text: orEmpty(saidAsDrawn(step).text), files: [] });

/** What a finished turn answered: its words, the files it sent, or why there is no answer. None for one stopped before any of them. */
export function answerIn(turn: ChatTurn): SaidMessage | null {
  const files = filesOf(turn, "out");
  const words = orEmpty(turn.question?.text ?? splitThinking(turn.reply ?? "").content);
  const text = words || (turn.status === "failed" && files.length === 0 ? (turn.error ?? "") : "");
  return text || files.length > 0 ? { id: turn.id, from: "agent", agentId: turn.agentId, text, files } : null;
}

/**
 * The messages one turn is on screen, in the order they are drawn. `asks`: its question is drawn with it, and so is what
 * was said while it worked; in a room both are lines of the room's own.
 */
export function saidInTurn(turn: ChatTurn, { asks, over }: { asks: boolean; over: boolean }): SaidMessage[] {
  const asked = asks ? [askedIn(turn), ...turn.steps.filter((step) => step.kind === "steer").map(saidAtWork)] : [];
  return [...asked, over ? answerIn(turn) : null].filter((said) => said !== null);
}

/** The id of the newest message of a conversation: what its entries say, each oldest first, read from the end. */
export function lastSaid<T>(entries: readonly T[], saidIn: (entry: T) => SaidMessage[]): string | undefined {
  for (let at = entries.length - 1; at >= 0; at -= 1) {
    const last = saidIn(entries[at]!).at(-1);
    if (last) return last.id;
  }
  return undefined;
}

/** What one entry of the Chats page's stream says (`interleave.ts`). */
export function saidInEntry(entry: Entry, asks: (turn: ChatTurn) => boolean): SaidMessage[] {
  if (entry.kind === "event") return [];
  if (entry.kind === "message") return [saidInRoom(entry.message)];
  return saidInTurn(entry.turn, { asks: asks(entry.turn), over: entry.kind === "turn" });
}
