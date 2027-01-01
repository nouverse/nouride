/**
 * What this agent knows how to do, and which of it is switched on.
 *
 * Every skill in the pool is listed, on or off, because the page *is* a set of switches and a switch
 * you cannot see is one you cannot flip. Skills are shared by default now: the pool lives in
 * `agents/skills/`, every agent starts with all of it, and this page writes one file —
 * `agents/<id>/skills.toml`.
 *
 * A project skill is listed and not switchable. It comes from a repository an admin pointed at, so it
 * is switched off by removing its folder in the Project folders card above the list (0.8.24) — a different act
 * with different consequences, and one control that quietly did both would be a trap.
 *
 * The list filters and scrolls inside its card, as the workshop's does (`ScrollCard`): with forty skills the
 * page was one long scroll, and finding one meant reading every row.
 */

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, FolderGit2, Package, TriangleAlert } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { api } from "@/commons/lib/api";
import type { AgentSkill } from "@nouride/wire";
import { canWrite, useMe } from "@/commons/lib/session";
import { ErrorNote } from "@/commons/components/ui/ui";
import { Details } from "@/commons/components/ui/Details";
import { ListCard } from "@/commons/components/ui/ListCard";
import { SearchInput } from "@/commons/components/ui/SearchInput";
import { Count, SegmentedTabs } from "@/commons/components/ui/SegmentedTabs";
import { ROW_SEARCH, StickyTools } from "@/commons/components/ui/StickyBar";
import { useTextFilter } from "@/commons/lib/use-text-filter";
import { useSaved } from "@/commons/hooks/use-saved";
import { ExternalNote } from "./components/ExternalNote";
import { SkillRootsCard } from "./components/SkillRootsCard";
import { ListLoading } from "@/commons/components/ui/Spinner";

const SCOPE: Record<AgentSkill["scope"], { label: string; icon: typeof BookOpen; hint: string }> = {
  shared: {
    label: "Shared",
    icon: BookOpen,
    hint: "Every agent draws from the same pool.",
  },
  builtin: {
    label: "Built in",
    icon: Package,
    hint: "Ships with Nouride and updates when you upgrade.",
  },
  project: {
    label: "Project",
    icon: FolderGit2,
    hint: "From a project folder below.",
  },
};

/** Which rows are listed: every one, what reaches the agent, what does not, and what reaches it missing a program. */
export type SkillsShown = "all" | "live" | "off" | "setup";

const SHOWN: { value: SkillsShown; label: string; title: string; none: string }[] = [
  { value: "all", label: "All", title: "Every skill in the pool", none: "No skills yet." },
  { value: "live", label: "Live", title: "What this agent reaches for", none: "No skill is live for this agent: each is switched off here, or for every agent." },
  { value: "off", label: "Off", title: "Switched off here, or for every agent", none: "Nothing is off: this agent reaches for every skill in the pool." },
  { value: "setup", label: "Needs setup", title: "Live, and missing a program on this server", none: "Nothing waits on a program: every live skill has what it needs on this server." },
];

/**
 * What reaches the prompt is this agent's switch with the operator's global one over it: a skill off for every agent
 * is off here whatever this agent's own switch says. One that is live and names a program this server lacks reaches
 * the agent and cannot do its work until the program is there.
 */
export function skillIs(skill: AgentSkill, shown: SkillsShown): boolean {
  const live = skill.enabled && !skill.offGlobally;
  if (shown === "live") return live;
  if (shown === "off") return !live;
  if (shown === "setup") return live && skill.missing.length > 0;
  return true;
}

/** What the filter reads on a row: its name, what it is for, where it comes from, and what it still needs. */
export function agentSkillText(skill: AgentSkill): string[] {
  return [skill.name, skill.description, SCOPE[skill.scope].label, ...skill.missing];
}

/**
 * One skill of the agent: what it is, where it comes from, what it still needs, and its switch. `locked` while nobody
 * may move the switch: a reader's page, or a save on its way.
 */
