/**
 * The messages sent that their conversation does not show yet. Each is drawn as it was sent from the moment it is, until
 * the daemon has it on record: as a turn's question, among what was said to an agent while it worked, or in a room as
 * one of its messages.
 *
 * Every one of them, whatever the agent is doing. There was one place, for the last one sent and only while the agent
 * was free: a picture that waited behind a turn went off the page with the next message, or took that one's words, and
 * a second message sent before the page had seen the first one's turn was drawn twice, then said to have no agent.
 *
 * Those sent from here are known from the press on, and the daemon says what else waits (`RunningHere.waiting`): what
 * was sent from another tab, or from this one before the reader went to another page and came back.
 */

import { useCallback, useRef, useState } from "react";
import type { ChatTurn, QuotedMessage, RoomMessage, WaitingMessage } from "@nouride/wire";
import { filesWords } from "@/commons/lib/turn-display";

/**
 * How long a message the daemon took waits with nothing at work here before the page says something.
 *
 * A dispatch that produces no turn is possible — a message the router dropped, an agent paused in the
 * moment between the check and the queue — and the failure mode without this is a spinner that never
 * resolves, which is the exact thing the daemon's own timeout rule exists to avoid.
 */
const START_GRACE_MS = 30_000;

export interface PendingMessage {
  /** Its own from the moment it is sent, by which its send's answer finds it, whatever was sent since. One sent from elsewhere goes by its id. */
  key: number | string;
  /** As typed; as the daemon kept it once it has, a credential in it a handle. Files alone say how many they are. */
  text: string;
  /** How many files go with its words. */
  files?: number;
  /** The message it answers. */
  answers: QuotedMessage | null;
  /**
   * What its send was answered with: its turn, or in a room its record, is known by it. Matched by the words it was
   * not, once a credential in them was kept as a handle: the typed words stayed on screen, and the page then said no
   * agent had started on a message an agent was answering.
   */
  id?: string;
}

type Recorded = Pick<ChatTurn, "messageId" | "steps">;

/** Where a message may be on record: a room's own messages, or a conversation's turns. */
export interface OnRecord {
  messages?: readonly Pick<RoomMessage, "id">[];
  /** The turns of the history. */
  turns?: readonly Recorded[];
  /** Those drawn from the live read, which keep every step they were ever read with. */
  live?: readonly Recorded[];
  /** What no turn has taken yet, in the daemon's words. */
  waiting?: readonly WaitingMessage[];
  /** What it folded into a later message (`RunningHere.foldedInto`). */
  foldedInto?: Readonly<Record<string, string>>;
}

/** Answered on its own beside whatever else waits, and never read into a turn. */
const isCommand = (one: PendingMessage): boolean => one.text.startsWith("/");

const readInto = (turns: readonly Recorded[], id: string): boolean => turns.some((turn) => turn.steps.some((step) => step.messageId === id));

/** What is drawn of a message before its files can be: how many go with its words, or stand for them. */
export const wordsAndFiles = (text: string, files: number): Pick<PendingMessage, "text" | "files"> => (text ? { text, ...(files > 0 ? { files } : {}) } : { text: filesWords(files) });

const asSent = ({ id, text, files = 0, quoted }: WaitingMessage): PendingMessage => ({ key: id, id, ...wordsAndFiles(text, files), answers: quoted?.[0] ?? null });

/**
 * What of `sent` is not on record for good, and what is to be drawn as sent.
 *
 * A message is a turn's for good once that turn asks it, or once the history has it among what was said in one. Said
 * into a turn still at work it is that turn's until it ends: one that ends without having read it gives it back, and it
 * is asked next. Let go of as soon as a turn at work had it, it was off the page until then. The daemon's word does not
 * cover all of that time: a message waits no more from the moment a turn takes it, and is on its record a moment later.
 *
 * A burst with a file in it becomes one turn, known by its last message (`mergeEnvelopes` in the engine), and messages
 * that wait are taken in the order they were sent: with the turn of a later one begun, those before it are in that turn
 * or had one of their own. A command says nothing of those before it, but for one the daemon says went along with it.
 */
