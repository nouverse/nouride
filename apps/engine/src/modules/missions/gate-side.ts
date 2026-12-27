/**
 * What the approval gate, its prompts and `send` ask of a mission's turn: which mission asked, the chat it
 * reports to, where its prompt goes, and the "approve similar from this mission" a person may give it. Every answer is
 * null for a turn that is not a mission's.
 */

import { MISSION_GATEWAY_ID } from "./gateway.ts";
import type { MissionsPort } from "./missions.store.ts";
import { shortId } from "./page.ts";
import { similarKind, similarLabel, type SimilarAllowed } from "./similar.ts";
import { isFinal, type Mission } from "./types.ts";

/** `voiceOf`: the connection a mission is heard on in the chat it reports to. */
export function gateSide(store: Pick<MissionsPort, "get">, similar: SimilarAllowed, voiceOf: (mission: Mission) => string) {
  const missionAt = (at: { gatewayId: string; chatId: string }) => (at.gatewayId === MISSION_GATEWAY_ID ? store.get(at.chatId) : null);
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
    /** *Approve similar from this mission*: the kind a request is, and the yes that allows it there. */
    similar: {
      kindOf: (request: { gateway: string; tool: string; params: Record<string, unknown> }) => {
        const kind = request.gateway === MISSION_GATEWAY_ID ? similarKind(request.tool, request.params) : null;
        return kind ? similarLabel(kind) : null;
      },
      allow: (request: { gateway: string; chatId: string; tool: string; params: Record<string, unknown> }) => {
        const kind = request.gateway === MISSION_GATEWAY_ID ? similarKind(request.tool, request.params) : null;
        const mission = kind ? store.get(request.chatId) : null;
        if (kind && mission && !isFinal(mission.status)) similar.allow(mission.id, kind);
      },
    },
    /** Whether a mission's call is covered by such a yes — who gave it, for the gate (`allowedBefore`). */
    allowedBefore: (ask: { gatewayId: string; chatId: string; tool: string; params: Record<string, unknown> }) =>
      ask.gatewayId === MISSION_GATEWAY_ID && similar.allows(ask.chatId, ask.tool, ask.params) ? "approve similar from this mission" : null,
    /** The approval prompts of a mission's turn go to the chat it reports to, as its notices do (`ApprovalPromptsDeps.askedIn`). */
    askedIn: (request: { gateway: string; chatId: string }) => {
      const mission = missionAt({ gatewayId: request.gateway, chatId: request.chatId });
      return mission && { gatewayId: mission.gatewayId, chatId: mission.chatId, voice: voiceOf(mission) };
    },
  };
}
