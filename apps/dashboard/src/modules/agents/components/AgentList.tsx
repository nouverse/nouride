/**
 * The agents under the Office, in this account's order: **Pinned**, the orchestrator first and locked there, then the
 * agents it pinned, dragged by a grip into their order; and **Others**, A to Z. What is pinned here is who the office
 * seats and the order every list of agents this account sees follows (Chats, a picker, the @ menu), and it is nobody
 * else's: each account pins for itself.
 *
 * A row is three things to press, each its own: the grip that moves it, the line that opens what a person does with
 * the agent (its page first), and the pin, drawn between the agent's state and the line's arrow. On a phone the line
 * opens the agent's sheet instead. A fourth where something of the agent's waits for you beside its work: the mark by
 * its state, which goes there.
 *
 * While a filter or a search narrows the list the grips do nothing: a place among the rows shown is not a place among
 * the pinned.
 */

import type { ReactNode } from "react";
import { ChevronDown, Crown, GripVertical, Pin } from "lucide-react";
import type { Look } from "@/commons/cat/look";
import { AgentStatusBadge, agentState } from "@/commons/components/agents/agent-status-badge";
import { NeedsMark } from "@/commons/components/agents/NeedsMark";
import { ReorderList } from "@/commons/components/ui/ReorderList";
import { cn } from "@/commons/lib/utils";
import { statusOf } from "@/commons/office/lib/status";
import { AgentActions } from "./AgentActions";
import { AgentLine, type AgentRow } from "./AgentRows";

export interface Pinning {
  /** How many are pinned, of how many may be: every pinned agent, whatever the filter shows. */
  count: number;
  limit: number;
  /** A filter or a search narrows the list: nothing is dragged. */
  narrowed: boolean;
  onPin: (agentId: string, pinned: boolean) => void;
  /** Among the pinned, the orchestrator not counted: the one at `from` put at `to`. */
  onMove: (from: number, to: number) => void;
}

interface Shared {
  orchestrator: string | null;
  looks: Map<string, Look>;
  open: string | null;
  onOpen: (agentId: string | null) => void;
  /** A press opens the agent's sheet (a phone), not a part under the row. */
  sheet: boolean;
}

const nameOf = (row: AgentRow) => row.agent.displayName || row.agent.id;

function Heading({ title, more }: { title: string; more: string }) {
  return (
    <h2 className="mb-2 flex items-baseline gap-2 px-1 font-mono text-xs font-semibold tracking-wider text-base-content/65 uppercase">
      {title} <span className="font-sans font-medium tracking-normal normal-case">{more}</span>
    </h2>
  );
}

function PinButton({ row, pinned, full, onPin }: { row: AgentRow; pinned: boolean; /** Why it cannot be pressed: as many are pinned as may be. */ full?: string | undefined; onPin: Pinning["onPin"] }) {
  const words = `${pinned ? "Unpin" : "Pin"} ${nameOf(row)}`;
  return (
    <button
      type="button"
      className={cn("btn btn-ghost btn-square size-11 shrink-0 rounded-xl", pinned ? "text-secondary" : "text-base-content/65")}
      aria-pressed={pinned}
      aria-label={words}
      title={full ?? words}
      disabled={full !== undefined}
      onClick={() => onPin(row.agent.id, !pinned)}
      data-pin={row.agent.id}
    >
      <Pin size={17} aria-hidden="true" className={pinned ? "fill-current" : undefined} />
    </button>
  );
}

