/**
 * Memory as a graph: every conversation a dot, joined to the people in it, its tags and the agent it
 * was with — and to the conversations the nightly pass found related. What the list tabs show one row
 * at a time, this shows as a shape: who comes up together, which subjects keep returning.
 *
 * Conversations, Documents or Both (`tools.tsx`): the knowledge base by itself, each collection and its documents,
 * the links between them, the people they are about and documents close in meaning, or laid over the conversations.
 * Every kind of dot and of line is a switch in the legend (`legend.tsx`), conversations too: switched off, they are
 * folded into lines (`shown.ts`). What is shown, narrowed and switched off is all in the address (`search.ts`).
 *
 * Kept cheap at both ends. The daemon answers with ids and one-line labels, bounded by the filter and
 * cached until the vault changes (`graph-view.ts` in the engine); a conversation is read whole only
 * when someone opens it. The browser does the layout, and stops once it settles.
 */

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowLeft, Loader2, Waypoints } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { api } from "@/commons/lib/api";
import type { GraphNode, GraphNodeKind, MemoryGraph } from "@nouride/wire";
import { EmptyState, ErrorNote, PageHeader } from "@/commons/components/ui/ui";
import { canWrite, useMe } from "@/commons/lib/session";
import { EpisodeView } from "../episode-view";
import { DocumentDialog, type OpenDocument } from "../knowledge/document.dialog";
import { useNames } from "../names";
import { GraphCanvas } from "./graph-canvas";
import { Legend } from "./legend";
import { documentAt, keyOf, Panel } from "./panel";
import { NODE_KINDS, toFilter, type GraphSearch } from "./search";
import { shownCounts, shownOf, type LineKind, type Shown } from "./shown";
import { GraphTools } from "./tools";
import { Leaving } from "@/commons/components/ui/OverPage";

/** The knowledge layer's kinds: in the legend where documents are shown. */
const KNOWLEDGE_KINDS: readonly GraphNodeKind[] = ["collection", "document"];
/** The kinds only the conversations bring: out of the legend where the documents are shown alone. */
const CONVERSATION_KINDS: readonly GraphNodeKind[] = ["episode", "agent"];
/** Where what was switched off was kept before it was the address's: read once, then let go. */
const HIDDEN_KEY = "nouride-memory-graph-hidden";

/** The kinds switched off as the browser kept them before they were the address's, taken out of it: they are the address's from here. */
function takeKeptHidden(): GraphNodeKind[] {
  try {
    const saved = JSON.parse(localStorage.getItem(HIDDEN_KEY) ?? "[]") as unknown;
    localStorage.removeItem(HIDDEN_KEY);
    return Array.isArray(saved) ? saved.filter((kind): kind is GraphNodeKind => NODE_KINDS.includes(kind)) : [];
  } catch {
    return [];
  }
}

/** One more or one fewer in a list of what is switched off, as the address keeps it. */
function toggled<T>(list: readonly T[] | undefined, one: T): T[] {
  return list?.includes(one) ? list.filter((other) => other !== one) : [...(list ?? []), one];
}