function stillPending(sent: readonly PendingMessage[], { messages = [], turns = [], live = [], waiting = [], foldedInto = {} }: OnRecord): { kept: readonly PendingMessage[]; drawn: readonly PendingMessage[] } {
  const asked = (id: string) => [...turns, ...live].some((turn) => turn.messageId === id);
  const recorded = (id: string) => asked(id) || asked(foldedInto[id] ?? id) || readInto(turns, id) || messages.some((message) => message.id === id);
  const begun = sent.map((one) => one.id !== undefined && asked(one.id) && !isCommand(one)).lastIndexOf(true);
  const left = sent.filter((one, at) => one.id === undefined || !(recorded(one.id) || (at < begun && !isCommand(one))));
  // One of this page's own whose send is not answered yet has no id to be known by.
  const ours = ({ id, text }: PendingMessage) => left.some((one) => (one.id === undefined ? one.text === text : one.id === id));
  const others = waiting.map(asSent).filter((one) => !recorded(one.id!) && !ours(one));
  return { kept: left.length === sent.length ? sent : left, drawn: [...others, ...left].filter((one) => one.id === undefined || !readInto(live, one.id)) };
}

const NONE: readonly PendingMessage[] = [];

export interface PendingMessages {
  /** In the order they were sent. */
  pending: readonly PendingMessage[];
  /** The same, for a poll, which closes over the render it was started in. */
  now: { readonly current: readonly PendingMessage[] };
  add: (message: Omit<PendingMessage, "key">) => PendingMessage;
  /** The daemon has it, under this id and in these words; none where it was files alone. */
  taken: (message: PendingMessage, id: string, text: string | undefined) => void;
  /** One that was refused; all of them where the conversation is another. */
  drop: (message?: PendingMessage) => void;
  /**
   * Asked at every poll: whether what the daemon took has waited its grace out, and is let go of here. The wait is for
   * nothing being at work: a message stands behind a turn for as long as it takes, and a side question is answered by
   * no turn the page can see.
   */
  waitedOut: (atWork: boolean) => boolean;
}

export function usePendingMessages(record: OnRecord): PendingMessages {
  const [sent, setSent] = useState(NONE);
  const { kept, drawn: pending } = stillPending(sent, record);
  // On record once, it is gone for good: between two reads the turn that asks it may be in neither.
  if (kept !== sent) setSent(kept);
  const now = useRef(pending);
  now.current = pending;
  const lastKey = useRef(0);
  /** Since when nothing has been at work on what the daemon took: from the poll that first found so. */
  const quietSince = useRef<number | null>(null);

  const add = useCallback((message: Omit<PendingMessage, "key">): PendingMessage => {
    lastKey.current += 1;
    const added = { ...message, key: lastKey.current };
    quietSince.current = null;
    setSent((was) => [...was, added]);
    // Told to a poll answered before the next draw too: with nothing to wait for, the one after it is seconds away.
    now.current = [...now.current, added];
    return added;
  }, []);
  const taken = useCallback((message: PendingMessage, id: string, text: string | undefined) => {
    setSent((was) => was.map((one) => (one.key === message.key ? { ...one, id, text: text || one.text } : one)));
  }, []);
  const drop = useCallback((message?: PendingMessage) => setSent((was) => (message ? was.filter((one) => one.key !== message.key) : NONE)), []);
  const waitedOut = useCallback((atWork: boolean): boolean => {
    if (atWork || now.current.every((one) => one.id === undefined)) quietSince.current = null;
    else quietSince.current ??= Date.now();
    if (quietSince.current === null || Date.now() - quietSince.current <= START_GRACE_MS) return false;
    quietSince.current = null;
    setSent((was) => was.filter((one) => one.id === undefined));
    return true;
  }, []);
  return { pending, now, add, taken, drop, waitedOut };
}
