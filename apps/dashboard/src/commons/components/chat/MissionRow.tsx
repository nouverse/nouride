/**
 * A mission in a chat's strip (`JobStrip`): its name, a mark of its own for how it stands, and its own clock, and the
 * whole row opens its page. No button: stopping, pausing and starting are its page's.
 *
 * It was drawn as any job: a spinner, a stop button and a clock running since the page opened, for a draft as for one at
 * work. The daemon says how it stands and what its clock read (`MissionStanding`), and the row runs the clock on from
 * the moment that answer came, while it is at work alone: paused, it stands still.
 */

import { useRef, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { CircleCheck, CircleDashed, CircleSlash, CircleX, Hand, Hourglass, Loader2, Pause, RotateCw, type LucideIcon } from "lucide-react";
import type { MissionRowState, RunningJob } from "@nouride/wire";

/** Each state's mark, its words, their colour, and whether its clock runs. */
const MARK: Record<MissionRowState, { Icon: LucideIcon; words: string; tone: string; runs?: true }> = {
  draft: { Icon: CircleDashed, words: "draft, not started", tone: "text-base-content/65" },
  queued: { Icon: Hourglass, words: "queued", tone: "text-base-content/65" },
  working: { Icon: Loader2, words: "at work", tone: "text-base-content/65", runs: true },
  paused: { Icon: Pause, words: "paused", tone: "text-base-content/65" },
  "held up": { Icon: RotateCw, words: "held up", tone: "text-base-content/65" },
  "needs you": { Icon: Hand, words: "needs you", tone: "text-warning font-semibold" },
  done: { Icon: CircleCheck, words: "done", tone: "text-success" },
  failed: { Icon: CircleX, words: "failed", tone: "text-error" },
  stopped: { Icon: CircleSlash, words: "stopped", tone: "text-base-content/65" },
};

const ROW = "p-2 rounded-lg bg-base-100/80 border border-base-content/[0.05] text-[11px] flex items-start gap-2 text-base-content/80";
const OPENS = "outline-none transition-colors hover:text-base-content focus-visible:ring-2 focus-visible:ring-primary/50";

/**
 * How a mission stands, from its row: the daemon's own reading, or, from a daemon before it, what the row's older fields
 * say.
 */
export function standingOfRow(job: RunningJob): MissionRowState {
  return job.mission?.state ?? (job.draft ? "draft" : job.state === "needs you" ? "needs you" : "working");
}

/**
 * The words after its state, and what its clock shows: its time at work, from the daemon's reading and run on while
 * it is at work; until it tries its model again, while it is held up. `since` is how long ago that reading came.
 */
export function missionClock(job: RunningJob, since: number, format: (ms: number) => string): { more: string; clock: string } {
  const stands = standingOfRow(job);
  const worked = job.mission?.workedMs;
  const clock = worked === undefined ? "" : format(worked + (MARK[stands].runs ? Math.max(0, since) : 0));
  if (stands === "held up" && job.mission?.retryInMs !== undefined) {
    const left = job.mission.retryInMs - Math.max(0, since);
    return { more: left > 0 ? `, tries again in ${format(left)}` : ", tries again now", clock };
  }
  if (stands === "queued" && job.mission?.queuedFor) return { more: `: ${job.mission.queuedFor}`, clock };
  return { more: "", clock };
}

export function MissionRow({ job, now, format }: { job: RunningJob; now: number; format: (ms: number) => string }) {
  // When this reading came: a new poll hands a new row, and the clock runs on from there.
  const read = useRef({ job, at: Date.now() });
  if (read.current.job !== job) read.current = { job, at: Date.now() };
  const stands = standingOfRow(job);
  const mark = MARK[stands];
  const { more, clock } = missionClock(job, now - read.current.at, format);
  return (
    <Row id={job.id} stands={stands}>
      <mark.Icon size={13} className={`mt-0.5 shrink-0 ${stands === "working" ? "animate-spin text-primary" : mark.tone}`} aria-label={mark.words} />
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-baseline gap-x-1.5">
          <span className="font-semibold">Mission</span>
          <span className={mark.tone}>
            {mark.words}
            {more}
          </span>
        </span>
        <span className="block truncate text-base-content/70" title={job.command}>
          {job.command}
        </span>
      </span>
      {clock ? (
        <span className="mt-0.5 shrink-0 font-mono text-[10px] text-base-content/65" data-clock={mark.runs ? "runs" : "still"}>
          {clock}
        </span>
      ) : null}
    </Row>
  );
}

/** The whole row is the link to its page: a row of a list is one thing to press. */
function Row({ id, stands, children }: { id: string; stands: MissionRowState; children: ReactNode }) {
  return (
    <Link to="/missions/$missionId" params={{ missionId: id }} title="Open its page" className={`${ROW} ${OPENS}`} data-waiting={id} data-state={stands}>
      {children}
    </Link>
  );
}
