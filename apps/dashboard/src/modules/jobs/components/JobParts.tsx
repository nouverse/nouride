/**
 * What a row of Helpers and the panel of one both draw: whose work it is (a face, "Nix asked Nouva"), how it stands,
 * and the round mark of a step.
 */

import type { ReactNode } from "react";
import { Check, Minus, Square, Terminal, X } from "lucide-react";
import type { BackgroundJob } from "@nouride/wire";
import { AgentAvatar } from "@/commons/components/agents/AgentAvatar";
import type { AgentFace } from "@/commons/hooks/use-agent-face";
import { cn } from "@/commons/lib/utils";
import { doerOf, handedOver, stateOf, STATE_WORDS, type JobState } from "../lib/job";

export type FaceOf = (agentId: string) => AgentFace;

/** Where there is no face to show: the tile a face has in a row (`AgentAvatar`, `sm`). */
const TILE = "grid size-10 place-items-center rounded-[12px]";

/** The agent doing the work, on a tint of its own colour; for a command a terminal, since a program does it. Beside its name, so it adds no words. */
export function JobFace({ job, faceOf }: { job: BackgroundJob; faceOf: FaceOf }) {
  const doer = doerOf(job);
  return (
    <span aria-hidden="true" data-face={doer ?? "command"} className="shrink-0">
      {doer === null ? (
        <span className={cn(TILE, "bg-base-200/75 text-base-content/65")}>
          <Terminal size={18} />
        </span>
      ) : (
        <DoerFace {...faceOf(doer)} />
      )}
    </span>
  );
}

function DoerFace({ look, name, tint }: AgentFace) {
  if (look) return <AgentAvatar look={look} name="" size="sm" tint={tint} />;
  return <span className={cn(TILE, "bg-base-content/[0.07] font-bold text-base-content/65")}>{name.trim().charAt(0).toUpperCase() || "?"}</span>;
}

/** "Nix asked Nouva", "Nash ran a command": the names stand out, what is between them does not. */
export function HandedOver({ job, faceOf }: { job: BackgroundJob; faceOf: FaceOf }) {
  const { by, did, to } = handedOver(job, (id) => faceOf(id).name);
  return (
    <>
      {by} <span className="font-medium text-base-content/65">{did}</span>
      {to ? ` ${to}` : null}
    </>
  );
}

/** A dot for what is at work, and the mark for what asks something of a person: neither is in the icon set. */
const Dot = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
    <circle cx="12" cy="12" r="4.5" fill="currentColor" />
  </svg>
);
const Asks = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
    <path d="M12 5v8M12 18v.5" />
  </svg>
);

const LOOKS: Record<JobState, { icon: ReactNode; tone: string }> = {
  running: { icon: <Dot />, tone: "bg-secondary/15 text-secondary" },
  needs: { icon: <Asks />, tone: "bg-accent/14 text-accent" },
  failed: { icon: <X size={14} aria-hidden="true" />, tone: "bg-error/13 text-error" },
  unfinished: { icon: <Minus size={14} aria-hidden="true" />, tone: "bg-warning/13 text-warning" },
  stopped: { icon: <Square size={12} aria-hidden="true" className="fill-current" />, tone: "bg-base-content/[0.08] text-base-content/70" },
  done: { icon: <Check size={14} aria-hidden="true" />, tone: "bg-success/13 text-success" },
};

/** How it stands, as a word in its colour. */
export function JobBadge({ job, className }: { job: BackgroundJob; className?: string }) {
  const state = stateOf(job);
  const { icon, tone } = LOOKS[state];
  return (
    <span data-state={state} className={cn("inline-flex items-center gap-1.5 rounded-full py-[3px] pr-2.5 pl-2 text-[13px] leading-normal font-bold whitespace-nowrap", tone, className)}>
      {icon}
      {STATE_WORDS[state]}
    </span>
  );
}

/** A step's mark: gone well, not, or at it still. */
export function StepMark({ state }: { state: "ok" | "bad" | "now" }) {
  const { icon, tone } = LOOKS[state === "ok" ? "done" : state === "bad" ? "failed" : "running"];
  return (
    <span aria-hidden="true" data-mark={state} className={cn("grid size-[26px] shrink-0 place-items-center rounded-full", tone)}>
      {icon}
    </span>
  );
}
