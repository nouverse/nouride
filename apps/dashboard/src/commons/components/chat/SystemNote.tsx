/**
 * A turn the daemon started, not a person.
 *
 * A finished background job wakes the agent by putting a message into the conversation. Drawn as a
 * user bubble — which is what happened before this — it reads as the operator asking about a job they
 * never mentioned. So it is marked as what it is, and the harness's own text is there to open if you
 * want to see exactly what the agent was told.
 *
 * Its reason is a sentence, written as one. In capitals and a monospace face it broke over three lines on a phone, with
 * "woke the agent" left on its own beside them; now the reason is the line, what came of it is the line under it, and
 * the chevron says it opens.
 */

import { useState } from "react";
import { Bot, CalendarClock, ChevronDown, Cog, Hourglass, KeyRound, MessageCircleQuestionMark, MessagesSquare, Play, RotateCw, Send, ShieldCheck, SquareTerminal, Target, Users } from "lucide-react";
import type { TurnCause } from "@nouride/wire";
import { pickedUp, systemHeading, systemOutcome } from "@/commons/lib/turn-display";

/** What woke it, at a glance: the same reasons `systemHeading` puts in words. */
function causeIcon(cause: TurnCause | undefined): typeof Cog {
  switch (cause?.via) {
    case "job completion":
      if (cause.asked || (cause.jobs?.length ?? 0) > 1) return MessagesSquare;
      return cause.helper ? Bot : SquareTerminal;
    case "mission word":
      return Target;
    case "job quiet":
      return Hourglass;
    case "ask update":
      return MessagesSquare;
    case "cli own words":
      return SquareTerminal;
    case "cli stopped":
      return RotateCw;
    case "group people":
      return Users;
    case "sign-in window closed":
      return KeyRound;
    case "schedule":
      return CalendarClock;
    case "shown answer":
      return MessageCircleQuestionMark;
    case "sent message":
      return Send;
    case "approval resumed":
      return ShieldCheck;
    default:
      return pickedUp(cause) ? Play : Cog;
  }
}

export function SystemNote({ text, cause }: { text: string; cause?: TurnCause | undefined }) {
  const [open, setOpen] = useState(false);
  // From why the daemon started it, never from its words — see `systemHeading`.
  const heading = systemHeading(cause);
  const Icon = causeIcon(cause);

  return (
    <div className="flex flex-col items-center w-full">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full max-w-sm min-h-13 items-center gap-2.5 rounded-2xl border border-base-content/[0.08] bg-base-200/70 py-2 pl-2 pr-3 text-left transition-colors hover:bg-base-300/70"
        data-system-note=""
      >
        <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-[10px] bg-secondary/15 text-secondary">
          <Icon size={16} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-[13px] font-semibold leading-snug text-base-content [overflow-wrap:anywhere]">{heading.charAt(0).toUpperCase() + heading.slice(1)}</span>
          <span className="text-xs leading-snug text-base-content/65">{systemOutcome(cause)}</span>
        </span>
        <ChevronDown size={16} aria-hidden="true" className={`shrink-0 text-base-content/50 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <pre className="mt-2 max-w-xl w-full whitespace-pre-wrap break-words text-[10px] leading-relaxed text-base-content/65 bg-base-200/40 border border-base-content/[0.06] rounded-xl p-3 font-mono max-h-64 overflow-y-auto">
          {text}
        </pre>
      )}
    </div>
  );
}
