/**
 * The hours the daemon was off are not hours a mission worked (`page.ts` `workedMs`): counted, a box off for a night
 * came back to missions at their time limit after a minute of work.
 *
 * The daemon keeps when it was last at work, each minute, so that a crash and a power cut leave it as a stop does: only
 * while a mission is, so that an idle one still writes nothing.
 */

import type { StateRows } from "@/commons/daemon-state.store.ts";
import type { MissionStore } from "./missions.store.ts";

export function offHours(state: StateRows, store: Pick<MissionStore, "open" | "save">, now: () => number = Date.now): { beat: () => void; leaveOut: () => void } {
  const atWork = () => store.open().filter(({ status }) => status === "running" || status === "checking");
  const beat = () => {
    if (atWork().length > 0) state.set("missions-alive", JSON.stringify(now()));
  };
  return {
    beat,
    /** At start, before the missions go on: the time since then is waited, by each that was at work. */
    leaveOut() {
      const kept = state.get("missions-alive");
      for (const mission of kept === null ? [] : atWork()) {
        // Never from before its own last change: one that changed since was at work then, whatever the minute kept says.
        const off = now() - Math.max(Number(kept), mission.updatedAt);
        if (off <= 0) continue;
        mission.waitedMs += off;
        store.save(mission);
      }
      beat();
    },
  };
}
