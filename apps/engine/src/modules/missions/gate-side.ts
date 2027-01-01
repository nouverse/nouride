/**
 * What the approval gate, its prompts and `send` ask of a mission's turn: which mission asked, the chat it
 * reports to, where its prompt goes, and the "approve similar from this mission" a person may give it. Every answer is
 * null for a turn that is not a mission's.
 */

import { MISSION_GATEWAY_ID } from "./gateway.ts";
import type { MissionsPort } from "./missions.store.ts";
import { shortId } from "./page.ts";
import { similarTo, type Similar, type SimilarAllowed } from "./similar-calls.ts";
import { isFinal, type Mission } from "./types.ts";

/** `voiceOf`: the connection a mission is heard on in the chat it reports to. */
export function gateSide(store: Pick<MissionsPort, "get">, similar: SimilarAllowed, voiceOf: (mission: Mission) => string) {
  const missionAt = (at: { gatewayId: string; chatId: string }) => (at.gatewayId === MISSION_GATEWAY_ID ? store.get(at.chatId) : null);
  /** What a yes to this call and the ones like it would cover, for the mission whose turn asks. */
  const similarOf = (request: { gateway: string; chatId: string; tool: string; params: Record<string, unknown>; folder?: string }): Similar | null => {
    const mission = missionAt({ gatewayId: request.gateway, chatId: request.chatId });
    return mission && !isFinal(mission.status) ? similarTo(request.tool, request.params, mission.workdir, request.folder) : null;
  };
  /** The chat the mission this turn is reports to: where its person is. */
  const reportsTo = (at: { gatewayId: string; chatId: string }): { gatewayId: string; chatId: string } | null => {
    const mission = missionAt(at);
    return mission && { gatewayId: mission.gatewayId, chatId: mission.chatId };
  };
  return {
    /** What `send` marks in its list, in a mission's turn (`SendMessageOptions.reportsTo`). */
    reportsTo,
    /** The mission whose turn asked, as its prompt names it. */
    missionOf: (request: { gateway: string; chatId: string }) => {
      const mission = missionAt({ gatewayId: request.gateway, chatId: request.chatId });
      return mission && { id: shortId(mission.id), title: mission.title };
    },
    /** *Approve similar from this mission*: what a yes to a request covers, in words, the yes that allows it there, and whether one given covers a request. */
    similar: {
      covers: (request: Parameters<typeof similarOf>[0]) => similarOf(request)?.says ?? null,
      allow: (request: Parameters<typeof similarOf>[0]) => {
        const given = similarOf(request);
        if (given) similar.allow(request.chatId, given);
      },
      allows: (request: Parameters<typeof similarOf>[0]) => similar.allows(request.chatId, similarOf(request)),
    },
    /** Whether a mission's call is covered by such a yes — who gave it, for the gate (`allowedBefore`). */
    allowedBefore: (ask: { gatewayId: string; chatId: string; tool: string; params: Record<string, unknown>; folder?: string }) =>
      similar.allows(ask.chatId, similarOf({ ...ask, gateway: ask.gatewayId })) ? "approve similar from this mission" : null,
    /** The approval prompts of a mission's turn go to the chat it reports to, as its notices do (`ApprovalPromptsDeps.askedIn`). */
    askedIn: (request: { gateway: string; chatId: string }) => {
      const mission = missionAt({ gatewayId: request.gateway, chatId: request.chatId });
      return mission && { gatewayId: mission.gatewayId, chatId: mission.chatId, voice: voiceOf(mission) };
    },
  };
}
