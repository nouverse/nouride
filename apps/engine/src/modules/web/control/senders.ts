/**
 * Who said what, in a conversation that lives on a chat app: the people there are people, not the one reading. A turn
 * there carries its asker's name, and a group's transcript carries what people said in it whether or not an agent
 * answered — the lines its agents are given as context, kept in the room log as they arrive.
 *
 * A name is the one the rest of the dashboard shows: the person's under People, else the name their app gives them —
 * as a group's log last kept it, or, for someone met only in a private chat, as their access request did.
 * Nothing here for the dashboard's own conversations, where whoever asked is the person reading.
 */

import type { RoomMessage } from "@nouride/wire";
import { isAppChat } from "@nouride/shared";
import { connectionOf } from "@/modules/gateways/app.ts";
import { SYSTEM_SENDER } from "@/modules/pipeline/deps.ts";
import { personFor } from "@/modules/pipeline/known-rooms.ts";
import type { Principal } from "@/modules/users/auth.ts";
import type { UserRecord } from "@/modules/users/users.store.ts";
import type { ControlDeps } from "./types.ts";

type Where = { gatewayId: string; chatId: string };

const onAnApp = (deps: Pick<ControlDeps, "local">, gatewayId: string) => Boolean(deps.local) && gatewayId !== deps.local!.id;

type Sources = Pick<ControlDeps, "ctx" | "roomMessages" | "local" | "access" | "mcpTokens">;

/** The connected app a conversation is with, by the name it goes by, its access taken back or not. */
export function appIn(deps: Pick<ControlDeps, "mcpTokens">, at: Where): { app?: string } {
  return isAppChat(at) ? { app: deps.mcpTokens?.nameOf(connectionOf(at.chatId) ?? "") ?? "A connected app" } : {};
}

function nameOf(deps: Sources, gatewayId: string, senderId: string): string | undefined {
  return (
    personFor(deps.ctx.config.people, gatewayId, senderId)?.name ??
    deps.roomMessages?.lastNameOf(gatewayId, senderId) ??
    deps.access?.get(gatewayId, senderId)?.senderName ??
    undefined
  );
}

const accountName = (account: Pick<UserRecord, "displayName" | "username">): string => account.displayName.trim() || account.username.trim();

/** Who wrote a message, by name, where only their id was kept: an account as `writerOf` names it, anybody else as above. */
export function writtenBy(deps: Sources & Pick<ControlDeps, "users">, gatewayId: string, senderId: string): string | undefined {
  const account = deps.users?.byId(senderId);
  return account ? accountName(account) : nameOf(deps, gatewayId, senderId);
}

/**
 * Who sends a message written on the dashboard, taken from the login rather than from the request.
 *
 * The client used to say who it was, which is fine for a name in a corner of the screen and not fine for something the
 * agent is told. A signed-in request carries the account, so nobody introduces themselves to an agent as somebody else,
 * and the name it hears is the one the audit log records: the display name, or the username where none is set, which the
 * prompt describes as the account it is.
 *
 * A caller with the token (a script, a test) has no account, so it keeps saying who it is and is not marked verified:
 * nothing checked a person there. The daemon's own sender it may not borrow: that is its events', which pass a pack's
 * allowlist and every rate limit.
 */
export function writerOf(principal: Pick<Principal, "user">, body: { senderId?: string; senderName?: string }): { senderId?: string; senderName?: string; senderVerified?: true } | { error: string; plain: string } {
  const account = principal.user;
  if (account) return { senderId: account.id, senderName: accountName(account), senderVerified: true };
  if (body.senderId === SYSTEM_SENDER) return { error: `${SYSTEM_SENDER} is the daemon's own sender. Name another`, plain: "That name is Nouride's own. Pick another one." };
  return { ...(body.senderId ? { senderId: body.senderId } : {}), ...(body.senderName ? { senderName: body.senderName } : {}) };
}

/**
 * A turn's asker, by name, where the turn is on a chat app and a person asked it; where an app did, the app: the words are
 * its own, written for its person and not by them.
 */
export function askedBy(deps: Sources, turn: Where & { senderId?: string }): { senderName?: string } {
  if (!turn.senderId || turn.senderId === SYSTEM_SENDER || !onAnApp(deps, turn.gatewayId)) return {};
  const name = appIn(deps, turn).app ?? nameOf(deps, turn.gatewayId, turn.senderId);
  return name ? { senderName: name } : {};
}

/** What people said in a group on a chat app, oldest first, each under the name the dashboard knows them by. */
export function groupLog(deps: Sources, chat: Where | null | undefined): RoomMessage[] {
  if (!chat || !deps.roomMessages || !onAnApp(deps, chat.gatewayId) || !deps.roomMessages.isRoom(chat.gatewayId, chat.chatId)) return [];
  return deps.roomMessages.forChat(chat.gatewayId, chat.chatId).map((message) => {
    const name = personFor(deps.ctx.config.people, message.gatewayId, message.senderId)?.name ?? message.senderName;
    return { ...message, ...(name ? { senderName: name } : {}) };
  });
}
