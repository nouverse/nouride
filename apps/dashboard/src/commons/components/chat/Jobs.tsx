/**
 * What the conversation waits on: the agents and helpers a turn asked, from the first second, and background work while
 * it runs. One strip, above the composer.
 *
 * An ask was a step of the asking turn for its first 45 seconds, and this strip showed it only once it moved to the
 * background: the person saw the asking agent at work, not that it waited on Nox, on what, or that Nox needed them. Each
 * row says who, what it was asked, how it stands, and has its own Stop. The daemon is asked what this conversation waits
 * on, so it is also true after a reload, in a second tab, and for work started from Telegram.
 *
 * Its line folds the list away, as a finished job's steps fold: several long commands took the conversation's screen
 * for as long as they ran.
 */

import { useEffect, useState, type CSSProperties } from "react";
import { Bot, ChevronDown, ChevronUp, Loader2, MessagesSquare, Square, Terminal } from "lucide-react";
import type { RunningJob, WaitState } from "@nouride/wire";
import { AgentAvatar } from "@/commons/components/agents/AgentAvatar";
import { useAgentFace } from "@/commons/hooks/use-agent-face";
import { formatDuration } from "@/commons/lib/steps";

const plural = (count: number, one: string, many = `${one}s`) => (count === 1 ? one : many);

/** An answer is waited for from an agent asked and from a helper; a command is background work. */
const answers = (job: RunningJob) => job.kind === "ask" || job.kind === "helper";
const open = (job: RunningJob) => job.state !== "done" && job.state !== "failed";

/** The strip's line: what is waited for, then the commands, then how many need the person. */
export function waitLine(jobs: readonly RunningJob[]): { words: string; needsYou: number } {
  const waiting = jobs.filter((job) => answers(job) && open(job)).length;
  const commands = jobs.filter((job) => !answers(job)).length;
  const parts = [
    ...(waiting > 0 ? [`Waiting for ${waiting} ${plural(waiting, "answer")}`] : []),
    ...(commands > 0 ? [`${commands} background ${plural(commands, "job")} running`] : []),
  ];
  // Every answer in and the turn still writing: the done rows are still listed, so the line says so.
  if (parts.length === 0) parts.push("Answers in");
  const words = parts.join(", ");
  return { words: words.charAt(0).toUpperCase() + words.slice(1), needsYou: jobs.filter((job) => job.state === "needs you").length };
}

export function JobStrip({ jobs, onStop }: { jobs: RunningJob[]; onStop?: (job: RunningJob) => void }) {
  const [now, setNow] = useState(() => Date.now());
  const [shown, setShown] = useState(true);
  useEffect(() => {
    if (jobs.length === 0) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [jobs.length]);

  if (jobs.length === 0) return null;
  const line = waitLine(jobs);

  return (
    <div className="w-full max-w-xl space-y-1.5" data-waiting-strip="">
      <button
        type="button"
        aria-expanded={shown}
        onClick={() => setShown((was) => !was)}
        className="inline-flex min-h-8 items-center gap-2 rounded-lg text-[10px] font-bold uppercase tracking-wider text-base-content/65 font-mono hover:text-base-content"
      >
        <Loader2 size={11} className="animate-spin text-primary" />
        {line.words}
        {line.needsYou > 0 ? <span className="text-warning">· {line.needsYou} {plural(line.needsYou, "needs", "need")} you</span> : null}
        {shown ? <ChevronUp size={12} aria-hidden="true" /> : <ChevronDown size={12} aria-hidden="true" />}
      </button>
      {shown && jobs.map((job) => <WaitRow key={job.id} job={job} now={now} {...(onStop ? { onStop } : {})} />)}
    </div>
  );
}

const STATE: Record<WaitState, { words: string; tone: string }> = {
  working: { words: "working", tone: "text-base-content/65" },
  "needs you": { words: "needs you", tone: "text-warning font-semibold" },
  done: { words: "done", tone: "text-success" },
  failed: { words: "failed", tone: "text-error" },
};

function WaitRow({ job, now, onStop }: { job: RunningJob; now: number; onStop?: (job: RunningJob) => void }) {
  const [stopping, setStopping] = useState(false);
  const face = useAgentFace(job.kind === "ask" ? job.agentId : undefined);
  const state = job.state ?? "working";
  const who = job.kind === "ask" ? (face?.name ?? job.agentId ?? "Another agent") : job.kind === "helper" ? "Helper" : null;
  const stoppable = onStop && open(job);
  return (
    <div
      className="p-2 rounded-lg bg-base-100/80 border border-base-content/[0.05] text-[11px] flex items-start gap-2 text-base-content/80"
      data-waiting={job.id}
      data-state={state}
      style={face?.tint ? ({ "--agent-tint": face.tint } as CSSProperties) : undefined}
    >
      {job.kind === "ask" && face?.look ? (
        <span aria-hidden="true" className="shrink-0">
          <AgentAvatar look={face.look} name="" size="xxs" />
        </span>
      ) : job.kind === "helper" ? (
        <Bot size={13} className="shrink-0 mt-0.5 text-base-content/40" aria-label="helper" />
      ) : job.kind === "ask" ? (
        <MessagesSquare size={13} className="shrink-0 mt-0.5 text-base-content/40" aria-label="another agent, asked" />
      ) : (
        <Terminal size={13} className="shrink-0 mt-0.5 text-base-content/40" />
      )}
      {who ? (
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-1.5">
            <span className="font-semibold text-[color:var(--agent-tint,var(--color-base-content))]">{who}</span>
            <span className={STATE[state].tone}>{STATE[state].words}</span>
          </span>
          <span className="block truncate text-base-content/70" title={job.task ?? job.command}>
            {job.task ?? job.command}
          </span>
        </span>
      ) : (
        <span className="min-w-0 flex-1 break-all font-mono leading-relaxed">{job.command}</span>
      )}
      <span className="shrink-0 font-mono text-[10px] text-base-content/65 mt-0.5">{formatDuration(Math.max(0, now - job.startedAt))}</span>
      {stoppable ? (
        <button
          type="button"
          disabled={stopping}
          aria-label={who ? `Stop ${who}` : "Stop this job"}
          title="Stop"
          onClick={() => {
            setStopping(true);
            onStop(job);
          }}
          className="btn btn-ghost btn-xs btn-square -my-1 shrink-0 text-base-content/65 hover:text-error max-sm:btn-sm"
        >
          <Square size={11} className="fill-current" aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}
