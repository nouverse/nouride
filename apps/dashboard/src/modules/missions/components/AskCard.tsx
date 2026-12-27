/**
 * What waits for the reader's word, on top of Follow-up: its agent's face, what it wants, since when, and what answers
 * it. The face stands where every other wait has the waiting cat: this one is asked by somebody.
 */

import type { ReactNode } from "react";
import { ago } from "@/commons/lib/format";
import { fullWhen } from "@/commons/lib/when";
import { MissionFace } from "./MissionFace";

export function AskCard({ agentId, said, at, now, aim, kind, children }: { agentId: string; said: string; at: number; now: number; /** What a press elsewhere on the page aims at brings the card itself into view, not one of its buttons. */ aim?: string | undefined; kind: "question" | "yes"; children: ReactNode }) {
  return (
    <div tabIndex={-1} data-ask={kind} data-aim={aim} className="mb-3 scroll-mt-20 rounded-2xl border border-warning/30 bg-warning/[0.07] px-4 pt-3.5 pb-4">
      <div className="mb-2 flex items-center gap-3">
        <MissionFace agentId={agentId} size="sm" />
        <p className="min-w-0 text-[13px] text-base-content/70">
          <b className="font-semibold text-base-content">{said}</b>{" "}
          <time dateTime={new Date(at).toISOString()} title={fullWhen(at)}>
            {ago(at, now)}
          </time>{" "}
          <span className="ml-1.5 font-mono text-xs font-medium whitespace-nowrap text-warning">Needs you</span>
        </p>
      </div>
      {children}
    </div>
  );
}
