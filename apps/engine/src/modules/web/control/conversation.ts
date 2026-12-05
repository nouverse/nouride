/**
 * Which conversation a client means by the session id it holds — and whether this reader may open it.
 *
 * The session row first. A conversation whose first turn is still running has none — `SessionStore.save` writes it
 * when that turn ends — but it has a turn record from the moment the turn began, and the record names the chat and who
 * spoke. Without that, a message sent during the first turn of a new conversation — the one that steers it — was taken
 * for the start of another chat: the dashboard jumped to an empty conversation, and the turn it was meant for never saw
 * it.
 *
 * The same for a row a choice wrote before any message (`/model` as a conversation's first words, or a model picked on
 * its page: `SessionStore.keepModel`). It has not started and names nobody, so read as it is the conversation was
 * nobody's until its first turn ended: whoever chose a model first could not open their own conversation meanwhile.
 *
 * A route that names a conversation finds it with `conversationFor`: for a reader who may not open it, it is not there
 * (`whose.ts`).
 */

import { sessionIdFor } from "@nouride/shared";
import type { ChatEventsPort } from "@/modules/chat-events/chat-events.store.ts";
import { personWhoOpened, type SessionsPort } from "@/modules/sessions/sessions.store.ts";
import type { TurnsPort } from "@/modules/turns/turns.store.ts";
import { mayOpen, type KindSources, type Reader } from "./whose.ts";

export interface NamedConversation {
  agentId: string;
  chatId: string;
  gatewayId: string;
  /** Who opened it (`Session.openedBy`), from its first turn while it has no row. */
  openedBy?: string;
}

export function conversationNamed(deps: { sessions?: SessionsPort; turns?: TurnsPort }, sessionId: string): NamedConversation | null {
  const session = deps.sessions?.find(sessionId);
  // Started, or already somebody's: the row says all there is. Not started and nobody's: its turn says who.
  if (session && (session.openedBy !== undefined || session.startedAt !== 0)) return session;
  const turn = deps.turns?.latestForSession(sessionId);
  if (!turn) return session ?? null;
  const openedBy = personWhoOpened(turn);
  return { agentId: turn.agentId, chatId: turn.chatId, gatewayId: turn.gatewayId, ...(openedBy ? { openedBy } : {}) };
}

/** The conversation, or null when there is none or this reader may not open it — the one answer to both. */
export function conversationFor(
  deps: { sessions?: SessionsPort; turns?: TurnsPort } & KindSources,
  reader: Reader,
  sessionId: string,
): NamedConversation | null {
  const named = conversationNamed(deps, sessionId);
  return named && mayOpen(deps, reader, named) ? named : null;
}

/**
 * The chat a conversation id names when no session holds it but its notices are there. A mission started through the
 * control API with a chat id nobody opened writes its notices to that chat's events; the delete answered 404, and the
 * rows stayed until the sweep. The id is `sessionIdFor`'s: the agent before the first colon, then the connection and
 * the chat, and both may hold a colon of their own (`web:dashboard`), so each split is tried and the one with events is
 * the chat. Not one any agent's session holds: those notices are that conversation's.
 */
export function chatOfNoticesAlone(
  deps: { sessions: Pick<SessionsPort, "find">; chatEvents?: Pick<ChatEventsPort, "forChat">; agentIds: readonly string[] },
  sessionId: string,
): NamedConversation | null {
  const [, agentId = "", where = ""] = /^ses_([^:]+):(.+)$/.exec(sessionId) ?? [];
  if (!deps.chatEvents || !agentId) return null;
  for (let at = where.indexOf(":"); at > 0; at = where.indexOf(":", at + 1)) {
    const gatewayId = where.slice(0, at);
    const chatId = where.slice(at + 1);
    if (!chatId || deps.chatEvents.forChat(gatewayId, chatId, 1).length === 0) continue;
    if (deps.agentIds.some((id) => deps.sessions.find(sessionIdFor({ agentId: id, gatewayId, chatId })))) return null;
    return { agentId, gatewayId, chatId };
  }
  return null;
}
