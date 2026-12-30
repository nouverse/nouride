/**
 * Skills Workshop — everything an agent knows, everything one has proposed, and the dial between them.
 *
 * The per-agent page answers "what does this agent know". This one answers the two questions that
 * only exist once skills are shared and agents can propose: **who has this skill and does this host
 * have what it needs**, and **what is being suggested that nobody has decided on**.
 *
 * ## Tabs, and why not one list
 *
 * A pool skill and a draft are not the same kind of thing — one is in every agent's prompt right now,
 * the other is a suggestion with no effect at all — so they cannot share a row shape without one of
 * them lying. But they *are* one workflow: you decide on a draft by looking at what is already in the
 * pool. Hence tabs over one page rather than two pages.
 *
 *   Live     the pool: what the agents are actually carrying
 *   Off      the rest of the pool: what no agent is given now (`skillIsLive`)
 *   Built-ins what Nouride ships (`skillIsShipped`), on and off alike: a switch leaves its row where it is
 *   Pending  the queue, for working through it — opened first when something waits on you
 *   Explore  skills somebody else wrote
 *
 * There was an All tab, pending then the pool; with nothing pending it showed exactly what Live did, so switching
 * between them looked like a tab that did nothing. The dials sit above the tabs; each list scrolls inside its card,
 * which fills the window (`fillsViewport`), so the tabs stay put however long the list.
 */

import { ListLoading } from "@/commons/components/ui/Spinner";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Lightbulb } from "lucide-react";
import { api } from "@/commons/lib/api";
import { canWrite, useMe } from "@/commons/lib/session";
import { useUnsaved } from "@/commons/lib/unsaved";
import { useAsksOnLeaving } from "@/commons/hooks/use-asks-on-leaving";
import { useConfirm } from "@/commons/components/ui/confirm";
import { EmptyState, ErrorNote, PageHeader } from "@/commons/components/ui/ui";
import { Details } from "@/commons/components/ui/Details";
import { ListCard } from "@/commons/components/ui/ListCard";
import { SearchInput } from "@/commons/components/ui/SearchInput";
import { ROW_SEARCH, StickyBar } from "@/commons/components/ui/StickyBar";
import { useTextFilter } from "@/commons/lib/use-text-filter";
import { skillIsLive, skillIsShipped } from "./pool.facts";
import { PoolList } from "./pool.list";
import type { Typed, UnsavedTexts } from "./pool.typed";
import { DecidedStrip, DraftList, type DraftEdit, type DraftEdits } from "./drafts.panel";
import { SeenPanel } from "./seen.panel";
import { LearningSettingsPanel } from "./learning-settings";
import { ExplorePanel } from "./explore.panel";
import { Count, SegmentedTabs } from "@/commons/components/ui/SegmentedTabs";
import { PAGE_ASKS } from "@/commons/components/agents/page-asks";

type PoolTab = "live" | "off" | "builtins";
type Tab = PoolTab | "pending" | "explore";

const skillsCounted = (n: number, of = "") => `${n} ${of}skill${n === 1 ? "" : "s"}`;

/** What each list of the pool is headed by, and what stands in it when it holds nothing. */
const POOL_LISTS: Record<PoolTab, { title: (n: number) => string; description?: string; none: string }> = {
  live: { title: (n) => `${skillsCounted(n)} live`, none: "No agent is given a skill right now. They are under Off." },
  off: {
    title: (n) => `${skillsCounted(n)} turned off`,
    description: "Skills no agent is given right now. One marked Off for every agent comes back with its power button; any other, by switching it on for an agent that can use it.",
    none: "Every skill is given to at least one agent.",
  },
  builtins: {
    title: (n) => skillsCounted(n, "built-in "),
    description: "Every skill Nouride ships, on or off. You can read one and switch it, for one agent or for all. Its text changes only when Nouride is updated.",
    none: "This Nouride has no built-in skills.",
  },
};

