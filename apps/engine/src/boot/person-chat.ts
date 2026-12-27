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
import type { TurnsPort } from "@/modules/turns/turns.store.ts";
import { accountsOf, morningRoute } from "./morning-lines.ts";

export type PersonChat = { gatewayId: string; chatId: string };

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

/**
 * Where what is asked in an app's conversation goes: the own chat of whoever connected that app. Null for any other
 * conversation, and for a person with no chat up, whose question is on the Approvals page alone.
 */
export function askedForApps(
  sources: PersonChatSources & { people: () => readonly Person[]; openerOfChat: (gatewayId: string, chatId: string) => string | undefined },
): (request: { gateway: string; chatId: string }) => PersonChat | null {
  return ({ gateway, chatId }) => {
    if (!isAppChat({ gatewayId: gateway })) return null;
    const opener = sources.openerOfChat(gateway, chatId);
    const person = opener === undefined ? undefined : personOf(sources.people(), opener);
    return person ? personChat(sources, person) : null;
  };
}