function SkillRow({ skill, locked, onSwitch }: { skill: AgentSkill; locked: boolean; onSwitch: (on: boolean) => void }) {
  const scope = SCOPE[skill.scope];
  const Icon = scope.icon;
  const live = skillIs(skill, "live");
  return (
    <li className={`flex items-start gap-3 py-3 ${live ? "" : "text-base-content/65"}`}>
      <Icon size={16} className="mt-0.5 shrink-0 opacity-50" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`truncate text-sm font-medium ${live ? "" : "line-through"}`}>
            {skill.name}
          </span>
          <span className="badge badge-ghost badge-sm shrink-0 font-mono" title={scope.hint}>
            {scope.label}
          </span>
          {skill.offGlobally ? (
            // The way to where it is turned on, not a note of where that is: the switch on this row is locked.
            <Link
              to="/skills"
              className="badge badge-warning badge-outline badge-sm shrink-0 font-mono hover:bg-warning/10"
              title="Turned off for every agent. Turn it back on in the Skills Workshop."
            >
              Off for every agent
            </Link>
          ) : null}
          {skill.missing.length > 0 ? (
            <span
              className="badge badge-warning badge-sm shrink-0 gap-1 font-mono"
              title={`Not installed on this server: ${skill.missing.join(", ")}`}
            >
              <TriangleAlert size={11} />
              needs {skill.missing.join(", ")}
            </span>
          ) : null}
        </div>
        <p className="mt-0.5 text-xs text-base-content/65">{skill.description || "No description."}</p>
      </div>
      {skill.toggleable ? (
        // The label is what a finger presses: the switch alone is 20px tall.
        <label className="flex shrink-0 cursor-pointer items-start max-sm:min-h-8">
          {/* Off for every agent, it is off here whatever this agent's own switch says, and that switch moves
              nothing: drawn off and locked. Drawn as the agent's own switch stood, a row struck through
              carried a switch that was on. */}
          <input
            type="checkbox"
            className="toggle toggle-sm toggle-primary mt-0.5 shrink-0"
            checked={live}
            disabled={locked || Boolean(skill.offGlobally)}
            onChange={(event) => onSwitch(event.target.checked)}
            aria-label={skill.offGlobally ? `${skill.name} is off for every agent` : `${skill.enabled ? "Switch off" : "Switch on"} ${skill.name}`}
            title={skill.offGlobally ? "Off for every agent. Turn it back on in the Skills Workshop." : undefined}
          />
        </label>
      ) : (
        // Not a disabled switch: a control that cannot move invites clicking to find out
        // why. The scope badge above already says where this one is changed.
        <span className="mt-0.5 shrink-0 text-xs text-base-content/65" title={scope.hint}>
          always on
        </span>
      )}
    </li>
  );
}

