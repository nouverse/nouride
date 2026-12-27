/**
 * What the pipeline hands memory's archive as it is said (`modules/memory/archive.ts`): one place for how a message
 * becomes a row, so a person's message in a direct chat and in a group, an agent's answer, a line it said on the way
 * and what it sent into another chat are kept the same way.
 */

import type { ChatType, MessageEnvelope } from "@nouride/shared";
import { messageSource } from "@/modules/memory/index.ts";
import { commandIn } from "./command-in.ts";
import type { PipelineDeps } from "./deps.ts";

type Where = { gatewayId: string; chatId: string; chatType: ChatType };

/** The commands that end a conversation: where one is cut, not a message of it, before or after. */
const ENDING = new Set(["/new", "/reset"]);

/**
 * A person's message, as it arrived: in a direct chat, `agentId` is the agent the chat is with. Its text is what they
 * sent, a credential already taken out of it.
 */
export function keepPersonMessage(deps: Pick<PipelineDeps, "memory">, envelope: MessageEnvelope, agentId?: string): void {
  if (ENDING.has(commandIn(envelope)?.command ?? "")) return;
  deps.memory?.archive.said({
    gatewayId: envelope.gatewayId,
    chatId: envelope.chatId,
    chatType: envelope.chatType,
    at: envelope.timestamp,
    source: messageSource(envelope.gatewayId, envelope.chatId, envelope.id),
    text: envelope.text,
    by: { person: envelope.senderId, ...(envelope.senderName ? { name: envelope.senderName } : {}) },
    ...(agentId ? { with: agentId } : {}),
    ...(envelope.forwarded ? { forwarded: true } : {}),
  });
}

/** What an agent said into a chat, under what wrote it (`turnSource`, `sentSource`); `asker`, the agent that asked it. */
export function keepAgentWords(deps: Pick<PipelineDeps, "memory">, where: Where, agentId: string, text: string, source: string, at = Date.now(), asker?: string): void {
  deps.memory?.archive.said({ gatewayId: where.gatewayId, chatId: where.chatId, chatType: where.chatType, at, source, text, by: { agent: agentId }, ...(asker ? { with: asker } : {}) });
}
