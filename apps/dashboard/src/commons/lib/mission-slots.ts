/**
 * What is said beside a number of missions at once: that the server runs fewer than that, or has room for fewer. One
 * rule for an agent's own number, on its Settings page, and for the two on the Missions page's Limits.
 *
 * Said, and never refused: the room is an estimate, and the machine is the person's own. A number that changed nothing
 * was the other way to go wrong: ten set for an agent, four at work, and no page that said why. The daemon words the
 * same for a setting changed by its key (`missions/slots.ts`).
 */

import type { MissionSettings } from "@nouride/wire";
import { plural } from "./format";

/** The most the server runs at once, across every agent: the number set, or what it has room for while none is (`follows`). */
export interface ServerSlots {
  most: number;
  follows: boolean;
  room: number;
}

/** The server's slots as they are saved. While they follow its room, the agents' own numbers may keep them lower: raised, those give way. */
export function serverSlots(settings: Pick<MissionSettings, "auto" | "maxRunning" | "room">): ServerSlots {
  return { most: settings.auto ? settings.room : settings.maxRunning, follows: settings.auto, room: settings.room };
}

/** `held`: the server runs fewer than `slots`. `past`: it has room for fewer, so with that many it can get slow. */
export function slotsSaid(slots: number, server: ServerSlots): { held: string | null; past: string | null } {
  const held = slots > server.most ? `This server runs at most ${plural(server.most, "mission")} at once across every agent${server.follows ? ", as many as it has room for" : ""}.` : null;
  if (slots <= server.room || server.follows) return { held, past: null };
  const about = held ? `It has room for about ${server.room}: with` : `This server has room for about ${plural(server.room, "mission")} at once. With`;
  return { held, past: `${about} more it can get slow or run out of memory.` };
}
