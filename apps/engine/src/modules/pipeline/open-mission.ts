/**
 * What a turn is told of the mission its person has open on the dashboard as they write (`MessageEnvelope.open`): on
 * the mission's page, where they ask its agent about it, and with that page open in the panel beside a chat.
 *
 * What is said is the missions' (`missions/open-note.ts`): how it stands, with each message, and the rest of it once in
 * a conversation until it changes. The history keeps each message as it was sent, so a brief said with every one would
 * be in it as many times; and what a summary took the place of is said again, since it is in no message any more.
 *
 * Masked as the word on a mission's end is (`wake-ups.ts`): of the credentials of the agent that reads it, of the one
 * whose work it is, and the daemon's own. Masked before it is looked for in the history, which holds it so.
 */

import type { ChatMessage, OpenInPane } from "@nouride/shared";
import { maskSecrets } from "@nouride/secrets";
import type { PipelineDeps } from "./deps.ts";
import { heldIn } from "./work-done.ts";

/** What is said of it with a message, and what of that came from outside, by name. */
export interface OpenMission {
  said: string[];
  outside: string[];
}

export function openMission(
  deps: Pick<PipelineDeps, "missionOpened" | "childEnv" | "ownSecrets">,
  at: { agentId: string; tools: readonly { name: string }[]; history: readonly ChatMessage[] },
  open: OpenInPane | undefined,
): OpenMission | null {
  if (open?.kind !== "mission") return null;
  const told = deps.missionOpened?.(open.id, { agentId: at.agentId, tool: at.tools.some((tool) => tool.name === "mission") });
  if (!told) return null;
  const env = { ...deps.childEnv?.(at.agentId), ...deps.childEnv?.(told.agentId), ...deps.ownSecrets?.() };
  const once = told.once.map((text) => maskSecrets(text, env)).filter((text) => !heldIn(at.history, text));
  return { said: [maskSecrets(told.now, env), ...once], outside: told.outside ? [told.outside] : [] };
}
