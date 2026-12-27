/**
 * Picking several agents: the ones picked as chips, each with its face and a way to take it off, and the same list
 * with a field to type a name into (`AgentSelect`) for the next one. A room's form had checkboxes, the memory graph a
 * list of ticks, a connector and a collection chips to press: four controls for one question, and none of them found an
 * agent by typing.
 *
 * The list offers only the agents not picked yet, so a press always adds one. With none picked, `none` says what that
 * means for the place it is in: a filter's "All agents", a form's "Nobody yet". Where there must be some (`least`), the
 * last of them have no way off; for a reader who changes nothing (no `onChange`) it is the chips alone.
 */

import { X } from "lucide-react";
import { cn } from "@/commons/lib/utils";
import { AgentFace, AgentSelect, type AgentPick } from "./AgentSelect";

export function AgentMultiSelect({
  label,
  picks,
  selected,
  onChange,
  none,
  least = 0,
  add = "Add an agent",
  disabled = false,
  small = false,
  className,
}: {
  /** What is being picked, as the group and its list are named: "Agents in this room". */
  label: string;
  picks: readonly AgentPick[];
  /** The picked agents' ids, in the order they were picked. */
  selected: readonly string[];
  onChange: ((next: string[]) => void) | undefined;
  /** Said in place of the chips while none is picked. */
  none?: string;
  /** How few may be left: with no more than these picked, none can be taken off. */
  least?: number;
  /** The list's button: what a press on it does. */
  add?: string;
  disabled?: boolean;
  small?: boolean;
  className?: string;
}) {
  const left = picks.filter((pick) => !selected.includes(pick.value));
  // One picked that the list no longer has (an agent deleted since) is still shown, so it can be taken off.
  const chosen = selected.map((id) => picks.find((pick) => pick.value === id) ?? { value: id, name: id });
  return (
    <div role="group" aria-label={label} className={cn("flex flex-wrap items-center gap-1.5", className)} data-agent-multi={label}>
      {chosen.length === 0 && none ? <span className="text-xs text-base-content/65">{none}</span> : null}
      {chosen.map((pick) => (
        <span key={pick.value} className="flex min-h-8 items-center gap-1.5 rounded-full border border-base-content/10 bg-base-100 py-0.5 pl-1 pr-1 text-xs font-medium by-finger:min-h-11 by-finger:pl-2.5 by-finger:text-sm" data-agent-chip={pick.value}>
          <AgentFace pick={pick} />
          <span className="max-w-40 truncate last:mr-2">{pick.name}</span>
          {onChange && selected.length > least ? (
            <button type="button" className="btn btn-ghost btn-xs btn-circle by-finger:-my-1 by-finger:-mr-1 by-finger:size-11 by-finger:[&>svg]:size-4" disabled={disabled} aria-label={`Take ${pick.name} off`} onClick={() => onChange(selected.filter((id) => id !== pick.value))}>
              <X size={12} aria-hidden="true" />
            </button>
          ) : null}
        </span>
      ))}
      {onChange && left.length > 0 ? <AgentSelect label={add} picks={left} value="" placeholder={add} small={small} disabled={disabled} className="w-auto" onChange={(id) => onChange([...selected, id])} /> : null}
    </div>
  );
}
