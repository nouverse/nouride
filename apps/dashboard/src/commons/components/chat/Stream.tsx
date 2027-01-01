/**
 * What a conversation holds, oldest first: what was said before turns were kept, then its turns, its room's messages
 * and what happened to it in one stream, with the lines between them, and the message just sent.
 */

import { Fragment } from "react";
import type { Conversation } from "@/commons/hooks/use-conversation";
import { ENTER, type Moving } from "@/commons/hooks/use-motion-list";
import type { Entry } from "@/commons/lib/interleave";
import type { MessageActs } from "@/commons/lib/message-acts";
import { lastSaid, saidInEntry } from "@/commons/lib/said";
import type { Unread } from "@/commons/lib/unread-line";
import { DayLine } from "./DayLine";
import { Messages } from "./Messages";
import { StreamEntry, type StreamContext } from "./StreamEntry";
import { EarlierMessage, UserBubble } from "./Turn";

interface StreamProps extends Pick<Conversation, "earlier" | "pending"> {
  /** In the order they are drawn (`interleave.ts`): a pill that says a message was dropped is between the two around it. */
  entries: Moving<Entry>[];
  /** The first of them that is drawn: its end alone as a conversation opens (`use-end-first.ts`), and then all. */
  from: number;
  days: (string | null)[];
  unread: Unread | null;
  at: StreamContext;
  /** Sends a choice pressed under a question, where a message may be written. */
  onChoose?: ((choice: string) => void) | undefined;
  /** Puts a message over the box to be answered, where one may be written. */
  onReply: MessageActs["reply"];
}

export function Stream({ earlier, pending, entries, from, days, unread, at, onChoose, onReply }: StreamProps) {
  const last = lastSaid(entries, ({ item }) => saidInEntry(item, at.prompted));
  return (
    <Messages last={last} onReply={onReply}>
      {(from > 0 ? [] : earlier).map((message, index) => (
        <EarlierMessage key={`earlier-${index}`} message={message} isLast={last === undefined && index === earlier.length - 1} />
      ))}
      {entries.map(({ key, item, motion }, index) =>
        index < from ? null : (
          <Fragment key={key}>
            {days[index] ? <DayLine label={days[index]} /> : null}
            <StreamEntry
              entry={item}
              motion={motion}
              at={at}
              unread={unread?.index === index ? unread.count : undefined}
              // Its question's choices, pressable while it is the newest thing in the conversation: a turn at work is
              // drawn after it, and so is a message sent and not yet answered.
              onChoose={item.kind === "turn" && item.turn.question && index === entries.length - 1 && pending.length === 0 ? onChoose : undefined}
            />
          </Fragment>
        ),
      )}
      {/* Sent, and not on the daemon's record yet: each enters as it is sent. */}
      {pending.map((message) => (
        <UserBubble key={`sent-${message.key}`} text={message.text} quoted={message.answers ? [message.answers] : undefined} awaited={message.files} motion={ENTER} />
      ))}
    </Messages>
  );
}
