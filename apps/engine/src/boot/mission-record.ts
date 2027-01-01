/**
 * A mission's own record in memory, once it has ended: what it was for and what came of it, kept as a conversation of
 * its person and its agent (`memory/saved.ts`), which the nightly pass files as it does any other.
 */

import type { Person } from "@nouride/shared";
import { APPS_MISSION, type Memory } from "@/modules/memory/index.ts";
import { identityOf } from "@/modules/memory/people.ts";
import type { Mission } from "@/modules/missions/types.ts";

/** Characters of its end and its report that are kept. */
const KEPT = 6_000;

export async function rememberMission(memory: Pick<Memory, "saveConversation">, people: readonly Person[], mission: Pick<Mission, "id" | "agentId" | "gatewayId" | "startedBy" | "goal" | "status" | "reason" | "report" | "byApp">): Promise<void> {
  const outcome = `Mission ${mission.status}${mission.reason ? ` (${mission.reason})` : ""}.${mission.report ? ` ${mission.report}` : ""}`;
  const saved = await memory.saveConversation({
    // As their own chat reads them, whether or not People knows who they are.
    person: identityOf(people, { gatewayId: mission.gatewayId, senderId: mission.startedBy }),
    agentId: mission.agentId,
    // The goal of one an app drafted is the app's words, not its person's.
    ...(mission.byApp ? { label: APPS_MISSION } : {}),
    session: mission.id,
    turns: [{ role: "user", text: `Mission: ${mission.goal}` }, { role: "assistant", text: outcome.slice(0, KEPT) }],
  });
  if ("refused" in saved) throw new Error(saved.refused);
}
