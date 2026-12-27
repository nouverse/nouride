/**
 * The connection an app's words to an agent travel on (`APP_GATEWAY_ID`): a chat here is one conversation that one app
 * a person connected holds with one agent.
 *
 * A real `Gateway`, like the dashboard's and a mission's, so a message from an app takes the path every message does:
 * the inbox, the queue, a steer into the turn at work, the approvals, the journal, the jobs that wake an agent. Nothing
 * runs beside the pipeline for it. Nothing is sent out of it either: the app reads an answer from the turn's record, as
 * the dashboard does (`mcp-server/conversations.ts`).
 */

import { randomBytes } from "@nouride/runtime";
import { APP_GATEWAY_ID, newId, type Gateway, type GatewayEvent, type GatewayName, type GatewayStatus, type MessageEnvelope, type OutboundMessage } from "@nouride/shared";

/** What the id of every conversation one connection started begins with (`mcp_tokens.id`): it says whose it is. */
export const appChats = (connection: string): string => `mcp-${connection}-`;
export const newAppChat = (connection: string): string => `${appChats(connection)}${randomBytes(6).toString("hex")}`;
/** The connection a conversation was started through, or null for an id that is no app's conversation. */
export const connectionOf = (chatId: string): string | null => /^mcp-([0-9a-f]{12})-[0-9a-f]{12}$/.exec(chatId)?.[1] ?? null;

/** One message from an app, once what the app may reach has been asked (`mcp-server/conversations.ts`). */
export interface AppMessage {
  chatId: string;
  /** The one agent this conversation is with: a name in the words reaches no other (`routeMessage`). */
  agentId: string;
  /** Whose app it is, written whole, as People writes them (`APP_GATEWAY_ID`). */
  person: { id: string; name: string };
  /** The app, by the name its person gave it. */
  app: string;
  text: string;
}

export class AppGateway implements Gateway {
  readonly id = APP_GATEWAY_ID;
  readonly platform: GatewayName = "web";
  readonly status: GatewayStatus = "connected";
  /** Nothing here has a message id to reply to: what is said is read from the turn's record. */
  readonly addressableMessages = false;
  /** Nothing sent here comes back as a message. */
  readonly echoesOwnMessages = false;
  /** Nobody connects it: it is not listed with the connections people check. */
  readonly internal = true;

  private readonly handlers: ((envelope: MessageEnvelope) => void)[] = [];

  async start(): Promise<void> {}
  async stop(): Promise<void> {}
  async setTyping(): Promise<void> {}
  onEvent(_handler: (event: GatewayEvent) => void): void {}

  onMessage(handler: (envelope: MessageEnvelope) => void): void {
    this.handlers.push(handler);
  }

  /** What an agent says here is in its turn's record, where its app reads it. */
  async send(_message: OutboundMessage): Promise<string[]> {
    return [];
  }

  /** One message on its way to its agent. Answers with its id and waits for nothing. */
  dispatch(message: AppMessage): { messageId: string } {
    const id = newId("msg");
    const envelope: MessageEnvelope = {
      id,
      timestamp: Date.now(),
      gateway: this.platform,
      gatewayId: this.id,
      chatId: message.chatId,
      chatType: "dm",
      mentions: [message.agentId],
      senderId: message.person.id,
      senderName: message.person.name,
      app: { name: message.app },
      // What an app writes may be what a page or a file it read told it to write, as a webhook's payload may.
      outsideContent: [`a message from ${message.app}`],
      text: message.text,
      raw: null,
    };
    for (const handler of this.handlers) handler(envelope);
    return { messageId: id };
  }
}
