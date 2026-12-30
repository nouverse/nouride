/**
 * What the conversation has running or waiting: the agents and helpers a turn asked, from the first second, the
 * background work started from it (a command, a server), and its missions. One strip, above the composer.
 *
 * An ask was a step of the asking turn for its first 45 seconds, and this strip showed it only once it moved to the
 * background: the person saw the asking agent at work, not that it waited on Nox, on what, or that Nox needed them. Each
 * row says who or what, what it was given, since when and how it stands, opens its own page, and has its own Stop. The
 * daemon is asked what this conversation has running, so it is also true after a reload, in a second tab, and for work
 * started from Telegram.
 *
 * A server and a mission were known in the chat only by the agent's own words, while the Agents page counted them. A
 * server is a row that says it serves until stopped; a mission is a row by its name. What the same agent runs from
 * another conversation is one row at the foot, a number and a way to Work: its command or its goal is that chat's.
 *
 * Its line folds the list away, as a finished job's steps fold, and the list starts folded: several long commands took
 * the conversation's screen for as long as they ran, and a script written inline filled it for the seconds it ran,
 * then went. Opened, a command is one cut line (`commandLine`); its page has it whole.
 */

import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { Bot, ChevronDown, ChevronRight, ChevronUp, Layers, Loader2, MessagesSquare, Server, Square, Terminal } from "lucide-react";
import type { RunningJob, WaitState } from "@nouride/wire";
import { AgentAvatar } from "@/commons/components/agents/AgentAvatar";
import { useConfirm, type ConfirmRequest } from "@/commons/components/ui/confirm";
import { useAgentFace } from "@/commons/hooks/use-agent-face";
import { commandLine } from "@/commons/lib/job-words";
import { formatDuration } from "@/commons/lib/steps";
import { AskBrief } from "./AskBrief";
import { MissionRow, standingOfRow } from "./MissionRow";

const plural = (count: number, one: string, many = `${one}s`) => (count === 1 ? one : many);

/** An answer is waited for from an agent asked and from a helper; a command is background work. */
const answers = (job: RunningJob) => job.kind === "ask" || job.kind === "helper";
/** A command a coding CLI left running, its line shown as one. Not a helper the CLI started itself, a helper's row. */
const cliCommand = (job: RunningJob) => job.cli !== undefined && job.kind !== "helper";
const mission = (job: RunningJob) => job.kind === "mission";
const open = (job: RunningJob) => job.state !== "done" && job.state !== "failed";

/** Something here is at work, so the line turns: a draft, a paused mission or one that ended does not. */
const moves = (jobs: readonly RunningJob[]) => jobs.some((job) => (mission(job) ? standingOfRow(job) === "working" : open(job)));

/** The words for what the same agent runs from other chats: beside this chat's own, or alone. */
const elsewhereWords = (elsewhere: number, alone: boolean) => `${elsewhere} ${alone ? "running" : "more"} from other chats`;

/**
 * The strip's line: what is waited for, the commands, the servers and the missions, then how many need the person, then
 * what runs from other chats (`more`), which is all of the line where this chat has nothing of its own.
 */
export function waitLine(jobs: readonly RunningJob[], elsewhere = 0): { words: string; needsYou: number; more: string } {
  const waiting = jobs.filter((job) => answers(job) && open(job)).length;
  const missions = jobs.filter(mission).length;
  const servers = jobs.filter((job) => job.service).length;
  const commands = jobs.filter((job) => !answers(job) && !mission(job) && !job.service).length;
  const parts = [
    ...(waiting > 0 ? [`Waiting for ${waiting} ${plural(waiting, "answer")}`] : []),
    ...(commands > 0 ? [`${commands} background ${plural(commands, "job")} running`] : []),
    ...(servers > 0 ? [`${servers} ${plural(servers, "server")} running`] : []),
    ...(missions > 0 ? [`${missions} ${plural(missions, "mission")}`] : []),
  ];
  // Every answer in and the turn still writing: the done rows are still listed, so the line says so.
  if (parts.length === 0 && jobs.length > 0) parts.push("Answers in");
  const words = parts.join(", ");
  return {
    words: words.charAt(0).toUpperCase() + words.slice(1),
    needsYou: jobs.filter((job) => job.state === "needs you").length,
    more: elsewhere > 0 ? elsewhereWords(elsewhere, jobs.length === 0) : "",
  };
}

