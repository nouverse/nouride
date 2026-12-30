/**
 * The messages of a chat not begun, while its first one is on its way. That one opens the conversation, so one sent
 * before it is answered waits, and goes to the conversation the answer names: sent at once, each opened its own.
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

/** One message's place among them. */
export interface InTurn {
  /** The conversation the ones before it opened; none where every one of them was refused. */
  before: Promise<string | undefined>;
  /** What `before` came to: the conversation this one was sent to. */
  into?: string | undefined;
  one: OnItsWay;
  /** This one and those around it, in the order they were sent, without the refused. */
  sent: readonly OnItsWay[];
  /** `here`: its page is still on screen, and goes to the conversation from here. */
  taken: (sessionId: string, id: string, text: string | undefined, here: boolean) => void;
  refused: (error: Error) => void;
}

/** By the chat they were typed in, until one of them has opened its conversation and the page has gone there. */
const beginning = new Map<string, { last: Promise<string | undefined>; sent: OnItsWay[]; open?: true }>();

/** A chat's page is left: what is sent from a new one after this begins a conversation of its own. */
export function leftBeginning(chat: string | undefined): void {
  if (chat !== undefined && beginning.get(chat)?.open) beginning.delete(chat);
}

export function joinBeginning(chat: string, message: Omit<PendingMessage, "key">): InTurn {
  const chain = beginning.get(chat) ?? { last: Promise.resolve(undefined), sent: [] };
  beginning.set(chat, chain);
  const over = () => void (beginning.get(chat) === chain && beginning.delete(chat));
  const before = chain.last;
  let opened!: (sessionId: string | undefined) => void;
  chain.last = new Promise((done) => (opened = done));
  let came!: (error: Error | null) => void;
  const one: OnItsWay = { message, came: new Promise((done) => (came = done)) };
  chain.sent.push(one);
  return {
    before,
    one,
    sent: chain.sent,
    taken: (sessionId, id, text, here) => {
      one.message = { ...one.message, id, text: text || one.message.text };
      came(null);
      opened(sessionId);
      // One sent before the page has moved is for this conversation too, not the start of another.
      if (here) chain.open = true;
      else over();
    },
    refused: (error) => {
      chain.sent.splice(chain.sent.indexOf(one), 1);
      came(error);
      void before.then(opened);
      if (chain.sent.length === 0) over();
    },
  };
}
