/**
 * An agent at work, in one line: what it is doing now, how many steps it has taken and for how long — "exec df -h ·
 * 9 steps · 42s". The steps still arrive as they happen; the line shows the newest, and a press opens the whole list
 * (`StepFeed`) under it, another closes it. A turn of forty calls used to fill the screen while it ran; the answer it
 * was writing is what a person waits for.
 *
 * The line keeps its height whatever it says, and the count and the clock keep their width, so nothing below it moves
 * while it streams.
 */

import { useId, useState } from "react";
import { ChevronDown } from "lucide-react";
import type { LiveTurn, TurnStep } from "@nouride/wire";
import { StepFeed } from "@/commons/components/turns/Steps";
import { countedSteps, formatElapsed, newestStep, openCall } from "@/commons/lib/steps";
import { cn } from "@/commons/lib/utils";

/**
 * How long a call runs before the line says for how long it has: under it, the turn's clock says enough. A download
 * or a server a coding CLI left at work ran for minutes with the line saying "Bash" and nothing else.
 */
const LONG_STEP_MS = 10_000;

/**
 * What the line says the agent is doing: its newest call, how long it has run once that is long (`ran`, never cut with
 * the call's text: a long command hid it), and the last line that call printed where the daemon has one of it
 * (`LiveTurn.output`).
 */
function doingNow(steps: TurnStep[], elapsedMs: number, output: LiveTurn["output"], asked: boolean): { text: string; ran: string | null; printed: string | null } {
  const open = openCall(steps, elapsedMs, asked);
  if (!open || (open.forMs !== null && open.forMs < LONG_STEP_MS)) return { text: newestStep(steps, asked), ran: null, printed: null };
  const printed = output && open.callId === output.callId ? output.line : null;
  return { text: open.text, ran: open.forMs === null ? null : formatElapsed(open.forMs), printed };
}

/** `asked`: whether somebody is asked for a yes in its chat now (`useAskedIn`). */
export function LiveStepLine({ steps, elapsedMs, running, output, asked }: { steps: TurnStep[]; elapsedMs: number; running: boolean; output?: LiveTurn["output"]; asked: boolean }) {
  const [open, setOpen] = useState(false);
  const list = useId();
  const counted = countedSteps(steps).length;
  const now = running ? doingNow(steps, elapsedMs, output, asked) : null;
  return (
    <div className="flex w-full max-w-xl flex-col gap-2">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={list}
        onClick={() => setOpen((was) => !was)}
        className="flex h-11 max-w-full items-center gap-2.5 self-start rounded-xl border border-base-content/[0.1] bg-base-100 px-3 text-[13px] text-base-content outline-none transition-colors hover:bg-base-200/60 focus-visible:ring-2 focus-visible:ring-secondary/60 sm:h-10"
      >
        <span aria-hidden="true" className={cn("size-2 shrink-0 rounded-full text-success", running ? "halo animate-pulse bg-success" : "bg-success/70")} />
        <span className="sr-only">{running ? "Working:" : "Finished:"}</span>
        <span className="min-w-0 truncate font-semibold">{now ? now.text : "Finished"}</span>
        {now?.ran ? <span className="shrink-0 font-semibold tabular-nums">· for {now.ran}</span> : null}
        <span className="shrink-0 tabular-nums text-base-content/65">
          · {counted} {counted === 1 ? "step" : "steps"} · {formatElapsed(elapsedMs)}
        </span>
        <span className="hidden shrink-0 font-semibold text-secondary sm:inline">{open ? "Hide steps" : "Show steps"}</span>
        <ChevronDown size={16} aria-hidden="true" className={cn("shrink-0 text-secondary transition-transform duration-150", open && "rotate-180")} />
      </button>
      {now?.printed ? (
        <p className="max-w-full self-start truncate px-3 font-mono text-xs text-base-content/65" title={now.printed}>
          <span className="sr-only">Last line printed: </span>
          {now.printed}
        </p>
      ) : null}
      <div id={list} hidden={!open}>
        {open ? <StepFeed steps={steps} elapsedMs={elapsedMs} running={running} bare /> : null}
      </div>
    </div>
  );
}
