/**
 * What the mission is doing at this moment, in one line of one height — read from its conversation's live turn, the feed the chat
 * draws its steps from (`useConversation`, `stepNow`). Between turns it says what it is between: a job it waits on, its
 * checks, the queue, or the next turn about to start.
 *
 * The height never follows the words. It changes every few seconds with what is run, one line or two, and each change
 * moved the checklist under a person reading it on a phone. The whole of it is a hover away, and in its turn's steps.
 */

import { useEffect, useState } from "react";
import type { LiveTurn, MissionView, Reviewing, RunningJob } from "@nouride/wire";
import { ago } from "@/commons/lib/format";
import { formatElapsed, stepNow } from "@/commons/lib/steps";
import { Mascot } from "@/commons/components/brand/Mascot";
import { capitalised } from "../lib/mission";

/** How long after its last step the line says when that was. Until then the step itself is on the line. */
const QUIET_MS = 60_000;

/** The line, as words: what is happening, or what it waits on between turns. */
export function nowSaid(mission: Pick<MissionView, "status" | "reason" | "queuedFor">, live: LiveTurn | undefined, jobs: RunningJob[], reviewing?: Reviewing): string {
  if (live && live.status === "running") {
    const now = stepNow(live.steps);
    return now.text ?? (now.what === "waiting" ? "Waiting for a person" : now.what === "call" ? "" : "Thinking…");
  }
  // Its commands take seconds; a review, minutes a pass — said as such, or ten minutes of "Running its checks" read as stuck.
  if (mission.status === "checking") return reviewing ? `The reviewer is looking: pass ${reviewing.pass} of ${reviewing.of}` : "Running its checks";
  if (mission.status === "queued") return mission.queuedFor ? capitalised(mission.queuedFor) : (mission.reason ?? "Waiting for a free slot");
  return jobs[0] ? `Waiting on ${jobs[0].command}` : "Between turns. The next starts shortly";
}

export function NowLine({ mission, live, jobs, reviewing }: { mission: MissionView; live: LiveTurn | undefined; jobs: RunningJob[]; reviewing?: Reviewing }) {
  const [clock, setClock] = useState(() => Date.now());
  const running = live?.status === "running";
  const looking = !running && mission.status === "checking" && reviewing !== undefined;
  useEffect(() => {
    if (!running && !looking) return undefined;
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [running, looking]);
  const said = nowSaid(mission, live, jobs, reviewing);
  // The newest step the page has itself, where it has one: fresher than the mission's record, read every few seconds.
  const lastStep = live?.steps.length ? Math.max(...live.steps.map((step) => step.at)) : mission.activeAt;
  const elapsed = running && live ? clock - live.startedAt : looking && reviewing ? clock - reviewing.since : null;
  const quiet = running && lastStep !== undefined && clock - lastStep >= QUIET_MS;

  return (
    <div className="flex h-[68px] items-center justify-between gap-3.5 rounded-[18px] border border-primary/30 bg-primary/[0.07] px-4 @2xl/mission:px-[18px]" aria-live="polite" data-now>
      <div className="min-w-0 flex-1">
        <p className="truncate font-mono text-xs font-medium uppercase tracking-[0.04em] text-primary">
          Now{running && live ? ` · turn ${mission.turnsUsed + 1}` : looking ? " · review" : ""}
          {elapsed !== null && <span className={quiet ? "@max-2xl/mission:hidden" : undefined}>{` · ${formatElapsed(elapsed)}`}</span>}
          {/* A turn of hours: how long it has run says nothing of whether it still moves, so once it has been quiet a
              while, when it last did is beside it, and on a phone in its place: one line has no room for both. */}
          {quiet ? ` · last step ${ago(lastStep, clock)}` : ""}
        </p>
        <p className="truncate text-sm leading-relaxed text-base-content" title={said}>
          {said}
        </p>
      </div>
      {/* The cat at its laptop while the mission works: the page's one picture (`mission.page.tsx`). */}
      <Mascot pose="working" decorative className="-my-1.5 w-11 @2xl/mission:w-[52px]" />
    </div>
  );
}
