/**
 * One entry of a conversation's stream, drawn as what it is (`interleave.ts`): what somebody typed, something that
 * happened to the room, a turn at work, or a turn that ended. The conversation draws the lines between them.
 */

import type { ChatTurn } from "@nouride/wire";
import type { Entry } from "@/commons/lib/interleave";
import { eventWords } from "@/commons/lib/event-words";
import { PersonMessage } from "./PersonMessage";
import { EventPill } from "./EventPill";
import { LiveTurnView, TurnView, UserBubble } from "./Turn";

/** What every entry of one conversation is drawn with. */
export interface StreamContext {
  /** A private chat on a chat app, read here: a message is its person's, by name. */
  elsewhere: string | undefined;
  transcriptId: string;
  viewer: string | undefined;
  nameOf: (agentId: string) => string;
  /** Whether a turn draws its own question: not in a room, where the question is a message of its own. */
  prompted: (turn: ChatTurn) => boolean;
  onStop: (agentId: string) => void;
  onRevealing: Parameters<typeof LiveTurnView>[0]["onRevealing"];
}

export function StreamEntry({ entry, motion, at, onChoose }: { entry: Entry; motion: string; at: StreamContext; onChoose?: ((choice: string) => void) | undefined }) {
  if (entry.kind === "message") {
    /*
      What somebody typed, once, whether or not it was answered. In a room this is
      the only place a message comes from — a turn draws its reply and nothing else,
      so a message two agents answered is one bubble and a message nobody answered
      is still a bubble.
    */
    return at.elsewhere ? <PersonMessage name={entry.message.senderName} text={entry.message.text} motion={motion} /> : <UserBubble text={entry.message.text} sessionId={at.transcriptId} motion={motion} />;
  }
  if (entry.kind === "event") return <EventPill event={entry.event} words={eventWords(entry.event, { viewer: at.viewer, nameOf: at.nameOf })} motion={motion} />;
  const asker = at.elsewhere ? (entry.turn.senderName ?? "") : undefined;
  if (entry.kind === "live") {
    return <LiveTurnView turn={entry.turn} sessionId={at.transcriptId} showPrompt={at.prompted(entry.turn)} asker={asker} onStop={at.onStop} onRevealing={at.onRevealing} motion={motion} />;
  }
  // In a room the question is a message of its own, above. Its choices are the conversation's to offer (`onChoose`).
  return <TurnView turn={entry.turn} sessionId={at.transcriptId} showPrompt={at.prompted(entry.turn)} asker={asker} motion={motion} onChoose={onChoose} />;
}
