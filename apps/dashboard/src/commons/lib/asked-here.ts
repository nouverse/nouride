/**
 * Which open approvals are a conversation's own.
 *
 * By its chat and its connection: a chat id alone is that chat on every connection, and a person's private chat with each
 * agent's bot has their own id, so another bot's question was drawn here. Not by the agent: one this agent asked for work
 * (`ask_agent`) asks its yes here too. Where nothing says the connection (a room, a chat with no session yet), the chat
 * id is all there is.
 */

import type { ApprovalRequest } from "@nouride/wire";

export const askedHere = (request: Pick<ApprovalRequest, "chatId" | "gateway">, chatId: string | undefined, gatewayId: string | undefined): boolean =>
  request.chatId === chatId && (gatewayId === undefined || request.gateway === gatewayId);
