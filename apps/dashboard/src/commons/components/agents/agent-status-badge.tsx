/**
 * What an agent is doing, as the one pill every place draws it with: a dot and a word, five states. Working, Waiting
 * for you, Idle, Asleep, and Unavailable for one that could not work if asked, whatever else it is.
 *
 * What waits for a person beside that is a mark of its own next to the pill (`NeedsMark`): an agent at work with a
 * question open is both. The pill is "Waiting for you" only for one with nothing else going on.
 *
 * It was a shape for each place: a badge and a second badge beside it on the Agents list, coloured words in a chat's
 * header, a line of symbols under the office. The same agent read as three things on three pages. The Agents list,
 * a chat's header and an agent's card all draw this now, from `/status`'s `activity`;
 * Home's chips, with no room for the word, draw its dot.
 */

import type { AgentSummary } from "@nouride/wire";
import { plural } from "@/commons/lib/format";
import { cn } from "@/commons/lib/utils";

export type AgentState = "working" | "waiting" | "idle" | "asleep" | "unavailable";

/** The five, in the order the Agents filter, the office's legend, lists them. */
export const AGENT_STATES: readonly AgentState[] = ["working", "waiting", "idle", "asleep", "unavailable"];

export const STATE_WORDS: Record<AgentState, string> = {
  working: "Working",
  waiting: "Waiting for you",
  idle: "Idle",
  asleep: "Asleep",
  unavailable: "Unavailable",
};

/**
 * Working is lavender (`secondary`). It was `primary`, the peach, which by night sits a few shades from the error's
 * red: an agent at work and one that cannot work read as the same pill.
 */
const LOOK: Record<AgentState, { pill: string; dot: string }> = {
  working: { pill: "bg-secondary/12 text-secondary", dot: "bg-secondary ring-[3px] ring-secondary/20" },
  waiting: { pill: "bg-warning/12 text-warning", dot: "bg-warning" },
  idle: { pill: "bg-success/10 text-success", dot: "bg-success" },
  asleep: { pill: "bg-base-content/[0.06] text-base-content/70", dot: "bg-base-content/60" },
  unavailable: { pill: "bg-error/10 text-error", dot: "bg-error" },
};

const sentence = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);

/** Which of the five an agent is in, as the pill says it. */
export interface AgentStateNow {
  state: AgentState;
  /** The line that says more on a pointer's rest: where it works, what waits, why it cannot. */
  title: string;
  /** What is worth saying beside the pill where there is room for words: the same, without what the pill's word says already. */
  detail?: string;
  /** What waits for a person while it is in another state than waiting: what the mark beside the pill says. */
  needs?: Needs;
}

/** What of an agent's waits for a person: how many things, and which. */
export interface Needs {
  count: number;
  /** "1 approval, 2 missions". */
  said: string;
}

type Doing = Pick<AgentSummary, "state" | "activity">;

export function needsOf({ activity }: Doing): Needs | undefined {
  const [approvals, missions] = [activity?.waiting ?? 0, activity?.missionsWaiting ?? 0];
  if (approvals + missions === 0) return undefined;
  return { count: approvals + missions, said: [approvals > 0 ? plural(approvals, "approval") : "", missions > 0 ? plural(missions, "mission") : ""].filter(Boolean).join(", ") };
}

/** "1 needs you", the mark's words. */
export const needsWords = ({ count }: Needs): string => `${count} ${count === 1 ? "needs" : "need"} you`;

/** The missions somebody paused, said quietly after what the agent does: they wait on nobody. */
export function pausedSaid({ activity }: Doing): string {
  const paused = activity?.missionsPaused ?? 0;
  return paused > 0 ? `${plural(paused, "mission")} paused` : "";
}

