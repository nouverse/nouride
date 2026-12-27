/**
 * The agents under the Office with what narrows and orders them: the tabs by state, the search, and the pins. A tab
 * and a search leave the list in its order; a pin, an unpin and a drag each send the whole list of pinned agents as
 * it stands after, drawn where it lands before the daemon has answered.
 *
 * The tabs are the Office's legend too: beside each state's word, the picture of how the room draws it.
 */

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { AgentSummary, StatusPayload } from "@nouride/wire";
import type { Look } from "@/commons/cat/look";
import { AGENT_STATES, statesOf, STATE_WORDS, type AgentState } from "@/commons/components/agents/agent-status-badge";
import { SearchInput } from "@/commons/components/ui/SearchInput";
import { Count, SegmentedTabs } from "@/commons/components/ui/SegmentedTabs";
import { ROW_SEARCH, StickyBar } from "@/commons/components/ui/StickyBar";
import { EmptyState, ErrorNote } from "@/commons/components/ui/ui";
import { listedWith, moved, pinSections } from "@/commons/lib/agent-order";
import { foundByWords } from "@/commons/lib/agent-words";
import { agentModel } from "@/commons/lib/agents";
import { api } from "@/commons/lib/api";
import { StatePicture } from "@/commons/office/components/StatePicture";
import { SHOWN_AS } from "@/commons/office/lib/state-picture";
import { AgentList } from "./AgentList";

type AgentFilter = "all" | AgentState;
/**
 * All, then the pill's five states in its own words and its order. Waiting for you has a tab of its own, where it was
 * counted under Working: a legend has every state's word beside its picture, and a row under a tab says that tab's word,
 * or has the mark of what waits beside another.
 */
const AGENT_FILTERS: { id: AgentFilter; label: string }[] = [{ id: "all", label: "All" }, ...AGENT_STATES.map((state) => ({ id: state, label: STATE_WORDS[state] }))];
/** The states whose count is coloured while anyone is in them: each waits on a person. */
const NEEDS_SOMEONE: readonly AgentFilter[] = ["waiting", "unavailable"];

/** Which tabs an agent is under: the one its pill says, and Waiting for you too while something of its waits (`statesOf`). */
function inFilter(agent: AgentSummary, filter: AgentFilter): boolean {
  return filter === "all" || statesOf(agent).includes(filter);
}

/**
 * How many of the others, A to Z, are drawn before "Show more", and how many more each press draws. Only while nothing
 * narrows the list: a tab or a search draws every agent it leaves, so the one looked for is never behind the button.
 */
const OTHERS_FIRST = 20;
const OTHERS_MORE = 15;

/** The presses that change the pins, as the page counts those not answered yet. */
const PINS = ["agent-pins"];