/** Since when, in the largest two parts that say it: a server serves for days, and "4320m 12s" is not read. */
function since(ms: number): string {
  const minutes = Math.floor(Math.round(ms / 1000) / 60);
  if (minutes < 60) return formatDuration(ms);
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours}h ${minutes % 60}m` : `${Math.floor(hours / 24)}d ${hours % 24}h`;
}

/**
 * What a row's Stop asks first. One press ended a command that had run for an hour: the question says what ends, and
 * what is kept. A mission has no Stop here: its row opens its page, where it is stopped (`MissionRow`).
 */
function stopQuestion(job: RunningJob, who: string | null): ConfirmRequest {
  if (job.service) return { title: "Stop this server?", body: "It stops serving now. Whatever was open on it stops answering.", confirmLabel: "Stop it" };
  if (answers(job)) return { title: `Stop ${who}?`, body: "Its work on this ends where it is. The agent that asked goes on without its answer.", confirmLabel: "Stop it" };
  return { title: "Stop this command?", body: "It ends where it is. What it printed so far stays on its page.", confirmLabel: "Stop it" };
}

/**
 * The strip's line, in the words of a sentence: in capitals and a monospace face it was a label, and the widest thing in a
 * phone's chat. A finger's height on a phone.
 */
const LINE = "inline-flex min-h-8 max-sm:min-h-11 flex-wrap items-center gap-x-2 rounded-lg text-left text-xs font-semibold text-base-content/65";
const ROW = "p-2 rounded-lg bg-base-100/80 border border-base-content/[0.05] text-[11px] flex gap-2 text-base-content/80";
/** What opens a page when pressed: lit as a list's row is, and ringed when the keyboard is on it. */
const OPENS = "outline-none transition-colors hover:text-base-content focus-visible:ring-2 focus-visible:ring-primary/50";

export function JobStrip({ jobs, elsewhere = 0, onStop }: { jobs: RunningJob[]; elsewhere?: number; onStop?: (job: RunningJob) => void }) {
  const [now, setNow] = useState(() => Date.now());
  const [shown, setShown] = useState(false);
  const { ask, dialog } = useConfirm();
  useEffect(() => {
    if (jobs.length === 0) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [jobs.length]);

  if (jobs.length === 0 && elsewhere === 0) return null;
  const line = waitLine(jobs, elsewhere);
  /** Asked once, then stopped: whether it went ahead, so the row's button waits for the row to go. */
  const stop = onStop
    ? async (job: RunningJob, who: string | null) => {
        const yes = await ask(stopQuestion(job, who));
        if (yes) onStop(job);
        return yes;
      }
    : undefined;

  // Nothing of this chat's own: there is nothing to unfold here, and the line is the way to Work itself.
  if (jobs.length === 0) {
    return (
      <div className="w-full max-w-xl" data-waiting-strip="">
        <Link to="/work" className={`${LINE} ${OPENS}`} data-elsewhere={elsewhere}>
          <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-success ring-[3px] ring-success/20" />
          {line.more}
          <span className="inline-flex items-center text-secondary">
            · Open Work
            <ChevronRight size={12} aria-hidden="true" />
          </span>
        </Link>
      </div>
    );
  }

  return (
    <div className="w-full max-w-xl space-y-1.5" data-waiting-strip="">
      <button type="button" aria-expanded={shown} onClick={() => setShown((was) => !was)} className={`${LINE} hover:text-base-content`}>
        {moves(jobs) ? <Loader2 size={11} className="animate-spin text-primary" /> : <Layers size={11} className="text-base-content/40" aria-hidden="true" />}
        {line.words}
        {line.needsYou > 0 ? <span className="text-warning">· {line.needsYou} {plural(line.needsYou, "needs", "need")} you</span> : null}
        {line.more ? <span>{line.words ? `· ${line.more}` : line.more}</span> : null}
        {shown ? <ChevronUp size={12} aria-hidden="true" /> : <ChevronDown size={12} aria-hidden="true" />}
      </button>
      {shown && jobs.map((job) => (mission(job) ? <MissionRow key={job.id} job={job} now={now} format={since} /> : <WaitRow key={job.id} job={job} now={now} {...(stop ? { onStop: stop } : {})} />))}
      {shown && elsewhere > 0 ? (
        <Link to="/work" className={`${ROW} ${OPENS} items-center`} data-elsewhere={elsewhere}>
          <Layers size={13} className="shrink-0 text-base-content/40" aria-hidden="true" />
          <span className="min-w-0 flex-1">{elsewhereWords(elsewhere, jobs.length === 0)}</span>
          <span className="shrink-0 font-semibold">Open Work</span>
          <ChevronRight size={12} className="shrink-0 text-base-content/40" aria-hidden="true" />
        </Link>
      ) : null}
      {dialog}
    </div>
  );
}

const STATE: Record<WaitState, { words: string; tone: string }> = {
  working: { words: "working", tone: "text-base-content/65" },
  "needs you": { words: "needs you", tone: "text-warning font-semibold" },
  done: { words: "done", tone: "text-success" },
  failed: { words: "failed", tone: "text-error" },
};

/** How a job's row stands, in its words. A server is at work for as long as it is there, so its words say what ends it. */
function standing(job: RunningJob): { key: string; words: string; tone: string } {
  if (job.service) return { key: "working", words: "serves until stopped", tone: "text-base-content/65" };
  if (cliCommand(job)) return { key: "working", words: "left running", tone: "text-base-content/65" };
  const state = job.state ?? "working";
  return { key: state, ...STATE[state] };
}

/** The page a job's row opens. One a turn still waits on is that turn's step, with no page yet. What a coding app left running has one too. */
function Opens({ job, children }: { job: RunningJob; children: ReactNode }) {
  const shape = "flex min-w-0 flex-1 items-start gap-2 rounded-md";
  if (job.waited) return <div className={shape}>{children}</div>;
  return (
    <Link to="/jobs/$jobId" params={{ jobId: job.id }} title="Open its page" className={`${shape} ${OPENS}`}>
      {children}
      <ChevronRight size={12} className="mt-0.5 shrink-0 text-base-content/40" aria-hidden="true" />
    </Link>
  );
}

function WaitRow({ job, now, onStop }: { job: RunningJob; now: number; onStop?: (job: RunningJob, who: string | null) => Promise<boolean> }) {
  const [stopping, setStopping] = useState(false);
  const face = useAgentFace(job.kind === "ask" ? job.agentId : undefined);
  const stands = standing(job);
  const who = job.kind === "ask" ? (face?.name ?? job.agentId ?? "Another agent") : job.kind === "helper" ? (job.cli ? `${job.cli}'s helper` : "Helper") : job.service ? "Server" : (job.cli ?? null);
  // Not where the daemon said its stop would be refused: a button that does nothing reads as a fault.
  const stoppable = onStop && open(job) && job.stoppable !== false;
  const given = job.task ?? job.command;
  // What one agent asked another is read whole, under the row's line, folded: never as a cut line alone (`AskBrief`).
  const asked = job.kind === "ask";
  return (
    <div
      className={`${ROW} flex-col`}
      data-waiting={job.id}
      data-state={stands.key}
      style={face?.tint ? ({ "--agent-tint": face.tint } as CSSProperties) : undefined}
    >
      <div className="flex w-full items-start gap-2">
        <Opens job={job}>
          {job.kind === "ask" && face?.look ? (
            <span aria-hidden="true" className="shrink-0">
              <AgentAvatar look={face.look} name="" size="xxs" />
            </span>
          ) : job.kind === "helper" ? (
            <Bot size={13} className="shrink-0 mt-0.5 text-base-content/40" aria-label="helper" />
          ) : job.kind === "ask" ? (
            <MessagesSquare size={13} className="shrink-0 mt-0.5 text-base-content/40" aria-label="another agent, asked" />
          ) : job.service ? (
            <Server size={13} className="shrink-0 mt-0.5 text-base-content/40" aria-label="server" />
          ) : (
            <Terminal size={13} className="shrink-0 mt-0.5 text-base-content/40" />
          )}
          {who ? (
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-baseline gap-x-1.5">
                <span className="font-semibold text-[color:var(--agent-tint,var(--color-base-content))]">{who}</span>
                <span className={stands.tone}>{stands.words}</span>
              </span>
              {asked ? null : (
                <span className={job.service || cliCommand(job) ? "block break-all font-mono leading-relaxed" : "block truncate text-base-content/70"} title={given}>
                  {job.service || cliCommand(job) ? commandLine(given) : given}
                </span>
              )}
            </span>
          ) : (
            <span className="min-w-0 flex-1 break-all font-mono leading-relaxed" title={job.command}>
              {commandLine(job.command)}
            </span>
          )}
          <span className="shrink-0 font-mono text-[10px] text-base-content/65 mt-0.5">{since(Math.max(0, now - job.startedAt))}</span>
        </Opens>
        {stoppable ? (
          <button
            type="button"
            disabled={stopping}
            aria-label={job.service ? "Stop this server" : who ? `Stop ${who}` : "Stop this job"}
            title="Stop"
            onClick={() => void onStop(job, who).then((yes) => setStopping(yes))}
            className="btn btn-ghost btn-xs btn-square -my-1 shrink-0 text-base-content/65 hover:text-error max-sm:btn-sm"
          >
            <Square size={11} className="fill-current" aria-hidden="true" />
          </button>
        ) : null}
      </div>
      {asked ? <AskBrief text={given} /> : null}
    </div>
  );
}
