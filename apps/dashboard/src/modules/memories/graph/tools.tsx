/**
 * The row above the graph: what to show, what to find in it, and what to narrow it to.
 *
 * What to show is asked of the daemon (`search.ts`): the conversations, the documents you keep alone, or both. It was
 * a Documents switch that laid the documents over the conversations and could not show them without. With the
 * documents alone, the filters a document has nothing of (an agent, a person taking part, a day) are put away, and
 * the collections come in their place.
 */

import { FileText, Filter, Hash, Layers, Library, MessageCircle, Search, User, X } from "lucide-react";
import type { ReactNode } from "react";
import { AgentMultiSelect } from "@/commons/components/agents/AgentMultiSelect";
import { SegmentedTabs } from "@/commons/components/ui/SegmentedTabs";
import { useAgentPicks } from "@/commons/hooks/use-agent-picks";
import { MultiSelect, type Choice } from "./multi-select";
import { DEFAULT_LIMIT, DEFAULT_RANGE, LIMITS, RANGES, type GraphSearch } from "./search";
import { composing } from "@/commons/lib/enter-sends";

type Show = "conversations" | "documents" | "both";

const SHOWS = [
  { value: "conversations", label: "Conversations", icon: MessageCircle, title: "What your agents remember of their conversations" },
  { value: "documents", label: "Documents", icon: FileText, title: "The documents you keep, by themselves" },
  { value: "both", label: "Both", icon: Layers, title: "The documents over the conversations, joined where a conversation opened one" },
] as const;

export interface GraphChoices {
  agents: readonly Choice[];
  people: readonly Choice[];
  tags: readonly Choice[];
  collections: readonly Choice[];
}

export function GraphTools({
  search,
  set,
  onClear,
  choices,
  query,
  onQuery,
  found,
  onFirst,
  only,
}: {
  search: GraphSearch;
  set: (patch: Partial<GraphSearch>) => void;
  /** The filters let go of; what is shown, how many and what is switched off stay. */
  onClear: () => void;
  choices: GraphChoices;
  query: string;
  onQuery: (next: string) => void;
  /** How many dots the words match. */
  found: number;
  /** Enter in the box: the first match selected. */
  onFirst: () => void;
  /** The document the graph is narrowed to, by its title, where it is. */
  only: string | null;
}) {
  const { pickOf } = useAgentPicks();
  const show: Show = search.show ?? "conversations";
  const conversations = show !== "documents";
  const documents = show !== "conversations";
  const filtered = Boolean(
    (conversations && (search.agents?.length || search.people?.length || (search.range && search.range !== DEFAULT_RANGE))) || search.tags?.length || search.collections?.length || search.document,
  );
  return (
    <div className="border-base-content/[0.08] bg-base-100 flex flex-wrap items-center gap-2 rounded-2xl border p-2 shadow-xs" data-graph-tools>
      <SegmentedTabs label="What to show" tabs={SHOWS} value={show} onChange={(next) => set({ show: next === "conversations" ? undefined : next })} />
      <Filter size={14} className="text-base-content/40 ml-1.5 hidden sm:block" />
      {/* A row of its own on a phone: beside the filters it was two letters wide ("Find i"). And never narrower than
          its own words on a wide screen: beside the switch it shrank to "Find", so it goes to the next row first. */}
      <label className="input input-sm bg-base-100 min-w-0 flex-1 rounded-xl max-sm:basis-full sm:max-w-64 sm:min-w-44">
        <Search size={14} className="opacity-50" />
        <input
          type="search"
          placeholder="Find in the graph"
          value={query}
          onChange={(event) => onQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && found > 0 && !composing(event)) onFirst();
          }}
        />
        {query.trim().length >= 2 ? <span className="text-base-content/65 text-xs tabular-nums">{found}</span> : null}
      </label>

      {conversations ? (
        <>
          <AgentMultiSelect small label="Agents" add={(search.agents ?? []).length === 0 ? "All agents" : "Add an agent"} picks={choices.agents.map((agent) => ({ ...pickOf(agent.value), ...(agent.count !== undefined ? { detail: String(agent.count) } : {}) }))} selected={search.agents ?? []} onChange={(agents) => set({ agents })} />
          <MultiSelect label="People" none="Everyone" icon={<User size={13} className="opacity-50" />} choices={choices.people} selected={search.people ?? []} onChange={(people) => set({ people })} />
        </>
      ) : null}
      <MultiSelect label="Tags" none="Any tag" icon={<Hash size={13} className="opacity-50" />} choices={choices.tags} selected={search.tags ?? []} onChange={(tags) => set({ tags })} />
      {documents && choices.collections.length > 0 ? (
        <MultiSelect label="Collections" none="Every collection" icon={<Library size={13} className="opacity-50" />} choices={choices.collections} selected={search.collections ?? []} onChange={(collections) => set({ collections })} />
      ) : null}

      {conversations ? (
        <Select label="Range" value={search.range ?? DEFAULT_RANGE} onChange={(range) => set({ range: range === DEFAULT_RANGE ? undefined : (range as GraphSearch["range"]) })}>
          {RANGES.map((range) => (
            <option key={range.value} value={range.value}>
              {range.label}
            </option>
          ))}
        </Select>
      ) : null}

      <Select label={conversations ? "Conversations shown" : "Documents shown"} value={String(search.limit ?? DEFAULT_LIMIT)} onChange={(limit) => set({ limit: Number(limit) === DEFAULT_LIMIT ? undefined : Number(limit) })}>
        {LIMITS.map((limit) => (
          <option key={limit} value={limit}>
            {conversations ? `Newest ${limit}` : `Up to ${limit}`}
          </option>
        ))}
      </Select>

      {search.document ? (
        <span className="badge badge-primary badge-soft gap-1 rounded-lg py-3 font-mono text-xs" data-graph-only>
          <FileText size={12} aria-hidden="true" />
          <span className="max-w-40 truncate">Only {only ?? search.document}</span>
          <button type="button" className="hover:text-base-content -mr-1 rounded p-0.5" aria-label="Show every document again" onClick={() => set({ document: undefined })}>
            <X size={12} />
          </button>
        </span>
      ) : null}

      {filtered ? (
        <button type="button" className="btn btn-ghost btn-sm gap-1 rounded-xl" onClick={onClear}>
          <X size={14} /> Clear
        </button>
      ) : null}
    </div>
  );
}

function Select({ label, value, onChange, children }: { label: string; value: string; onChange: (value: string) => void; children: ReactNode }) {
  return (
    <select aria-label={label} title={label} className="select select-sm bg-base-100 w-auto max-w-44 rounded-xl" value={value} onChange={(event) => onChange(event.target.value)}>
      {children}
    </select>
  );
}
