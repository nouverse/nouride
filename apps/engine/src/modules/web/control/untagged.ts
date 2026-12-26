/**
 * Who answers a message that tags nobody in a room: the room's own choice where it made one (`/mention`, the Groups
 * page, a room's settings), and who answers one now, by the router.
 *
 * One place for the chat list, the Groups page and a room read by its id, so no two of them say it differently.
 */

import type { GatewayName } from "@nouride/shared";
import type { UntaggedAnswer } from "@nouride/wire";
import type { ControlDeps } from "./types.ts";

export function untaggedAnswer(deps: Pick<ControlDeps, "pipeline">, room: { platform: string; gatewayId: string; chatId: string }): UntaggedAnswer {
  const own = deps.pipeline.roomMention(room.platform, room.chatId);
  const now = deps.pipeline.untaggedAnswerer({ gateway: room.platform as GatewayName, gatewayId: room.gatewayId, chatId: room.chatId });
  return {
    ...(own ? { mention: { requireTag: own.requireMention, ...(own.answerer ? { answerer: own.answerer } : {}) } } : {}),
    ...(now ? { untagged: now } : {}),
  };
}
