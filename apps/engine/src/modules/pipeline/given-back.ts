/**
 * What a turn was sent and never read, back in the chat's queue as its agent's next question, in its place by when it
 * came.
 *
 * It went in last, so what had waited there and was sent after it, a picture or a message past what one turn reads, was
 * answered before it.
 */

import type { MessageEnvelope } from "@nouride/shared";
import { mergeEnvelopes } from "./messages.ts";

/** The queue the chats' messages wait in, as far as this goes into it. */
export interface WaitingLine {
  find: (match: (waiting: MessageEnvelope) => boolean) => MessageEnvelope | undefined;
  /** Puts one in ahead of the first that `after` says came after it, or last. */
  put: (envelope: MessageEnvelope, after: (waiting: MessageEnvelope) => boolean) => void;
}

/** The daemon's own word for when it came, where it has one: a platform's may be to the second. */
const cameAt = ({ receivedAt, timestamp }: MessageEnvelope): number => receivedAt ?? timestamp;
const cameAfter = (one: MessageEnvelope, other: MessageEnvelope): boolean => cameAt(one) > cameAt(other);

/** `unread`, all of one chat and one agent's, in the order they came. */
export function giveBack([first, ...later]: readonly MessageEnvelope[], line: WaitingLine): void {
  if (!first) return;
  const put = (one: MessageEnvelope): void => line.put(one, (waiting) => cameAfter(waiting, one));
  let together = first;
  for (const next of later) {
    // One message together, as a burst is, but not around one that waits: "what is in it?" was then read with the words
    // from before the picture, ahead of the picture.
    const between = line.find((one) => one.gatewayId === next.gatewayId && one.chatId === next.chatId && cameAfter(one, together) && cameAfter(next, one));
    if (between) put(together);
    together = between ? next : mergeEnvelopes(together, next);
  }
  put(together);
}