export default function SkillWorkshopPage() {
  const me = useMe();
  const catalog = useQuery({ queryKey: ["skill-catalog"], queryFn: api.skillCatalog, retry: false });
  const drafts = useQuery({ queryKey: ["skill-drafts"], queryFn: api.skillDrafts, retry: false });

  // Pending first when something waits on you; the pool otherwise.
  const [chosen, setTab] = useState<Tab | null>(null);
  // One filter per list, in the list's own header: on All both are showing, and a filter that
  // narrowed one while you looked at the other would hide what you were looking for.
  const [pendingQuery, setPendingQuery] = useState("");
  const [poolQuery, setPoolQuery] = useState("");
  // A skill's text typed and not saved, kept by the page: a switch that moves its row to the other list, or empties the
  // list it was in, takes the row and the list away, and the typing went with them.
  const [texts, setTexts] = useState<Record<string, Typed>>({});
  const unsaved: UnsavedTexts = {
    texts,
    keep: (name, next) =>
      setTexts((was) => {
        const kept = { ...was };
        const now = typeof next === "function" ? next(was[name] ?? null) : next;
        if (now === null) delete kept[name];
        else kept[name] = now;
        return kept;
      }),
  };

  // A draft rewritten and not kept yet, held here for the same reason. A draft's id is never used again, so what is
  // left of one that was decided is never shown, and is not counted as unsaved.
  const [draftEdits, setDraftEdits] = useState<Record<string, DraftEdit>>({});
  const edits: DraftEdits = { byId: draftEdits, keep: (id, next) => setDraftEdits((was) => ({ ...was, [id]: next })) };

  const skills = catalog.data?.skills ?? [];
  const pending = drafts.data?.pending ?? [];
  const typed = Object.keys(texts).length > 0 || pending.some((draft) => draft.id in draftEdits);
  // Said to what would reload the page: under another tab, none of it stands in a field.
  useUnsaved(typed);
  const { ask, dialog } = useConfirm();
  useAsksOnLeaving(typed, ask);
  const tab: Tab = chosen ?? (pending.length > 0 ? "pending" : "live");
  const decided = drafts.data?.recent ?? [];
  const editable = Boolean(catalog.data?.editable) && canWrite(me.data ?? null);

  // An agent by the name people know it by, where the catalog has it: an id is the pack's folder.
  const names = new Map(skills.flatMap((skill) => skill.agents.map((agent) => [agent.id, agent.displayName] as const)));
  const agentName = (id: string) => names.get(id) ?? id;

  // One pool, two lists: what some agent is offered, and what none is. A switch on a row moves it to the other list.
  // What ships with Nouride is listed by itself as well, whichever of the two each is in.
  const lists: Record<PoolTab, typeof skills> = { live: skills.filter(skillIsLive), off: skills.filter((skill) => !skillIsLive(skill)), builtins: skills.filter(skillIsShipped) };
  const pool: PoolTab | null = tab === "pending" || tab === "explore" ? null : tab;
  const listed = lists[pool ?? "live"];
  const visibleSkills = useTextFilter(listed, poolQuery, (skill) => [skill.name, skill.description]);
  const visiblePending = useTextFilter(pending, pendingQuery, (draft) => [draft.name, draft.description, draft.triggerReason, draft.agentId]);

  if (catalog.isPending) {
    return <ListLoading />;
  }

  const showPending = tab === "pending";
  const explore = tab === "explore" ? <ExplorePanel editable={editable} onReview={() => setTab("pending")} /> : null;

  return (
    <div className="space-y-6 *:animate-fade">
      <PageHeader
        ask={PAGE_ASKS.skills}
        pose={catalog.isPending || skills.length > 0 ? "star" : undefined}
        title="Skills Workshop"
        description="One pool of skills, shared by every agent. Each agent holds a switch; nothing here is copied per agent."
      />

      <ErrorNote error={catalog.error} />

      <LearningSettingsPanel canEdit={canWrite(me.data ?? null)} onShowPending={() => setTab("pending")} />

      {/* The tabs and the tab's filter stay at the top of the window while its list scrolls under them. */}
      <StickyBar
        label="Which skills"
        tools={
          showPending && pending.length > 0 ? (
            <SearchInput value={pendingQuery} onChange={setPendingQuery} placeholder="Filter drafts" className={ROW_SEARCH} />
          ) : pool && skills.length > 0 ? (
            <SearchInput value={poolQuery} onChange={setPoolQuery} placeholder="Filter skills" className={ROW_SEARCH} />
          ) : undefined
        }
      >
        <SegmentedTabs
          tabs={[
            { value: "live" as Tab, label: "Live", after: <Count n={lists.live.length} /> },
            { value: "off" as Tab, label: "Off", after: <Count n={lists.off.length} /> },
            { value: "builtins" as Tab, label: "Built-ins", after: <Count n={lists.builtins.length} /> },
            // The only count worth colouring: it is the one that means somebody has to do something.
            { value: "pending" as Tab, label: "Pending", after: <Count n={pending.length} highlight={pending.length > 0} /> },
            // Skills somebody else wrote. Installing one lands it on Pending, so it sits beside it.
            { value: "explore" as Tab, label: "Explore" },
          ]}
          value={tab}
          onChange={setTab}
        />
      </StickyBar>

      {explore}

      {showPending ? (
        <ListCard
          title={`${pending.length} draft${pending.length === 1 ? "" : "s"} waiting on you`}
          description="Skills an agent worked out, or you fetched from a hub. Approving one puts it in the pool for every agent; nothing expires."
        >
          <ErrorNote error={drafts.error} />
          {drafts.isPending ? (
            <ListLoading />
          ) : !drafts.data ? null : pending.length === 0 ? (
            <EmptyState
              icon={Lightbulb}
              title="Nothing waiting"
              description="An agent drafts a skill after a turn that took real working out, or when you ask it to in so many words."
            />
          ) : visiblePending.length === 0 ? (
            <p className="py-6 text-center text-sm text-base-content/65">No draft matches “{pendingQuery}”.</p>
          ) : (
            <DraftList drafts={visiblePending} editable={editable} edits={edits} />
          )}
          <DecidedStrip drafts={decided.slice(0, 5)} />
        </ListCard>
      ) : null}

      {/* Under the queue, on the same tab: what is not in the queue yet, and why the queue is as short as it is. */}
      {showPending ? <SeenPanel editable={editable} agentName={agentName} /> : null}

      {pool ? (
        <ListCard title={POOL_LISTS[pool].title(listed.length)} description={POOL_LISTS[pool].description}>
          {skills.length === 0 ? (
            <EmptyState
              pose="star"
              title="The pool is empty"
              description="An agent writes one when it works out how to do something, or you can find one on the Explore tab."
            />
          ) : listed.length === 0 ? (
            <p className="py-6 text-center text-sm text-base-content/65">{POOL_LISTS[pool].none}</p>
          ) : visibleSkills.length === 0 ? (
            <p className="py-6 text-center text-sm text-base-content/65">Nothing matches “{poolQuery}”.</p>
          ) : (
            <PoolList skills={visibleSkills} editable={editable} unsaved={unsaved} />
          )}
          {/* Where the pool is kept, for whoever runs the server (0.8.19): it was the card's description. */}
          {catalog.data?.poolDir ? (
            <Details className="mt-3">
              <p className="break-all font-mono">{catalog.data.poolDir}</p>
            </Details>
          ) : null}
        </ListCard>
      ) : null}
      {dialog}
    </div>
  );
}
