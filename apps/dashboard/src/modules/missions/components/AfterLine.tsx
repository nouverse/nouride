/**
 * The mission this one starts after, under its name: what it waits for before it starts, or what it followed, with
 * that one's page a tap away while it is still there. Nothing for a mission that follows none.
 */

import { Link } from "@tanstack/react-router";
import type { MissionView } from "@nouride/wire";
import { afterSaid } from "../lib/mission";

export function AfterLine({ mission }: { mission: Pick<MissionView, "after" | "startedAt"> }) {
  const said = afterSaid(mission);
  if (!said || !mission.after) return null;
  return (
    <p className="text-xs leading-relaxed text-base-content/70 [overflow-wrap:anywhere]" data-after>
      {said}{" "}
      {mission.after.status !== null && (
        <Link to="/missions/$missionId" params={{ missionId: mission.after.id }} className="link link-primary">
          Open it
        </Link>
      )}
    </p>
  );
}
