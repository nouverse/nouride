/**
 * An agent's card, opened in a chat by a press on its cat, on its name over a message, or on its tag in a bubble: who
 * it is, what it is for, what it is doing now, and one button to its page. A chat showed a name and a colour, and
 * who that was, and whether it was at work elsewhere, was a trip to the Agents page and back.
 *
 * Under what was pressed from a tablet's width up and a sheet from the foot on a phone (`PopoverSheet`), closed by a
 * press outside it or by Escape. Opened by a press and never by a pointer's rest: a chat is read with the pointer
 * over it. Its state is the pill every list draws, read again every few seconds while the card is open, with where
 * the agent works and for how long, or when it last worked.
 */

import { useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import type { AgentSummary } from "@nouride/wire";
import { AgentAvatar } from "@/commons/components/agents/AgentAvatar";
import { OrchestratorChip } from "@/commons/components/agents/AgentName";
import { agentState, pausedSaid, StatusPill } from "@/commons/components/agents/agent-status-badge";
import { NeedsMark } from "@/commons/components/agents/NeedsMark";
import { PopoverSheet } from "@/commons/components/ui/PopoverSheet";
import { useAgentFace } from "@/commons/hooks/use-agent-face";
import { useNow } from "@/commons/hooks/use-now";
import { api } from "@/commons/lib/api";
import { ago, howLong, plural } from "@/commons/lib/format";
import { platformName } from "@/commons/lib/platform";
import { cn } from "@/commons/lib/utils";

/** How often an open card reads the agent's state again, and its clock moves. */
const LIVE_MS = 5_000;
/** A mission's own turns run in a chat of the mission's, which no person opens: said as the mission, not as a chat. */
const MISSION_CHATS = "web:mission";

const sentence = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);

/**
 * The words beside the card's pill: where it works and for how long ("In Telegram, 2 min"), what waits on a person,
 * why it cannot work, or when it last worked. The pill says the state; these never repeat it.
 */
export function cardWords(agent: Pick<AgentSummary, "state" | "activity">, now: number): string {
  const { state, title, detail } = agentState(agent);
  const activity = agent.activity;
  const paused = pausedSaid(agent);
  const quietly = (words: string) => [words, paused].filter(Boolean).join(" · ");
  if (!activity || state === "unavailable" || state === "waiting") return detail ? sentence(detail) : title;
  if (state === "working") {
    const chats = activity.working.filter((at) => at.gatewayId !== MISSION_CHATS);
    const where = chats.length === 1 ? `in ${chats[0]!.gatewayId.startsWith("web:") ? "the dashboard" : platformName(chats[0]!.gatewayId)}` : chats.length > 1 ? `in ${chats.length} chats` : "";
    const parts = [where, activity.jobs > 0 ? plural(activity.jobs, "background job") : "", (activity.missions ?? 0) > 0 ? `on ${plural(activity.missions ?? 0, "mission")}` : ""].filter(Boolean);
    const since = activity.workingSince;
    const words = sentence([...parts, ...(since ? [howLong(Math.max(0, now - since))] : [])].join(", "));
    return words ? quietly(words) : title;
  }
  if (state === "idle" && activity.lastWorkedAt) return quietly(`Last worked ${ago(activity.lastWorkedAt, now)}`);
  return title;
}

function Card({ agentId, onLeave }: { agentId: string; onLeave: () => void }) {
  // Asked again while the card is open: what it says of the agent is what the agent is doing now.
  const status = useQuery({ queryKey: ["status"], queryFn: api.status, refetchInterval: LIVE_MS });
  const now = useNow(LIVE_MS);
  const face = useAgentFace(agentId);
  const agent = status.data?.agents.find((one) => one.id === agentId);
  if (!agent) return null;
  const name = agent.displayName || agent.id;
  const { state, title, needs } = agentState(agent);
  return (
    <div className="w-full p-4 max-md:pt-1" data-agent-card={agent.id}>
      <div className="flex min-w-0 items-center gap-3">
        {face?.look ? <AgentAvatar look={face.look} name={name} size="md" className="shrink-0" /> : null}
        <div className="min-w-0">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            {/* A sheet's head says the name already: said once more here it would be read twice. */}
            <span className="truncate font-display text-[19px] leading-tight font-medium text-base-content max-md:hidden">{name}</span>
            {agent.id === status.data?.orchestrator ? <OrchestratorChip /> : null}
          </div>
          <span className="mt-0.5 block font-mono text-xs text-base-content/65">@{agent.id}</span>
        </div>
      </div>
      {agent.headline ? <p className="mt-3 text-sm leading-relaxed text-base-content/70">{agent.headline}</p> : null}
      <div className="mt-3 flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1.5 rounded-[14px] bg-base-200 px-3 py-2.5 max-md:bg-base-100" data-agent-card-state>
        <StatusPill state={state} title={title} />
        {needs ? <NeedsMark agent={agent} needs={needs} onGo={onLeave} /> : null}
        <span className="min-w-0 text-sm text-base-content/75">{cardWords(agent, now)}</span>
      </div>
      <Link to="/agents/$agentId" params={{ agentId: agent.id }} className="btn btn-secondary mt-3 h-11 w-full rounded-[14px] font-bold" onClick={onLeave}>
        Open {name}'s page <ArrowRight size={16} aria-hidden="true" />
      </Link>
    </div>
  );
}

/**
 * What a chat draws of an agent (its cat, its name, its tag), as the button that opens that agent's card. An agent
 * the box no longer has opens nothing: what it left in the chat stays as it was drawn.
 */
export function AgentCardButton({
  agentId,
  label,
  tag = false,
  className,
  style,
  children,
}: {
  agentId: string;
  /** Its name for whoever cannot see it, where what it holds is a picture. */
  label?: string;
  /** It is the agent's tag in someone's words, marked `data-agent-tag` as a tag always was. */
  tag?: boolean;
  className?: string;
  style?: CSSProperties | undefined;
  children: ReactNode;
}) {
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  // Nothing of the card is drawn for a tag nobody pressed: a conversation holds hundreds.
  const [pressed, setPressed] = useState(false);
  const status = useQuery({ queryKey: ["status"], queryFn: api.status });
  const agent = status.data?.agents.find((one) => one.id === agentId);
  const marks = tag ? { "data-agent-tag": agentId } : {};
  if (!agent) return <span className={className} style={style} {...marks}>{children}</span>;
  return (
    <>
      <button
        ref={anchor}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={label}
        className={cn("cursor-pointer text-left", className)}
        style={style}
        // Inside a link's words a press is the card's, not the link's.
        onClick={(event) => {
          event.preventDefault();
          setPressed(true);
          setOpen((was) => !was);
        }}
        data-agent-card-open={agentId}
        {...marks}
      >
        {children}
      </button>
      {pressed ? (
        <PopoverSheet open={open} onClose={() => setOpen(false)} anchor={anchor} label={agent.displayName || agent.id} width={320} align="start">
          <Card agentId={agentId} onLeave={() => setOpen(false)} />
        </PopoverSheet>
      ) : null}
    </>
  );
}
