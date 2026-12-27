/**
 * A person's words on their way into a mission's turn at work: what they tell it, and their answer to a question it
 * asked while it went on. One place, so a mission on a model and one on a coding CLI are handed the same thing.
 */

import { newId, type MessageEnvelope } from "@nouride/shared";
import type { MissionsDeps } from "@/modules/missions/deps.ts";
import { MISSION_GATEWAY_ID } from "@/modules/missions/gateway.ts";
import { OUTSIDE_EARLIER } from "@/modules/missions/missions.ts";
import { noteWords } from "@/modules/missions/note-files.ts";
import { SYSTEM_SENDER } from "@/modules/pipeline/deps.ts";
import type { MissionsLate } from "./missions.ts";

/**
 * Words for a mission's turn at work, put in front of it as a steer is, never a chat message: the daemon's sender, the
 * person's name, and the mark the turn's read and its end know it by (`steering.ts` `isTell`), with the pictures that
 * came with them. And how such words reach that agent's turn, which is what `ask` with `keep_working` tells it of the
 * answer it goes on without.
 */
export function wordsIntoTurn(late: () => Pick<MissionsLate, "steerInto" | "steerReach" | "picturesInHand"> | undefined): Pick<MissionsDeps, "steerTurn" | "answerReach" | "picturesFor"> {
  return {
    picturesFor: async (mission, pictures) => (await late()?.picturesInHand(mission.agentId, { gatewayId: MISSION_GATEWAY_ID, chatId: mission.id }, pictures)) ?? [],
    steerTurn: (mission, told, pictures) => {
      const pipeline = late();
      if (!pipeline) return { taken: false, why: "none" };
      const envelope: MessageEnvelope = {
        id: newId("msg"),
        timestamp: told.at,
        gateway: "web",
        gatewayId: MISSION_GATEWAY_ID,
        chatId: mission.id,
        chatType: "dm",
        senderId: SYSTEM_SENDER,
        senderName: told.by,
        mentions: [mission.agentId],
        text: noteWords(told.text, told.files),
        // An agent's words may be what a page it had just read told it: the turn at work is marked as a new one would be.
        ...(mission.untrusted ? { outsideContent: [OUTSIDE_EARLIER] } : {}),
        raw: { via: "tell", mission: mission.id, tell: told.id, ...(told.byAgent ? { byAgent: true } : {}), ...(pictures?.length ? { pictures } : {}) },
      };
      const outcome = pipeline.steerInto(mission.agentId, mission.id, MISSION_GATEWAY_ID, envelope);
      return outcome === "taken" ? { taken: true, when: pipeline.steerReach(mission.agentId) } : { taken: false, why: outcome };
    },
    answerReach: (mission) => late()?.steerReach(mission.agentId) ?? null,
  };
}
