/**
 * The plan beside the chat (0.8.0): the checklist the agent keeps for this conversation, above the composer — read
 * only, the agent's to keep.
 *
 * Nobody saw a plan unless they opened the Notes drawer, so a person waiting on long work saw a spinner and nothing of
 * how far along it was. One line — how many steps are done and the one in hand — and the whole plan a press away. A
 * finished plan is let go when its turn ends (`settleNotes`), and the strip with it.
 *
 * The missions this conversation started had a line each here too. They are rows of what the conversation has running
 * now (`Jobs.tsx`), beside its background work, each with its Stop: one list says what runs, and this is the plan alone.
 */

import { useState } from "react";
import { ChevronDown, ChevronUp, ListChecks } from "lucide-react";
import type { NotesPlan } from "@nouride/wire";
import { stepsDone } from "@/commons/lib/notes";
import { PlanSteps } from "./PlanSteps";

/**
 * The strip's line: the press lights the whole line with room around its words, as a list's rows do. Lit flush to
 * the icon and the last letter, it looked like a selection gone wrong.
 */
const LINE = "-mx-1.5 flex min-w-0 items-center gap-2 rounded-lg px-1.5 py-1 outline-none transition-colors hover:bg-base-200/60 focus-visible:ring-2 focus-visible:ring-primary/50";

export function PlanStrip({ plan }: { plan?: NotesPlan | undefined }) {
  const [open, setOpen] = useState(false);
  const steps = plan?.steps ?? [];
  if (!plan || steps.length === 0) return null;
  const active = steps.find((step) => step.state === "active");

  return (
    <div className="mx-3 mb-2 space-y-1 rounded-xl border border-base-content/[0.08] bg-base-100/80 px-3 py-2 text-xs">
      <button
        type="button"
        className={`${LINE} w-[calc(100%+0.75rem)] text-left`}
        aria-expanded={open}
        onClick={() => setOpen((was) => !was)}
      >
        <ListChecks size={14} aria-hidden="true" className="shrink-0 text-primary" />
        <span className="shrink-0 font-mono text-[10px] uppercase tracking-wider text-base-content/65">Plan</span>
        <span className="shrink-0 font-mono text-base-content/75">
          {stepsDone(steps)} of {steps.length}
        </span>
        {active && <span className="min-w-0 truncate text-base-content">{active.text}</span>}
        {open ? <ChevronUp size={14} aria-hidden="true" className="ml-auto shrink-0" /> : <ChevronDown size={14} aria-hidden="true" className="ml-auto shrink-0" />}
      </button>
      {open && <PlanSteps plan={plan} />}
    </div>
  );
}