export default function MemoryGraphPage({ search, onSearch }: { search: GraphSearch; onSearch: (next: GraphSearch) => void }) {
  const me = useMe();
  const operator = canWrite(me.data ?? null);
  const filter = toFilter(search);
  const graph = useQuery({
    queryKey: ["memory-graph", filter],
    queryFn: () => api.memoryGraph(filter),
    enabled: operator,
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  });
  const agents = useQuery({ queryKey: ["memory-agent-notes"], queryFn: api.agentNotes, enabled: operator });
  // The whole vault's, not the shown graph's: ticking one tag must not take the others off the list.
  const facets = useQuery({ queryKey: ["memory-facets"], queryFn: api.memoryFacets, enabled: operator, staleTime: 5 * 60_000 });
  const nameOf = useNames();

  const [selected, setSelected] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [reading, setReading] = useState<string | null>(null);
  const [opened, setOpened] = useState<OpenDocument | null>(null);

  const set = (patch: Partial<GraphSearch>) => {
    const next = { ...search, ...patch };
    for (const key of Object.keys(next) as (keyof GraphSearch)[]) {
      const value = next[key];
      if (value === undefined || (Array.isArray(value) && value.length === 0)) delete next[key];
    }
    onSearch(next);
  };

  // What a browser kept switched off before it was the address's, brought into the address once.
  useEffect(() => {
    const kept = takeKeptHidden();
    if (kept.length > 0 && !search.hide) set({ hide: kept });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, as the page opens
  }, []);

  const data = graph.data;
  const hidden = useMemo(() => new Set(search.hide ?? []), [search.hide]);
  const hiddenLines = useMemo(() => new Set<LineKind>(search.lines ?? []), [search.lines]);
  const shown = useMemo(() => (data ? shownOf(data, hidden, hiddenLines) : null), [data, hidden, hiddenLines]);
  const byId = useMemo(() => new Map((data?.nodes ?? []).map((node) => [node.id, node])), [data]);
  const drawn = useMemo(() => new Set((shown?.nodes ?? []).map((node) => node.id)), [shown]);
  const counts = useMemo(() => {
    const out: Record<GraphNodeKind, number> = { episode: 0, person: 0, tag: 0, agent: 0, collection: 0, document: 0 };
    for (const node of data?.nodes ?? []) out[node.kind] += 1;
    return out;
  }, [data]);

  const matches = useMemo(() => {
    const words = query.trim().toLowerCase();
    if (words.length < 2 || !shown) return new Set<string>();
    return new Set(shown.nodes.filter((node) => node.label.toLowerCase().includes(words)).map((node) => node.id));
  }, [shown, query]);

  const choices = useMemo(() => {
    const agentName = new Map((agents.data?.agents ?? []).map((agent) => [agent.id, agent.name || agent.id]));
    return {
      agents: (facets.data?.agents ?? []).map((facet) => ({ ...facet, label: agentName.get(facet.value) ?? facet.value })),
      people: facets.data?.people ?? [],
      tags: (facets.data?.tags ?? []).map((facet) => ({ ...facet, label: `#${facet.value}` })),
      collections: facets.data?.collections ?? [],
    };
  }, [agents.data, facets.data]);

  // A selection that is no longer drawn is let go of: gone from the data, or its kind switched off.
  useEffect(() => {
    if (selected && shown && !drawn.has(selected)) setSelected(null);
  }, [drawn, shown, selected]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !reading && !opened) setSelected(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [reading, opened]);

  /** "Only this": that one alone, in place of whatever of its kind was ticked. */
  const narrowTo = (node: GraphNode) => {
    if (node.kind === "person") set({ people: [keyOf(node.id)] });
    if (node.kind === "tag") set({ tags: [keyOf(node.id)] });
    if (node.kind === "agent") set({ agents: [keyOf(node.id)] });
    if (node.kind === "collection") set({ collections: [keyOf(node.id)], document: undefined });
    if (node.kind === "document") set({ document: keyOf(node.id) });
  };

  const show = search.show ?? "conversations";
  const filtered = Boolean(search.agents?.length || search.people?.length || search.tags?.length || search.collections?.length || search.document || search.range);
  const legendKinds = NODE_KINDS.filter((kind) => (show === "conversations" ? !KNOWLEDGE_KINDS.includes(kind) : show === "documents" ? !CONVERSATION_KINDS.includes(kind) : true));
  const nothing = data !== undefined && data.nodes.length === 0;

  return (
    <div className="space-y-5">
      <div className="space-y-3">
        <Link to="/memories" className="text-base-content/65 hover:text-primary inline-flex items-center gap-1.5 text-xs font-semibold transition-colors">
          <ArrowLeft size={14} /> Knowledge & Memory
        </Link>
        <PageHeader
          title="Memory graph"
          description="Every conversation your agents remember, joined to the people in it, its tags and the agent it was with, and the documents you keep."
          actions={shown ? <Stats shown={shown} graph={data!} fetching={graph.isFetching} /> : null}
        />
      </div>

      {!operator && me.data ? <EmptyState pose="security" title="Operators only" description="Memory holds what agents know about people, so only an operator can open it." /> : null}

      {operator ? (
        <>
          <GraphTools
            search={search}
            set={set}
            // What is shown, how many, and what is switched off in the legend are not filters: they stay.
            onClear={() => onSearch({ ...(search.limit ? { limit: search.limit } : {}), ...(search.show ? { show: search.show } : {}), ...(search.hide ? { hide: search.hide } : {}), ...(search.lines ? { lines: search.lines } : {}) })}
            choices={choices}
            query={query}
            onQuery={setQuery}
            found={matches.size}
            onFirst={() => setSelected([...matches][0]!)}
            only={search.document ? (byId.get(`d:${search.document}`)?.label ?? null) : null}
          />

          {graph.error ? <ErrorNote error={graph.error} /> : null}

          <section className="border-base-content/[0.08] bg-base-200/60 relative h-[calc(100dvh-17rem)] min-h-[460px] overflow-hidden rounded-2xl border shadow-xs">
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0 opacity-60"
              style={{ backgroundImage: "radial-gradient(circle at 1px 1px, color-mix(in oklab, var(--color-base-content) 9%, transparent) 1px, transparent 0)", backgroundSize: "22px 22px" }}
            />
            {shown && shown.nodes.length > 0 ? <GraphCanvas shown={shown} selected={selected} matches={matches} onSelect={setSelected} /> : null}

            {nothing ? (
              <div className="absolute inset-0 grid place-items-center p-6">
                <Nothing show={show} filtered={filtered} />
              </div>
            ) : null}

            {/* Everything the daemon answered is switched off, or left with no line: said, with the way back in the legend. */}
            {shown && !nothing && shown.nodes.length === 0 ? (
              <div className="absolute inset-0 grid place-items-center p-6" data-graph-all-off>
                <EmptyState pose="searching" title="Nothing left to draw" description="Every kind that is here is switched off, or has no line left. Switch one back on in the legend." />
              </div>
            ) : null}

            {!data && graph.isLoading ? (
              <div className="text-base-content/65 absolute inset-0 grid place-items-center text-sm">
                <span className="inline-flex items-center gap-2">
                  <Loader2 size={16} className="animate-spin" /> Gathering memory…
                </span>
              </div>
            ) : null}

            {shown && !nothing ? (
              <Legend
                kinds={legendKinds}
                counts={counts}
                hidden={hidden}
                onToggle={(kind) => set({ hide: toggled(search.hide, kind) })}
                lines={shown.lines}
                hiddenLines={hiddenLines}
                onToggleLine={(kind) => set({ lines: toggled(search.lines, kind) })}
              />
            ) : null}

            {selected && drawn.has(selected) && byId.get(selected) && shown ? (
              <Panel
                node={byId.get(selected)!}
                graph={data!}
                shown={shown}
                byId={byId}
                tags={facets.data?.tags ?? []}
                onSelect={setSelected}
                onRead={setReading}
                onOpenDocument={(id) => setOpened(documentAt(id))}
                onNarrow={narrowTo}
                onClose={() => setSelected(null)}
              />
            ) : null}
          </section>

          <p className="text-base-content/65 text-xs" data-graph-note>
            Drag to move, scroll to zoom, click a dot for what it links to.
            {show !== "documents" ? " A tag only one shown conversation has is left out." : ""}
            {shown && shown.unlinked > 0 ? ` ${shown.unlinked.toLocaleString()} ${shown.unlinked === 1 ? "dot has" : "dots have"} no line left with what is switched off, and ${shown.unlinked === 1 ? "is" : "are"} not drawn.` : ""}
            {hidden.has("episode") && show !== "documents" ? " With conversations off, a person, a tag and an agent are joined where they share one: the thicker the line, the more they share." : ""}
            {data?.knowledge ? <KnowledgeNote graph={data} /> : null}
          </p>
        </>
      ) : null}

      <Leaving value={reading}>{(id) => <EpisodeView id={id} editable={operator} nameOf={nameOf} onOpen={setReading} onClose={() => setReading(null)} />}</Leaving>
      <Leaving value={opened}>{(at) => <DocumentDialog at={at} onOpen={setOpened} onClose={() => setOpened(null)} />}</Leaving>
    </div>
  );
}

