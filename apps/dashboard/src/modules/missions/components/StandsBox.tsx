/**
 * The one box of a mission's page that says how it stands: what it does now (`NowLine`), and in the same place, when it
 * does nothing, why: it waits, it ended short, or it has not begun. Each with its cat, the page's one picture.
 */

import type { ReactNode } from "react";
import { Mascot } from "@/commons/components/brand/Mascot";
import { cn } from "@/commons/lib/utils";

const TONE = {
  /** It waits, and nothing of it is lost. */
  waits: { box: "border-warning/30 bg-warning/[0.07]", label: "text-warning", pose: "waiting" },
  /** It ended without being done. */
  ended: { box: "border-error/30 bg-error/[0.07]", label: "text-error", pose: "stuck" },
  /** It has not begun. */
  draft: { box: "border-secondary/30 bg-secondary/[0.08]", label: "text-secondary", pose: "ready" },
} as const;

export function StandsBox({ tone, label, status, children }: { tone: keyof typeof TONE; label: string; /** Read out as it changes. */ status?: boolean; children: ReactNode }) {
  const { box, label: ink, pose } = TONE[tone];
  return (
    <div {...(status ? { role: "status" } : {})} className={cn("flex items-center gap-3.5 rounded-[18px] border px-4 py-3 @2xl/mission:px-[18px]", box)} data-stands={tone}>
      <div className="min-w-0 flex-1">
        <p className={cn("font-mono text-xs font-medium uppercase tracking-[0.04em] [overflow-wrap:anywhere]", ink)}>{label}</p>
        <div className="mt-0.5 text-sm leading-relaxed text-base-content [overflow-wrap:anywhere]">{children}</div>
      </div>
      <Mascot pose={pose} decorative className="w-14 @2xl/mission:w-16" />
    </div>
  );
}
