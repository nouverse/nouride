/**
 * The connection an app's words to an agent travel on (`APP_GATEWAY_ID`): a chat here is one conversation that one app
 * a person connected holds with one agent.
 *
 * A real `Gateway`, like the dashboard's and a mission's, so a message from an app takes the path every message does:
 * the inbox, the queue, a steer into the turn at work, the approvals, the journal, the jobs that wake an agent. Nothing
 * runs beside the pipeline for it. Nothing is sent out of it either: the app reads an answer from the turn's record, as
 * the dashboard does (`mcp-server/conversations.ts`).
 *
 * And one chat that holds no conversation: where an app's own calls are made (`directChat`).
 */

import { randomBytes, readFileBytes, sha256Text } from "@nouride/runtime";
import { APP_GATEWAY_ID, type AskedForApp, type Attachment, isAppChat, newId, type Gateway, type GatewayEvent, type GatewayName, type GatewayStatus, type MessageEnvelope, type OutboundMessage } from "@nouride/shared";

/** What the id of every conversation one connection started begins with (`mcp_tokens.id`): it says whose it is. */
export const appChats = (connection: string): string => `mcp-${connection}-`;
export const newAppChat = (connection: string): string => `${appChats(connection)}${randomBytes(6).toString("hex")}`;
/** The conversation an app calls by an id it made up itself: always the same one, and of that connection alone. */
export const appChatCalled = (connection: string, own: string): string => `${appChats(connection)}${sha256Text(own).slice(0, 12)}`;
const APP_CHAT = /^mcp-([0-9a-f]{12})-(own-)?[0-9a-f]{12}$/;
/** The connection a chat belongs to, or null for an id that is no app's. */
export const connectionOf = (chatId: string): string | null => APP_CHAT.exec(chatId)?.[1] ?? null;

/**
 * Where a connection makes its own calls for one person (`pipeline/direct-call.ts`). Nothing is said there, so it is no
 * conversation and is listed nowhere. It is what a question of such a call is asked from: always the same, so the same
 * call made again finds that question, or the answer it got meanwhile. Of that one person: a connection made somebody
 * else's finds nothing of theirs.
 */
export const directChat = (connection: string, person: string): string => `${appChats(connection)}own-${sha256Text(person).slice(0, 12)}`;
export const isDirectChat = (chatId: string): boolean => APP_CHAT.exec(chatId)?.[2] !== undefined;

/** The app a question is asked for, for whoever reads it to be told: an agent works for it, or the call is its own. Null for any other. */
export function askedForApp(request: { gateway: string; chatId: string }, nameOf: (connection: string) => string | null): AskedForApp | null {
  const connection = isAppChat({ gatewayId: request.gateway }) ? connectionOf(request.chatId) : null;
  const name = connection && nameOf(connection);
  return name ? { name, ...(isDirectChat(request.chatId) ? { itself: true as const } : {}) } : null;
}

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
  /** What it sent along, each kept here already: `url` is where (`boot/app-files.ts`). */
  files?: readonly Attachment[];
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

  /** A file of an app's message, from where the daemon itself put it: no path an app names is ever read. */
  async fetchAttachment({ url }: Attachment): Promise<Uint8Array | null> {
    return url ? await readFileBytes(url).catch(() => null) : null;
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
      ...(message.files?.length ? { attachments: [...message.files] } : {}),
      raw: null,
    };
    for (const handler of this.handlers) handler(envelope);
    return { messageId: id };
  }
}
