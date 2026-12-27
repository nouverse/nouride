/**
 * Which connection what an agent does for another chat than its own is heard on: a mission given to it, and a question it
 * asks in work another agent handed it.
 */

import type { Pipeline } from "@/modules/pipeline/index.ts";

type Speaks = Pick<Pipeline, "voiceGatewayId" | "chatTypeOf">;

/**
 * The connection a mission is heard on in its chat. In a room its agent's own, so that it speaks there as itself. In a
 * one-to-one chat the one that chat is with: another agent's bot has a chat of its own with that person, or none yet, and
 * all that a mission given to that agent said went there, or nowhere.
 */
export function heardOn(pipeline: Speaks, agentId: string, gatewayId: string, chatId: string): string {
  const type = pipeline.chatTypeOf(gatewayId, chatId);
  return type === "group" || type === "channel" ? pipeline.voiceGatewayId(agentId, gatewayId, chatId) : gatewayId;
}

/**
 * The connection an agent's question goes out on in a chat: its own, as all it says there. In work another agent asked it
 * for (`askedBy`) that chat is with the other one, and it is heard as a mission given to it is: on its own bot the question
 * stood in a chat the person had not open, where `/approve` found nothing, while the open one said it waits for them.
 */
export function questionOn(pipeline: Speaks, agentId: string, gatewayId: string, chatId?: string, askedBy?: string): string {
  return askedBy !== undefined && chatId !== undefined ? heardOn(pipeline, agentId, gatewayId, chatId) : pipeline.voiceGatewayId(agentId, gatewayId, chatId);
}