export default function AgentSkillsPage({ agentId }: { agentId: string }) {
  const me = useMe();
  const [query, setQuery] = useState("");
  const [shown, setShown] = useState<SkillsShown>("all");
  const skills = useQuery({
    queryKey: ["agent-skills", agentId],
    queryFn: () => api.agentSkills(agentId),
    retry: false,
  });
  const queryClient = useQueryClient();

  const saved = useSaved();
  const save = useMutation({
    mutationFn: (changes: Record<string, boolean>) => api.saveAgentSkills(agentId, changes),
    onSuccess: async (answer, changes) => {
      saved(answer, `Skills for ${agentId}: ${Object.entries(changes).map(([skill, on]) => `${skill} ${on ? "on" : "off"}`).join(", ")}`);
      await queryClient.invalidateQueries({ queryKey: ["agent-skills", agentId] });
      await queryClient.invalidateQueries({ queryKey: ["skill-catalog"] });
      await queryClient.invalidateQueries({ queryKey: ["status"] });
    },
  });

  const list = skills.data?.skills ?? [];
  const matching = useTextFilter(list, query, agentSkillText);
  const visible = matching.filter((skill) => skillIs(skill, shown));

  if (skills.isPending) {
    return <ListLoading />;
  }
  const editable = Boolean(skills.data?.editable) && canWrite(me.data ?? null);
  const count = (which: SkillsShown) => list.filter((skill) => skillIs(skill, which)).length;
  const off = count("off");

  /**
   * The switch sends the one decision it changes, and the daemon merges it into the agent's file as it is
   * when the save lands. The whole map used to go, on the idea that it kept two tabs from overwriting each
   * other — it did the reverse: each tab's copy of the map undid the other tab's switch.
   */
  function toggle(name: string, on: boolean): void {
    save.mutate({ [name]: on });
  }

  return (
    <div className="space-y-6">
      <ExternalNote
        agentId={agentId}
        says={({ name, cli, skills, account }) =>
          // A CLI lists its skills as a conversation's session opens, and keeps that list (0.8.1, Claude Code on the box).
          skills
            ? `${cli} gets the skills switched on here. A change reaches a conversation as it starts. In a chat already going, send /new or /reset.`
            : account
              ? // Its skills folder is one every agent here shares, so nothing of one agent's is put in it.
                `Nouride's skills do not reach ${cli} for ${name} yet. Sign ${cli} in as an account on the Models page, and they do.`
              : `Nouride's skills do not reach ${cli} yet: it uses its own. What you switch here applies when ${name} goes back to its model.`
        }
      />
      {/* Above the list, not under it: below forty skills it was a page's scroll away, and read as not there at all. */}
      <SkillRootsCard agentId={agentId} />
      {/* In the agent's row of tabs, which stays at the top of the window: in the card's head it left with the first rows. */}
      {list.length > 0 ? (
        <StickyTools>
          {/* By what a row is, beside the words: with forty skills, the ones off were found by reading every row for a line through it. */}
          <SegmentedTabs
            label="Which skills"
            tabs={SHOWN.map((entry) => ({ value: entry.value, label: entry.label, title: entry.title, after: <Count n={count(entry.value)} highlight={entry.value === "setup" && count("setup") > 0} /> }))}
            value={shown}
            onChange={setShown}
          />
          <SearchInput value={query} onChange={setQuery} placeholder="Filter skills" className={ROW_SEARCH} />
        </StickyTools>
      ) : null}
      <ListCard
        title="Skills"
        description="Instructions the agent reaches for when a task matches. Every skill in the pool is on until you switch it off here; only this agent is affected."
      >
        <ErrorNote error={skills.error ?? save.error} />

        {/* A load that failed says only that: nothing was read to call empty. */}
        {!skills.data ? null : list.length === 0 ? (
          <div className="space-y-2 py-4 text-sm text-base-content/65">
            <p>No skills yet. An agent writes one when it works out how to do something, or you can find one on the Skills Workshop's Explore tab.</p>
            <Details>
              <p>
                They live in <code>agents/skills/</code>. An agent writes one with its <code>skill_write</code> tool, or you
                can add a directory with a <code>SKILL.md</code> by hand.
              </p>
            </Details>
          </div>
        ) : visible.length === 0 ? (
          <p className="py-6 text-center text-sm text-base-content/65">
            {query.trim() ? `Nothing ${shown === "all" ? "" : `under ${SHOWN.find((entry) => entry.value === shown)!.label} `}matches “${query}”.` : SHOWN.find((entry) => entry.value === shown)!.none}
          </p>
        ) : null}

        <ul className="divide-base-content/10 divide-y">
          {visible.map((skill) => (
            // By name: one per name is what the daemon lists, as the prompt has it — the pool's copy over a built-in.
            <SkillRow key={skill.name} skill={skill} locked={!editable || save.isPending} onSwitch={(on) => toggle(skill.name, on)} />
          ))}
        </ul>
      </ListCard>

      {/* Under the card, not in it: the count and the way out stay in view however far the list is scrolled. */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-base-content/65">
        <span>
          {off > 0 ? `${off} of ${list.length} off. ` : null}
          Curate the pool itself in the{" "}
          <Link to="/skills" className="link">
            Skills Workshop
          </Link>
          .
        </span>
        {skills.data && !editable ? <span>Read only: you need the operator role to change this.</span> : null}
      </div>
    </div>
  );
}
