/**
 * "Pro is off here", above every page while this machine's license is somewhere else. It is read by the one admin who
 * still comes in, who is also the one who can put a license back, and it stays until there is one: it has no way to be
 * put away. The License page says it in full, so it is not drawn above that one.
 */

import { Link } from "@tanstack/react-router";
import type { ProOff } from "@nouride/wire";
import { PRO_OFF_SAID } from "@/commons/lib/pro-off";
import { STRIP } from "./Reconnecting";

export function ProOffBar({ why }: { why: ProOff }) {
  return (
    <div role="status" className={`${STRIP} alert-warning bg-warning/10 text-warning border-warning/20`}>
      <span className="font-medium flex-1 min-w-0">{PRO_OFF_SAID[why]}.</span>
      <Link to="/license" className="btn btn-warning btn-xs">
        Open License
      </Link>
    </div>
  );
}
