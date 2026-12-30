/**
 * A chat as it is opened here, each time anew. One not begun goes by the same name however often it is opened (`boxOf`),
 * so what comes of a message is told by the visit it was sent from: by the name, an answer that came late took the new
 * chat opened since, with the words typed in it, to the conversation before.
 *
 * The messages of one not begun are in line on its visit while the first is on its way. That one opens the
 * conversation, so one sent before it is answered waits, and goes to the conversation the answer names: sent at once,
 * each opened its own.
 */

import type { PendingMessage } from "@/commons/hooks/use-pending-messages";

/** A message as the page a new conversation opens on draws it, until the daemon has it on record. */
export interface OnItsWay {
  message: Omit<PendingMessage, "key">;
  /** What came of it: nothing once the daemon has it, or why it was refused. */
  came: Promise<Error | null>;
  /** Whether a page that draws it is still on screen, said by that page. */
  shown?: () => boolean;
}

/** A chat from its being drawn until another one is, or its page is left. */
export interface Visit {
  readonly chat: string | undefined;
  /** It is a conversation or a room already, which has its name to itself. */
  readonly begun: boolean;
  /** The conversation the messages sent from it so far open: what the next one waits for. */
  opens: Promise<string | undefined>;
  /** Those messages in the order they were sent, without the refused. */
  sent: OnItsWay[];
}

/** One message's place among them. */
export interface InTurn {
  /** The conversation the ones before it opened; none where every one of them was refused. */
  before: Promise<string | undefined>;
  /** What `before` came to: the conversation this one was sent to. */
  into?: string | undefined;
  one: OnItsWay;
  /** This one and those around it, in the order they were sent, without the refused. */
  sent: readonly OnItsWay[];
  taken: (sessionId: string, id: string, text: string | undefined) => void;
  refused: (error: Error) => void;
}

export const visitOf = (chat: string | undefined, begun: boolean): Visit => ({ chat, begun, opens: Promise.resolve(undefined), sent: [] });

/** Whether two visits are of one chat: left and opened again, one begun is the same, and one not begun is another. */
export const sameChat = (a: Visit, b: Visit): boolean => a === b || (a.begun && a.chat === b.chat);

/** The last visit of each chat not begun, by its name. */
const newest = new Map<string, Visit>();

/** It is on screen now. */
export function visited(visit: Visit): void {
  if (!visit.begun && visit.chat !== undefined) newest.set(visit.chat, visit);
}

/** The new chat opened since this one under the same name, if one was: what is in its box by now is that one's. */
export function openedSince(visit: Visit): Visit | undefined {
  const last = visit.chat === undefined ? undefined : newest.get(visit.chat);
  return last === visit ? undefined : last;
}

export function joinBeginning(visit: Visit, message: Omit<PendingMessage, "key">): InTurn {
  const before = visit.opens;
  let opened!: (sessionId: string | undefined) => void;
  visit.opens = new Promise((done) => (opened = done));
  let came!: (error: Error | null) => void;
  const one: OnItsWay = { message, came: new Promise((done) => (came = done)) };
  visit.sent.push(one);
  return {
    before,
    one,
    sent: visit.sent,
    taken: (sessionId, id, text) => {
      one.message = { ...one.message, id, text: text || one.message.text };
      came(null);
      opened(sessionId);
    },
    refused: (error) => {
      visit.sent.splice(visit.sent.indexOf(one), 1);
      came(error);
      void before.then(opened);
    },
  };
}
