/**
 * What was said in a conversation of the dashboard's own under an id, as the chat draws it: a person's message by the
 * id its send was answered with, an agent's answer by its turn's. A pin keeps the words and a reply quotes them, and
 * the page names either by the id alone. Read here, nobody puts words in another's mouth, and an id from another
 * conversation is an id of nothing.
 */

import type { RoomPin } from "@nouride/wire";
import { SYSTEM_SENDER } from "@/modules/pipeline/deps.ts";
import { FILES_ALONE } from "@/modules/turns/columns.ts";
import type { TurnRecord } from "@/modules/turns/turns.store.ts";
import { writtenBy } from "./senders.ts";
import type { ControlDeps } from "./types.ts";

/** Sent with no words, it is called by its files' names: what says which picture is meant. */
const wordsOf = (text: string, files: readonly { name: string }[] = []): string => text.trim() || files.map((file) => file.name).join(", ");

/** The files that came with a turn's question, or went with its answer. */
export const filesOn = (turn: Pick<TurnRecord, "attachments">, direction: "in" | "out") => (turn.attachments ?? []).filter((file) => file.direction === direction);

/** A turn's question as its person wrote it: for files sent alone, the prompt is the daemon's. */
export const askedIn = (turn: Pick<TurnRecord, "prompt" | "attachments">): string => (turn.prompt === FILES_ALONE && filesOn(turn, "in").length > 0 ? "" : turn.prompt);

const orNothing = (said: RoomPin): RoomPin | null => (said.text ? said : null);

/** In a room, which its agents share: a person's message is the room's own line, whoever answered it. */
export function saidInRoom(deps: ControlDeps, room: { gatewayId: string; chatId: string }, id: string): RoomPin | null {
  const message = deps.roomMessages?.find(room.gatewayId, room.chatId, id);
  if (message) return orNothing({ id, ...(message.senderName ? { name: message.senderName } : {}), text: wordsOf(message.text, message.attachments), at: message.at });
  const turn = deps.turns?.get(id);
  return turn?.gatewayId === room.gatewayId && turn.chatId === room.chatId ? answerOf(turn) : null;
}

/** In a chat with one agent: a turn's question, a message read while a turn worked, or an answer. */
export function saidInChat(deps: ControlDeps, sessionId: string, id: string): RoomPin | null {
  const answer = deps.turns?.get(id);
  if (answer) return answer.sessionId === sessionId ? answerOf(answer) : null;
  for (const turn of deps.turns?.forSession(sessionId) ?? []) {
    if (turn.messageId === id && turn.senderId !== SYSTEM_SENDER) {
      const name = turn.senderId ? writtenBy(deps, turn.gatewayId, turn.senderId) : undefined;
      return orNothing({ id, ...(name ? { name } : {}), text: wordsOf(askedIn(turn), filesOn(turn, "in")), at: turn.startedAt });
    }
    // The step does not say who sent it, so neither does this.
    const read = turn.steps.find((step) => step.messageId === id);
    if (read) return orNothing({ id, text: read.text.trim(), at: read.at });
  }
  return null;
}

/** The question it asked, or its reply without the reasoning a provider put in it; else the files it sent, or why there is no answer. */
function answerOf(turn: TurnRecord): RoomPin | null {
  const reply = turn.question?.text ?? turn.reply.replace(/<think>[\s\S]*?(?:<\/think>|$)/gi, "");
  const text = wordsOf(reply, filesOn(turn, "out")) || turn.error || "";
  return orNothing({ id: turn.id, agentId: turn.agentId, text, at: turn.endedAt ?? turn.startedAt });
}