export function AgentsListed({
  agents,
  orchestrator,
  pins,
  looks,
  platformsOf,
  open,
  onOpen,
  sheet,
}: {
  /** Every agent, in this account's order. */
  agents: AgentSummary[];
  orchestrator: string | null;
  pins: StatusPayload["pins"];
  looks: Map<string, Look>;
  platformsOf: (agentId: string) => string[];
  open: string | null;
  onOpen: (agentId: string | null) => void;
  sheet: boolean;
}) {
  const queryClient = useQueryClient();
  const pin = useMutation({
    mutationKey: PINS,
    // One after another, in the order they were pressed: each is the whole list, so the last to arrive is what stays.
    scope: { id: "agent-pins" },
    mutationFn: (ids: string[]) => api.setAgentPins(ids),
    onMutate: async (ids) => {
      // A reading of the list still on its way holds the pins from before this press: it would draw them back.
      await queryClient.cancelQueries({ queryKey: ["status"] });
      // The agents in the order these pins give, too: the office and every list read that, and follow at once.
      queryClient.setQueryData<StatusPayload>(["status"], (was) => (was ? { ...was, pins: { ...was.pins, ids }, agents: listedWith(was.agents, was.orchestrator, ids) } : was));
    },
    // What the daemon says is what stays: a pin it refused goes back where it was. Read once the last press has been
    // answered: read after an earlier one, the list would be drawn without the presses still on their way.
    onSettled: () => (queryClient.isMutating({ mutationKey: PINS }) === 1 ? queryClient.invalidateQueries({ queryKey: ["status"] }) : undefined),
  });
  const [filter, setFilter] = useState<AgentFilter>("all");
  const counts = Object.fromEntries(AGENT_FILTERS.map((entry) => [entry.id, agents.filter((agent) => inFilter(agent, entry.id)).length])) as Record<AgentFilter, number>;
  // By its name, its id, what answers it or what it is for: with many agents, the one wanted is typed, not looked for.
  const [query, setQuery] = useState("");
  const listed = foundByWords(query, agents.filter((agent) => inFilter(agent, filter)), (agent) => [agent.displayName, agent.id, agent.headline, agentModel(agent)].filter(Boolean).join(" "));
  // The two lists, whole, and what of each the tab and the search leave.
  const sections = pinSections(agents, orchestrator, pins.ids);
  const rowOf = (agent: AgentSummary) => ({ agent, platforms: platformsOf(agent.id) });
  const shownOf = (list: AgentSummary[]) => list.filter((agent) => listed.includes(agent)).map(rowOf);
  const pinnedIds = sections.pinned.map((agent) => agent.id);
  const narrowed = listed.length !== agents.length;
  const [othersDrawn, setOthersDrawn] = useState(OTHERS_FIRST);
  const others = shownOf(sections.others);
  // An agent opened by its address is drawn however far down the list it is: its row is what the page opens.
  const openAt = others.findIndex((row) => row.agent.id === open);
  const othersShown = narrowed ? others : others.slice(0, Math.max(othersDrawn, openAt + 1));
  const othersLeft = others.length - othersShown.length;

  return (
    <>
      {/* The filter and the search stay at the top of the window while the list scrolls under them. */}
      <StickyBar label="Which agents" tools={agents.length > 5 ? <SearchInput value={query} onChange={setQuery} placeholder="Find an agent" className={ROW_SEARCH} /> : undefined}>
        <SegmentedTabs
          tabs={AGENT_FILTERS.map((entry) => ({
            value: entry.id,
            label: entry.label,
            // Taller than a line of the tab's words: its margins give the height back, so the bar grows by a little.
            ...(entry.id === "all" ? {} : { picture: <StatePicture state={entry.id} className="-my-1" />, title: SHOWN_AS[entry.id] }),
            after: <Count n={counts[entry.id]} highlight={NEEDS_SOMEONE.includes(entry.id) && counts[entry.id] > 0} />,
          }))}
          value={filter}
          onChange={setFilter}
        />
      </StickyBar>
      {listed.length === 0 ? (
        <EmptyState pose="searching" title={query.trim() ? `Nothing matches “${query}”` : filter === "all" ? "No agents" : `No agent is ${STATE_WORDS[filter].toLowerCase()}`} />
      ) : (
        // Keyed by the filter, so the list it narrows is drawn anew and fades in.
        <div key={filter} className="space-y-3">
          {pin.error ? <ErrorNote error={pin.error} /> : null}
          <AgentList
            lead={sections.lead && listed.includes(sections.lead) ? rowOf(sections.lead) : undefined}
            pinned={shownOf(sections.pinned)}
            others={othersShown}
            pinning={{
              count: pinnedIds.length,
              limit: pins.limit,
              narrowed,
              onPin: (agentId, pinned) => pin.mutate(pinned ? [...pinnedIds, agentId] : pinnedIds.filter((id) => id !== agentId)),
              onMove: (from, to) => pin.mutate(moved(pinnedIds, from, to)),
            }}
            orchestrator={orchestrator}
            looks={looks}
            open={open}
            onOpen={onOpen}
            sheet={sheet}
          />
          {othersLeft > 0 ? (
            <button
              type="button"
              data-others-more
              className="btn btn-ghost btn-sm min-h-11 w-full rounded-xl border border-dashed border-base-content/15 sm:min-h-8"
              onClick={() => setOthersDrawn(othersShown.length + OTHERS_MORE)}
            >
              {othersLeft > OTHERS_MORE ? `Show ${OTHERS_MORE} more (${othersLeft} left)` : `Show the last ${othersLeft}`}
            </button>
          ) : null}
        </div>
      )}
    </>
  );
}
