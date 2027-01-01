/**
 * The command a message is, where a message can be one.
 *
 * A command acts as whoever typed it: on the agent, on the approvals waiting in the chat, on the daemon. So an edit is
 * words, however it reads now (`edits.ts`), and so is all that an app sends. An app that may ask an agent is not its
 * person at the keyboard: as a command, its `/approve` would answer the very question put to that person. And so is a
 * forward: somebody else wrote it, and it is passed on to be read, not to clear the conversation it is asked about in.
 */

import { isAppChat, type MessageEnvelope } from "@nouride/shared";
import { parseCommand } from "@/modules/hooks/registry.ts";
import { isEdit } from "./edit-rules.ts";
import { ownWords } from "./messages.ts";

/** Whether a message is its sender's own typing, which alone can be a command. */
export function mayCommand(envelope: MessageEnvelope): boolean {
  return !isEdit(envelope) && !isAppChat(envelope) && ownWords(envelope);
}

/** `text` is what routing left of the message, where a name in front of it was taken off. */
export function commandIn(envelope: MessageEnvelope, text = envelope.text): ReturnType<typeof parseCommand> {
  return mayCommand(envelope) ? parseCommand(text) : null;
}
