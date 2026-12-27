/**
 * A person's own chat, for a question put in front of them that was not asked there: one only an admin answers
 * (`admin-chats.ts`), and one of an agent an app of theirs set to work, since nobody reads an app's conversation and no
 * yes is an app's to give.
 *
 * Found the way the morning line finds a person (`morningRoute`): the account they picked, the one they last wrote from,
 * then the rest, on a connected gateway of its platform. A dashboard account is not a chat: the Approvals page lists the
 * question there already.
 */

import { type Gateway, isAppChat, type Person } from "@nouride/shared";
import { personOf } from "@/modules/people/match.ts";
import type { AppPlace, PlaceForApp } from "@/modules/tools/app-place.ts";
import type { TurnsPort } from "@/modules/turns/turns.store.ts";
import { accountsOf, morningRoute } from "./morning-lines.ts";

/** `voice`: the connection what is put there is heard on, which is that chat's own. */
export type PersonChat = { gatewayId: string; chatId: string; voice?: string };

export interface PersonChatSources {
  gateways: Map<string, Gateway>;
  turns: Pick<TurnsPort, "lastFrom">;
  /**
   * Whether a connection is an agent's open to everyone: never one a person's question goes out on, whoever wrote there
   * last. Its phone, or its bot's chat, is the public's, and the question names what is asked on the household's side.
   */
  openOn?: ((gatewayId: string) => boolean) | undefined;
}

/** That chat, or null for somebody with none on a connection that is up. */
export function personChat(sources: PersonChatSources, person: Person): PersonChat | null {
  const lastFrom = sources.turns.lastFrom(accountsOf(person).map((one) => one.account));
  const connected = (gateway: Gateway | undefined, platform: string): gateway is Gateway => gateway?.platform === platform && gateway.status === "connected" && sources.openOn?.(gateway.id) !== true;
  for (const { platform, account } of morningRoute(person, lastFrom)) {
    // The connection they last wrote on from that account, where it is up: with two WhatsApp numbers, the first
    // connected one was the shop's as often as the household's, and a question about the household came from it.
    const wroteOn = lastFrom.map((turn) => (turn.senderId === account ? sources.gateways.get(turn.gatewayId) : undefined)).find((gateway) => connected(gateway, platform));
    const gateway = wroteOn ?? [...sources.gateways.values()].find((one) => connected(one, platform));
    if (gateway) return { gatewayId: gateway.id, chatId: account };
  }
  return null;
}

/** What finding an app's person takes: People, whose each conversation is, and that person's chats. */
export interface AppPersonSources extends PersonChatSources {
  people: () => readonly Person[];
  openerOfChat: (gatewayId: string, chatId: string) => string | undefined;
  /** The one-to-one an account holds with a connection, by that chat's own id (`ownChatOf`). */
  ownChat: (gatewayId: string, account: string) => string | undefined;
}

/**
 * The own chat of whoever opened an app's conversation, or null for a person with none up.
 *
 * By the id the platform gives that chat, not by the account: a question asked there by its own agent waits its turn
 * behind one put there for an app, and a typed `/approve` finds it.
 */
function chatOf(sources: AppPersonSources, opener: string | undefined): AppPlace["chat"] {
  const person = opener === undefined ? undefined : personOf(sources.people(), opener);
  const own = person && personChat(sources, person);
  return own ? { gatewayId: own.gatewayId, chatId: sources.ownChat(own.gatewayId, own.chatId) ?? own.chatId, senderId: own.chatId } : null;
}

/**
 * Where what is asked in an app's conversation goes: the own chat of whoever connected that app. Null for any other
 * conversation, and for a person with no chat up, whose question is on the Approvals page alone.
 *
 * Heard on that chat's connection: on the asking agent's own bot it stood in a chat the person did not have open.
 */
export function askedForApps(sources: AppPersonSources): (request: { gateway: string; chatId: string }) => PersonChat | null {
  return ({ gateway, chatId }) => {
    const chat = isAppChat({ gatewayId: gateway }) ? chatOf(sources, sources.openerOfChat(gateway, chatId)) : null;
    return chat && { gatewayId: chat.gatewayId, chatId: chat.chatId, voice: chat.gatewayId };
  };
}

/** Where what is made for a person's app is told, and whose it is: `app` by the name they gave it. */
export function placeFor(sources: AppPersonSources, owner: string, app: string | null): AppPlace {
  return { owner, app: app ?? "A connected app", chat: chatOf(sources, owner) };
}

/** The same of a mission drafted or an automation proposed in an app's conversation, by who that was opened for. */
export function placesForApps(sources: AppPersonSources & { nameOf: (chatId: string) => string | null }): PlaceForApp {
  return (at) => {
    if (!isAppChat(at)) return null;
    const owner = sources.openerOfChat(at.gatewayId, at.chatId);
    if (owner === undefined) throw new Error("this conversation was deleted, so nobody is left to tell of it");
    return placeFor(sources, owner, sources.nameOf(at.chatId));
  };
}
