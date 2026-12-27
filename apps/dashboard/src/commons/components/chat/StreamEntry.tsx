/**
 * One entry of a conversation's stream, drawn as what it is (`interleave.ts`): what somebody typed, something that
 * happened to the room, a turn at work, or a turn that ended. The conversation draws the lines between them.
 */

import type { ChatTurn } from "@nouride/wire";
import type { Entry } from "@/commons/lib/interleave";
import { eventWords } from "@/commons/lib/event-words";
import { sentWith } from "@/commons/lib/group-stream";
import { saidInRoom } from "@/commons/lib/said";
import { MessageFrame } from "./MessageRow";
import { RoomLine } from "./PersonMessage";
import { EventPill } from "./EventPill";
import { missionCardOf } from "./mission-cards";
import { MissionNotice } from "./MissionNotice";
import { LiveTurnView, TurnView, UserBubble } from "./Turn";

/** What every entry of one conversation is drawn with. */
export interface StreamContext {
  /** A private chat on a chat app, or a connected app's, read here: a message is its writer's, by name. */
  elsewhere: boolean;
  transcriptId: string;
  viewer: string | undefined;
  nameOf: (agentId: string) => string;
  /** Whether a turn draws its own question: not in a room, where the question is a message of its own. */
  prompted: (turn: ChatTurn) => boolean;
  /** The events whose mission's card still says how that mission stands (`mission-cards.ts`). */
  cardsInForce: ReadonlySet<string>;
  onStop: (agentId: string) => void;
  onRevealing: Parameters<typeof LiveTurnView>[0]["onRevealing"];
}

interface StreamEntryProps {
  entry: Entry;
  motion: string;
  at: StreamContext;
  /** Where the unread part begins, which is a turn's to draw: over what its agent said (`Turn.tsx`). */
  unread?: number | undefined;
  onChoose?: ((choice: string) => void) | undefined;
}

export function StreamEntry({ entry, motion, at, unread, onChoose }: StreamEntryProps) {
  if (entry.kind === "message") {
    /*
      What somebody typed, once, whether or not it was answered. In a room this is
      the only place a message comes from — a turn draws its reply and nothing else,
      so a message two agents answered is one bubble and a message nobody answered
      is still a bubble.
    */
    if (at.elsewhere) return <RoomLine message={entry.message} motion={motion} />;
    return (
      <MessageFrame said={saidInRoom(entry.message)}>
        <UserBubble text={entry.message.text} quoted={entry.message.quoted} attachments={sentWith(entry.message)} motion={motion} />
      </MessageFrame>
    );
  }
  if (entry.kind === "event") {
    // What a mission told this chat is its agent's to say, as a card that opens its page; every other event is nobody's message.
    const told = missionCardOf(entry.event);
    if (told) return <MissionNotice {...told} agentId={entry.event.agentId} inForce={at.cardsInForce.has(entry.event.id)} motion={motion} />;
    return <EventPill event={entry.event} words={eventWords(entry.event, { viewer: at.viewer, nameOf: at.nameOf })} motion={motion} />;
  }
  const asker = at.elsewhere ? (entry.turn.senderName ?? "") : undefined;
  if (entry.kind === "live") {
    return <LiveTurnView turn={entry.turn} sessionId={at.transcriptId} showPrompt={at.prompted(entry.turn)} asker={asker} unread={unread} onStop={at.onStop} onRevealing={at.onRevealing} motion={motion} />;
  }
  // In a room the question is a message of its own, above. Its choices are the conversation's to offer (`onChoose`).
  return <TurnView turn={entry.turn} sessionId={at.transcriptId} showPrompt={at.prompted(entry.turn)} asker={asker} unread={unread} motion={motion} onChoose={onChoose} />;
}