/** Its state, with what waits for a person beside it. */
export function agentState(agent: Doing): AgentStateNow {
  const now = stateNow(agent);
  const paused = pausedSaid(agent);
  const needs = now.state === "waiting" ? undefined : needsOf(agent);
  const detail = [now.detail, now.state === "unavailable" ? "" : paused].filter(Boolean).join(" · ");
  return { state: now.state, title: [now.title, paused].filter(Boolean).join(" · "), ...(detail ? { detail } : {}), ...(needs ? { needs } : {}) };
}

/** The states an agent is counted and listed under: its pill's, and Waiting for you too while something of its waits. */
export function statesOf(agent: Doing): AgentState[] {
  const { state, needs } = agentState(agent);
  return needs ? [state, "waiting"] : [state];
}

function stateNow(agent: Doing): Omit<AgentStateNow, "needs"> {
  const activity = agent.activity;
  // A row with no activity read yet says its pack's state alone.
  if (!activity) {
    if (agent.state === "running") return { state: "idle", title: "Awake, nothing running" };
    return agent.state === "error" ? { state: "unavailable", title: "Could not work if asked" } : { state: "asleep", title: "Takes no work from anywhere until someone wakes it" };
  }
  if (activity.unavailable) return { state: "unavailable", title: `Could not work if asked: ${activity.unavailable}`, detail: activity.unavailable };
  switch (activity.activity) {
    case "waiting": {
      const title = `${needsOf(agent)?.said ?? plural(0, "approval")} waiting on a person`;
      return { state: "waiting", title, detail: title };
    }
    case "working": {
      const title = sentence([activity.working.length > 0 ? `in ${plural(activity.working.length, "chat")}` : "", activity.jobs > 0 ? plural(activity.jobs, "background job") : "", (activity.missions ?? 0) > 0 ? `on ${plural(activity.missions ?? 0, "mission")}` : ""].filter(Boolean).join(", "));
      return { state: "working", title, ...(title ? { detail: title } : {}) };
    }
    case "asleep":
      return { state: "asleep", title: "Takes no work from anywhere until someone wakes it" };
    default:
      return { state: "idle", title: "Awake, nothing running" };
  }
}

/**
 * The pill itself, for a state said without an agent: a chat's header, where the conversation says it.
 * `compact` is the same pill a size down, for a small panel's bar where a name and it share fifty-six pixels.
 */
export function StatusPill({ state, title, compact, className }: { state: AgentState; title?: string | undefined; compact?: boolean | undefined; className?: string | undefined }) {
  return (
    <span
      className={cn("inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full font-semibold", compact ? "h-5 pl-1.5 pr-2 text-[11px]" : "h-[26px] pl-2 pr-2.5 text-xs", LOOK[state].pill, className)}
      title={title}
      data-agent-state={state}
    >
      <span className={cn("shrink-0 rounded-full", compact ? "size-1.5" : "size-2", LOOK[state].dot)} aria-hidden="true" />
      <span className="truncate" data-fit-whole="">{STATE_WORDS[state]}</span>
    </span>
  );
}

/** The pill's dot alone, its word said to a screen reader: where a chip has no room for the word. A second, amber one beside it: something of its waits for a person. */
export function StatusDot({ agent }: { agent: Doing }) {
  const { state, title, needs } = agentState(agent);
  const waits = needs ? needsWords(needs) : "";
  return (
    <span className="inline-flex shrink-0 gap-1" title={[`${STATE_WORDS[state]}: ${title}`, waits].filter(Boolean).join(" · ")} data-agent-state={state}>
      <span className={cn("size-2 rounded-full", LOOK[state].dot)} aria-hidden="true" />
      {needs ? <span className={cn("size-2 rounded-full", LOOK.waiting.dot)} aria-hidden="true" data-needs-dot="" /> : null}
      <span className="sr-only">{[STATE_WORDS[state], waits].filter(Boolean).join(", ")}</span>
    </span>
  );
}

export function AgentStatusBadge({ agent, className }: { agent: Doing; className?: string }) {
  const { state, title } = agentState(agent);
  return <StatusPill state={state} title={title} className={className} />;
}
