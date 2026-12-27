/** What waits in Follow-up, said on Progress with a way to it: the tab a person reads is never changed under them. */

import type { MissionView } from "@nouride/wire";
import { stripOf, type Waits } from "../lib/follow-up";
import { MissionFace } from "./MissionFace";

export function WaitStrip({ mission, waits, agent, onLook }: { mission: MissionView; waits: Waits; agent: string; onLook: () => void }) {
  const strip = stripOf(waits, agent);
  if (!strip) return null;
  return (
    <button type="button" onClick={onLook} data-strip className="flex w-full cursor-pointer items-center gap-3 rounded-2xl border border-warning/30 bg-warning/[0.07] px-4 py-[11px] text-left text-sm transition-colors hover:border-warning/50">
      <MissionFace agentId={mission.agentId} size="xs" />
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
        <b className="font-semibold">{strip.said}</b> {strip.what}
        {strip.more > 0 && <span className="text-base-content/70"> {strip.more} more {strip.more === 1 ? "waits" : "wait"}.</span>}
      </span>
      <span className="shrink-0 font-semibold text-warning">{strip.press}</span>
    </button>
  );
}
