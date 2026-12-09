/**
 * The day's automations on one line (`automation-day.ts`): each a beat with its clock, its name, whose it is and how
 * it went or when it comes, with "Now" between what ran and what is next. Side by side from a tablet's width up; on a
 * phone the same line runs top to bottom, since five names do not fit across one. `upright` keeps it top to bottom at
 * any width, for a card a third of the page wide, where three names do not fit side by side either. A name opens its
 * automation, and stays above a card that is itself a link.
 *
 * A beat's mark says how it went by its shape as well as its colour (a tick, an exclamation mark, a filled dot, an
 * empty ring), and the words beside it say it again. Red is a run that failed and nothing else. "Now" is the main
 * fill (`beat-now` in `main.css`), the one solid mark on the line.
 */

import { Link } from "@tanstack/react-router";
import { Check, Minus, Pause, RotateCcw } from "lucide-react";
import type { ReactNode } from "react";
import type { BeatKind, DayBeat } from "@/commons/lib/automation-day";
import { cn } from "@/commons/lib/utils";

const MARK: Record<BeatKind, { tone: string; mark: ReactNode }> = {
  fine: { tone: "bg-success/20 text-success", mark: <Check size={13} aria-hidden="true" /> },
  failed: { tone: "bg-failed/15 text-failed", mark: <span aria-hidden="true" className="text-xs leading-none font-bold">!</span> },
  skipped: { tone: "bg-base-content/[0.08] text-base-content/65", mark: <Minus size={13} aria-hidden="true" /> },
  cut: { tone: "bg-warning/15 text-warning", mark: <RotateCcw size={12} aria-hidden="true" /> },
  running: { tone: "bg-success/20 text-success", mark: <span aria-hidden="true" className="size-2 rounded-full bg-success" /> },
  waiting: { tone: "bg-accent/15 text-accent", mark: <Pause size={12} aria-hidden="true" /> },
  now: { tone: "beat-now", mark: null },
  next: { tone: "border-2 border-secondary/70", mark: null },
};

/** The mark on the line. On the card's own ground, so the line does not show through a tint. */
function Pip({ kind }: { kind: BeatKind }) {
  const { tone, mark } = MARK[kind];
  return (
    <span className="relative z-10 grid size-6 shrink-0 place-items-center rounded-full bg-base-100">
      <span className={cn("grid size-6 place-items-center rounded-full", tone)}>{mark}</span>
    </span>
  );
}

export function DayLine({ beats, nameOf, upright = false, className }: { beats: readonly DayBeat[]; /** An agent's name, by its id. */ nameOf: (agentId: string) => string; upright?: boolean; className?: string }) {
  return (
    <div data-day-line={upright ? "upright" : "across"} className={cn("relative", className)}>
      {/* The line itself, through the middle of the marks: down the left on a phone, across the top from a tablet up. */}
      <span aria-hidden="true" className={cn("absolute bg-base-content/10", upright ? "top-3 bottom-3 left-3 w-px" : "max-md:top-3 max-md:bottom-3 max-md:left-3 max-md:w-px md:top-3 md:right-0 md:left-0 md:h-px")} />
      <ol className={cn("flex flex-col gap-4", !upright && "md:grid md:auto-cols-fr md:grid-flow-col md:gap-3")}>
        {beats.map((beat) => (
          <li key={beat.key} data-beat={beat.kind} className={cn("flex min-w-0 gap-3", !upright && "md:flex-col md:items-center md:gap-1.5 md:text-center")}>
            <Pip kind={beat.kind} />
            <div className={cn("min-w-0 space-y-0.5", !upright && "md:w-full")}>
              <p className="font-mono text-xs text-base-content/65 tabular-nums">{beat.time}</p>
              <p className="text-sm leading-snug font-semibold text-base-content [overflow-wrap:anywhere]">
                {beat.jobId ? (
                  <Link to="/automations/$id" params={{ id: beat.jobId }} className="link link-hover relative z-[1] line-clamp-2">
                    {beat.name}
                  </Link>
                ) : (
                  beat.name
                )}
              </p>
              {/* How it went is said in words whoever ran it: a run of commands alone has no agent behind it. */}
              {beat.said ? (
                <p data-said className={cn("text-xs", beat.kind === "failed" ? "text-failed" : "text-base-content/70")}>
                  {beat.agentId ? `${nameOf(beat.agentId)} · ${beat.said}` : beat.said}
                </p>
              ) : null}
              {beat.reason ? (
                <p className="line-clamp-2 text-xs text-base-content/70 [overflow-wrap:anywhere]" title={beat.reason}>
                  {beat.reason}
                </p>
              ) : null}
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
