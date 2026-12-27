/**
 * What a person sees a mission as — working, needs you and with what, done, ended — as a capsule. Its words wrap where
 * the page is narrower than they are: held to one line, "Working · asked a question" ran past the page's edge in the
 * narrowest pane beside a chat.
 */

import type { MissionView } from "@nouride/wire";
import { cn } from "@/commons/lib/utils";
import { isDraft } from "@/commons/lib/mission-waits";
import { isPaused, seenAs, seenTone, waitsElsewhere } from "../lib/mission";

export function SeenBadge({ mission, yeses = 0, className }: { mission: Pick<MissionView, "seen" | "status" | "waitKind" | "startedAt" | "changeable" | "person"> & { answers?: MissionView["answers"] }; /** How many yeses of its agent's wait for the reader, which its page knows. */ yeses?: number; className?: string }) {
  const working = mission.seen === "working" && mission.status === "running";
  const needsReader = mission.seen === "needs_you" && !waitsElsewhere(mission) && !isDraft(mission) && !isPaused(mission);
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-[14px] border px-2.5 py-0.5 font-mono text-[11px] font-semibold",
        seenTone(mission, yeses),
        className,
      )}
    >
      {/* A live dot only where something is happening now: daisyUI's status, with the theme's halo. */}
      <span aria-hidden="true" className={cn("status size-1.5 shrink-0 rounded-full", working ? "status-primary halo" : needsReader ? "status-warning" : "bg-current opacity-60")} />
      {seenAs(mission, yeses)}
    </span>
  );
}
