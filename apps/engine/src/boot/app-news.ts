/**
 * What happens in a running daemon that a connected app may be told of as it does (`modules/mcp-server/news.ts`), from
 * the parts it happens in: the event stream says a turn ended, the approval gate that a question was put to a person,
 * the missions that one of them changed.
 */

import { APP_GATEWAY_ID, createLogger } from "@nouride/shared";
import { Heard } from "@/commons/heard.ts";
import type { EventsPort } from "@/modules/events/events.store.ts";
import type { Happened, Happenings, Place } from "@/modules/mcp-server/news.ts";
import type { Missions } from "@/modules/missions/missions.ts";
import { isFinal, type Mission } from "@/modules/missions/types.ts";

const log = createLogger("mcp-server.news");

/** What the turn machine says as it happens (`boot/turn-machine.ts`, `boot/missions.ts`): each until its answer is called. */
export interface AppNewsSources {
  onQuestion: (hear: (asked: Place & { id: string }) => void) => () => void;
  onMission: (hear: (mission: Mission) => void) => () => void;
}

/** How a mission stands, for two of its changes to be told apart: many keep it standing as it did. */
const standing = ({ status, waitKind, reason }: Mission): string => JSON.stringify([status, waitKind, reason]);

export function appNews({ events, missions, onQuestion, onMission }: AppNewsSources & { events: Pick<EventsPort, "subscribe">; missions: Pick<Missions, "stillOpen"> | undefined }): Happenings {
  const heard = new Heard<Happened>(log, "an app that listens was not told of what happened");

  events.subscribe({ kinds: ["turn"] }, ({ turnId, gatewayId, chatId, data }) => {
    if (gatewayId === APP_GATEWAY_ID && turnId && chatId && data.phase === "end") heard.tell({ kind: "turn", turn: turnId, at: { gatewayId, chatId } });
  });

  onQuestion(({ id, gatewayId, chatId }) => heard.tell({ kind: "question", id, at: { gatewayId, chatId } }));

  // Of those that are open: one that ended is told once and let go of, and what is still counted for it afterwards is no news.
  const stood = new Map((missions?.stillOpen() ?? []).map((mission) => [mission.id, standing(mission)]));
  onMission((mission) => {
    const was = stood.get(mission.id);
    const over = isFinal(mission.status);
    if (was === standing(mission) || (over && was === undefined)) return;
    if (over) stood.delete(mission.id);
    else stood.set(mission.id, standing(mission));
    heard.tell({ kind: "mission", id: mission.id });
  });

  return (hear) => heard.on(hear);
}