/** One agent's row: what stands in the grip's place, its line, its pin, and its part under it when it is open. */
function Row({ row, first, lead = false, grip, pin, shared }: { row: AgentRow; first: boolean; lead?: boolean; grip: ReactNode; pin: ReactNode; shared: Shared }) {
  const { agent, platforms } = row;
  const name = nameOf(row);
  const isOpen = shared.open === agent.id;
  const { needs } = agentState(agent);
  return (
    <div data-agent-row={agent.id} className={cn(!first && "border-t border-base-content/[0.06]", isOpen && "bg-secondary/[0.04]", lead && "bg-secondary/[0.03]")}>
      <div className="relative flex min-w-0 items-center gap-1 pr-1.5 pl-1 sm:pr-2.5 sm:pl-2">
        <span className="grid h-11 w-8 shrink-0 place-items-center">{grip}</span>
        {/* The line itself is the button, read as what it shows: a name of its own would hide the agent's state. */}
        <button
          type="button"
          className="group flex min-w-0 flex-1 items-center gap-3 py-2.5 pr-1 text-left"
          {...(shared.sheet ? { "aria-haspopup": "dialog" as const } : { "aria-expanded": isOpen })}
          title={agent.headline ? `${name}: ${agent.headline}` : name}
          onClick={() => shared.onOpen(isOpen ? null : agent.id)}
          data-agent-line
        >
          <AgentLine agent={agent} platforms={platforms} look={shared.looks.get(agent.id)} orchestrator={shared.orchestrator} pressed />
          {/* The pin's place, between the state and the arrow: the pin is drawn over it, and is no part of the line. */}
          {pin ? <span className="size-11 shrink-0" aria-hidden="true" data-pin-place /> : null}
          <ChevronDown size={16} className={cn("shrink-0 text-base-content/50 transition-transform group-hover:text-primary max-sm:hidden", isOpen && "rotate-180")} aria-hidden="true" />
        </button>
        {needs ? (
          // Over the place the line keeps for it, before the pill: the line is a button, and a button holds no link.
          <span className="pointer-events-none absolute inset-y-0 right-3.5 flex items-center gap-3 max-sm:hidden">
            <NeedsMark agent={agent} needs={needs} className="pointer-events-auto" />
            <span className="invisible" aria-hidden="true">
              <AgentStatusBadge agent={agent} />
            </span>
            {pin ? <span className="size-11 shrink-0" /> : null}
            <span className="w-4 shrink-0" />
          </span>
        ) : null}
        {pin ? <span className="absolute top-1/2 right-2.5 -translate-y-1/2 sm:right-[2.625rem]">{pin}</span> : null}
      </div>
      {isOpen && !shared.sheet ? (
        <div className="px-3 pb-3 sm:px-4 sm:pl-[6.75rem]">
          <AgentActions agent={agent} status={statusOf(agent)} />
        </div>
      ) : null}
    </div>
  );
}

const CARD = "overflow-hidden rounded-2xl border border-base-content/[0.08] bg-base-100 shadow-xs";

export function AgentList({ lead, pinned, others, pinning, ...shared }: Shared & { lead: AgentRow | undefined; pinned: AgentRow[]; others: AgentRow[]; pinning: Pinning }) {
  const full = pinning.count >= pinning.limit;
  const leadName = lead ? nameOf(lead) : "the orchestrator";
  const still = pinning.narrowed ? "Show every agent to change the order" : null;
  return (
    <div className="space-y-5" data-agent-rows>
      {lead || pinned.length > 0 ? (
        <section aria-label="Pinned agents" data-agents-pinned>
          <Heading title="Pinned" more={`${pinning.count} of ${pinning.limit}`} />
          <div className={CARD}>
            {lead ? (
              <Row
                row={lead}
                first
                lead
                shared={shared}
                grip={
                  <span className="text-secondary" title="The orchestrator is always first" data-lead-lock>
                    <Crown size={16} aria-label="Always first" />
                  </span>
                }
                pin={null}
              />
            ) : null}
            <ReorderList items={pinned} keyOf={(row) => row.agent.id} nameOf={nameOf} label="Pinned agents, in their order" disabled={still !== null} onMove={pinning.onMove}>
              {(row, index, grip) => (
                <Row
                  row={row}
                  first={!lead && index === 0}
                  shared={shared}
                  grip={
                    <button {...grip.handle} title={still ?? "Drag to reorder"} className={cn(grip.handle.className, "grid size-8 place-items-center rounded-lg text-base-content/65 hover:bg-base-content/[0.06] hover:text-base-content disabled:cursor-default disabled:opacity-40")} data-grip={row.agent.id}>
                      <GripVertical size={16} aria-hidden="true" />
                    </button>
                  }
                  pin={<PinButton row={row} pinned onPin={pinning.onPin} />}
                />
              )}
            </ReorderList>
          </div>
          {full ? (
            <p className="mt-2 px-1 text-sm text-warning" data-pins-full>
              {pinning.limit} pinned, as many as the office seats beside {leadName}. Unpin one to pin another.
            </p>
          ) : null}
        </section>
      ) : null}
      {others.length > 0 ? (
        <section aria-label="Other agents" data-agents-others>
          <Heading title="Others" more="A to Z" />
          <ul className={CARD}>
            {others.map((row, index) => (
              <li key={row.agent.id}>
                <Row
                  row={row}
                  first={index === 0}
                  shared={shared}
                  grip={null}
                  pin={<PinButton row={row} pinned={false} full={full ? `${pinning.limit} are pinned already: unpin one first` : undefined} onPin={pinning.onPin} />}
                />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