/** Why the daemon answered with nothing, in the words of what was asked of it. */
function Nothing({ show, filtered }: { show: "conversations" | "documents" | "both"; filtered: boolean }) {
  if (filtered) return <EmptyState pose="searching" title="Nothing matches" description={show === "documents" ? "No document fits this filter. Clear it to see them all." : "No conversation fits this filter. Clear it to see everything."} />;
  if (show === "documents") return <EmptyState pose="sleeping" title="No documents yet" description="The documents you keep for your agents show here, each in its collection. Add one under Knowledge." />;
  return <EmptyState pose="sleeping" title="Nothing remembered yet" description="Conversations show here once the nightly pass has filed them." />;
}

/** What the documents shown are, and what their dashed lines need. */
function KnowledgeNote({ graph }: { graph: MemoryGraph }) {
  const knowledge = graph.knowledge!;
  const shown = knowledge.total > knowledge.documents ? ` The ${knowledge.documents} most linked and newest of ${knowledge.total} documents are shown.` : "";
  const meaning = knowledge.byMeaning ? " A dashed line joins documents close in meaning." : " Lines between documents close in meaning show once search by meaning is on.";
  return (
    <>
      {shown}
      {meaning}
    </>
  );
}

/** The strip beside the title: what is drawn now, not what the daemon answered. A kind switched off is not counted. */
function Stats({ shown, graph, fetching }: { shown: Shown; graph: MemoryGraph; fetching: boolean }) {
  const counted = shownCounts(shown);
  const parts = [
    ...(counted.conversations > 0 || !graph.knowledge ? [`${counted.conversations.toLocaleString()}${graph.total > graph.episodes && counted.conversations === graph.episodes ? ` of ${graph.total.toLocaleString()}` : ""} conversations`] : []),
    ...(graph.knowledge ? [`${counted.documents.toLocaleString()} documents`] : []),
    `${counted.links.toLocaleString()} links`,
  ];
  return (
    <div className="border-base-content/[0.08] bg-base-100 flex items-center gap-2 rounded-2xl border px-3.5 py-2 text-xs shadow-xs" data-graph-stats>
      {fetching ? <Loader2 size={13} className="text-primary animate-spin" /> : <Waypoints size={13} className="text-primary" />}
      <span className="tabular-nums">{parts.join(" · ")}</span>
    </div>
  );
}
