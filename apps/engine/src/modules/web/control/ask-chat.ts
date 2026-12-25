/**
 * Asking an agent about its mission, from the mission's page: a chat with that agent, one for each mission and person.
 *
 * It is a chat of theirs like any other: kept with the rest under the mission's name, gone on with from the page or from
 * the agent's History, and deleted as one. The agent's row on Chats goes on opening the conversation the person has with
 * it otherwise: what they write there next is about something else.
 *
 * What ties it to the mission is its chat id, which names the mission and whose chat it is. It is made here, so the page
 * that opens it and the route that takes its messages agree with no table between them. What is written in it is told to
 * the agent with the mission (`pipeline/open-mission.ts`), whichever page it is written on.
 *
 * It is begun by the person it names alone, and only while they see the mission. An id can be typed by anybody, and a
 * chat begun in another's name would stand in that person's list with words they never wrote.
 */

import { isOpenAgent, sessionIdFor, type OpenInPane, type OpenPage, type SessionKey } from "@nouride/shared";
import type { MissionDetail } from "@nouride/wire";
import { TERMINAL_SENDER } from "@/modules/gateways/local.ts";
import type { Mission } from "@/modules/missions/types.ts";
import { asName } from "@/modules/pipeline/conversation-name.ts";
import { personWhoOpened } from "@/modules/sessions/sessions.store.ts";
import { atLeast, type Principal } from "@/modules/users/auth.ts";
import { conversationNamed } from "./conversation.ts";
import type { ControlDeps } from "./types.ts";
import { thingOfMission, thingsFor } from "./whose.ts";

const ABOUT = /^about-(msn_[^-]+)-(.+)$/;

/** The mission a dashboard chat asks about, by its chat id; null for any other chat. */
export const missionAsked = (chatId: string): string | null => ABOUT.exec(chatId)?.[1] ?? null;

/** Whose an ask is, as its chat id names them: their account, or the host's operator, who has none. */
const asker = (principal: Pick<Principal, "user">): string => principal.user?.id ?? TERMINAL_SENDER;

/** The mission a chat asks about, where it is such a chat, is there still, and is this reader's to see. */
function missionOf(deps: ControlDeps, principal: Principal, id: string | undefined): Mission | null {
  const mission = id ? deps.missions?.get(id) : null;
  return mission && thingsFor(deps, principal).sees(thingOfMission(mission)) ? mission : null;
}

/**
 * Where a mission's page asks its agent about it: the chat, and the conversation once it is begun. None for an account
 * that only reads, and where nobody answers: the agent is gone or switched off, or it answers anyone who writes to it,
 * and such an agent is told nothing of the household's work.
 */
export function asksOf(deps: ControlDeps, principal: Principal, mission: Mission): Pick<MissionDetail, "asks"> {
  if (!deps.local || !atLeast(principal, "operator")) return {};
  const agent = deps.registry.get(mission.agentId);
  if (!agent?.config.enabled || isOpenAgent(agent)) return {};
  const chatId = `about-${mission.id}-${asker(principal)}`;
  const sessionId = sessionIdFor({ agentId: mission.agentId, chatId, gatewayId: deps.local.id });
  return { asks: { chatId, ...(conversationNamed(deps, sessionId) ? { sessionId } : {}) } };
}

/** The mission a chat that is not there yet would ask about: "refused" where it is not this person's to begin, null for any other chat. */
export function beginsAsk(deps: ControlDeps, principal: Principal, chatId: string): Mission | "refused" | null {
  const [, id, by] = ABOUT.exec(chatId) ?? [];
  if (!id) return null;
  return (by === asker(principal) && missionOf(deps, principal, id)) || "refused";
}

/**
 * A conversation its first message was just taken for: its sender's from here, and one about a mission by that mission's
 * name. For good, as a name its person gave it: a mission goes on for days, and each morning starts a conversation again,
 * which takes an automatic name away. And as its automatic name too, which no model is asked for then. One that has a
 * name keeps it: its person may have called it something else since.
 */
export function keepBegun(deps: Pick<ControlDeps, "sessions">, key: SessionKey, sender: { senderId?: string; senderVerified?: boolean }, about: Mission | null): void {
  deps.sessions?.keepOpened(key, personWhoOpened({ gatewayId: key.gatewayId, ...sender }));
  const name = about ? asName(about.title.trim() || about.goal) : "";
  if (!name || deps.sessions?.find(sessionIdFor(key))?.title) return;
  deps.sessions?.rename(key, name);
  deps.sessions?.nameOnce(sessionIdFor(key), name, 0);
}

/**
 * Where a message was written, as its client says, held to what this reader may see: a mission's page that is not
 * theirs is not passed on. In a chat about a mission, that mission is what is open where the client names nothing.
 */
export function writtenThere<From extends { page?: OpenPage; open?: OpenInPane }>(deps: ControlDeps, principal: Principal, chatId: string, from: From): From {
  const { open, ...rest } = from;
  if (open && open.kind !== "mission") return from;
  const mission = missionOf(deps, principal, open?.id ?? missionAsked(chatId) ?? undefined);
  return { ...rest, ...(mission ? { open: { kind: "mission", id: mission.id } } : {}) } as From;
}
