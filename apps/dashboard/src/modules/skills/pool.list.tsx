/**
 * The pool: one row per skill, one switch per agent, and the `SKILL.md` read in place.
 *
 * Lifted out of `workshop.page.tsx` when the page grew tabs. The page is now a composition root —
 * header, dials, tabs — and this is one of the three things it can show. Splitting on that seam
 * rather than on line count is what keeps "where do I change a row" answerable.
 *
 * A row expands rather than navigating away: reading the file is how you decide whether an agent
 * should carry it, so the decision and the evidence belong on one screen.
 */

import { Spinner } from "@/commons/components/ui/Spinner";
import { AgentName, useAgentIds, useAgentOrder, useOrchestrator } from "@/commons/components/agents/AgentName";
import { inOrderOf } from "@/commons/lib/agent-order";
import { listed } from "@/commons/lib/listed";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { BookOpen, ChevronDown, ChevronRight, CircleCheck, Package, Power, PowerOff, Trash2, TriangleAlert, Wrench } from "lucide-react";
import { api } from "@/commons/lib/api";
import type { CatalogSkill } from "@nouride/wire";
import { ErrorNote } from "@/commons/components/ui/ui";
import { useConfirm } from "@/commons/components/ui/confirm";
import { givenTo, readsSaid, ticked } from "./pool.facts";
import { SkillFiles } from "./pool.files";
import { SkillSource } from "./pool.source";
import type { UnsavedTexts } from "./pool.typed";
import { useSaved } from "@/commons/hooks/use-saved";
import { BADGE_WRAPS } from "@/commons/components/ui/Tag";

export function PoolList({ skills, editable, unsaved }: { skills: CatalogSkill[]; editable: boolean; unsaved: UnsavedTexts }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState<string | null>(null);
  const { ask, dialog } = useConfirm();
  const agentIds = useAgentIds();

  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey: ["skill-catalog"] });
    await queryClient.invalidateQueries({ queryKey: ["agent-skills"] });
  };

  const toggle = useMutation({
    mutationFn: (input: { skill: string; agent: string; enabled: boolean }) =>
      api.setSkillForAgent(input.skill, input.agent, input.enabled),
    onSuccess: invalidate,
  });

  const remove = useMutation({
    mutationFn: (name: string) => api.deleteSkill(name),
    onSuccess: (_, name) => {
      // What was typed for it, and for its files, goes with it: a new skill of this name starts from its own text.
      for (const key of Object.keys(unsaved.texts)) if (key === name || key.startsWith(`${name}/`)) unsaved.keep(key, null);
      return invalidate();
    },
  });

  const saved = useSaved();
  const global_ = useMutation({
    mutationFn: (input: { name: string; off: boolean }) => api.setSkillOffGlobally(input.name, input.off),
    onSuccess: (answer, input) => {
      saved(answer, `${input.name} ${input.off ? "off for every agent" : "back to each agent's own switch"}`, "From the next message.");
      return invalidate();
    },
  });

  /**
   * Confirmed both ways, with what each does.
   *
   * Switching it off changes what every agent can do. Switching it back on does too: each agent whose own switch was
   * left on is given the skill again from the next message, and one press in the Off list did that with nothing
   * asked. The question on the way back names those agents, so it is not the first question asked twice: the ones
   * the row ticks, not one whose switch is on and that lacks a tool the skill needs.
   */
  const confirmGlobal = async (skill: CatalogSkill) => {
    if (skill.offGlobally) {
      const on = inOrderOf(skill.agents.filter(ticked), (agent) => agent.id, agentIds).map((agent) => agent.displayName);
      const ok = await ask({
        title: `Switch ${skill.name} back on?`,
        confirmLabel: "Switch on",
        danger: false,
        body:
          on.length === 0
            ? "Each agent's own switch decides again. It is on for none of them, so no agent is given it until you switch it on for one."
            : `Each agent's own switch decides again, from the next message. It is on for ${listed(on)}.`,
      });
      if (ok) global_.mutate({ name: skill.name, off: false });
      return;
    }
    const carriers = givenTo(skill);
    const ok = await ask({
      title: `Switch ${skill.name} off for every agent?`,
      confirmLabel: "Switch off",
      body: (
        <>
          {carriers === 0
            ? "No agent is carrying it right now."
            : `${carriers} agent${carriers === 1 ? "" : "s"} would stop being offered it from the next message.`}{" "}
          Their own settings are left alone: this sits over the top of them, so switching it back on
          returns the decision to where it was.
          {skill.scope === "builtin" ? " For a built-in this is the only removal there is." : ""}
        </>
      ),
    });
    if (ok) global_.mutate({ name: skill.name, off: true });
  };

  /**
   * Named in the question, and the consequence spelled out.
   *
   * "Are you sure?" is not a question anybody can answer. What matters is that the file goes, that
   * it goes for *every* agent at once, and that nothing here brings it back — the pool is one
   * directory and this is the only copy unless somebody committed it.
   */
  const confirmDelete = async (skill: CatalogSkill) => {
    const carriers = givenTo(skill);
    const ok = await ask({
      title: `Delete ${skill.name}?`,
      confirmLabel: "Delete",
      body: (
        <>
          <p>
            The whole skill goes, with every file that came with it, and all agents reload.
          </p>
          <p className="mt-2">
            {carriers > 0
              ? `${carriers} of ${skill.agents.length} agents are carrying it right now and will stop.`
              : "No agent is carrying it right now."}{" "}
            Nothing here undoes this.{skill.replacesBuiltin ? " The skill of this name that Nouride ships is used again." : ""}
          </p>
          {/* The directory, not `SKILL.md`: that path read as "only this file goes", which it never did. */}
          <p className="mt-2 font-mono text-xs break-all text-base-content/65">{skill.path.replace(/\/SKILL\.md$/, "/")}</p>
        </>
      ),
    });
    if (ok) remove.mutate(skill.name);
  };

  return (
    <>
      <ErrorNote error={toggle.error ?? remove.error ?? global_.error} />
      <ul className="divide-base-content/10 divide-y">
        {skills.map((skill) => (
          <SkillRow
            key={skill.name}
            skill={skill}
            expanded={open === skill.name}
            onExpand={() => setOpen(open === skill.name ? null : skill.name)}
            editable={editable}
            busy={toggle.isPending || remove.isPending}
            switching={toggle.isPending && toggle.variables?.skill === skill.name ? toggle.variables.agent : undefined}
            onToggle={(agent, enabled) => toggle.mutate({ skill: skill.name, agent, enabled })}
            onDelete={() => void confirmDelete(skill)}
            onToggleGlobal={() => void confirmGlobal(skill)}
            unsaved={unsaved}
          />
        ))}
      </ul>
      {dialog}
      {!editable ? (
        <p className="pt-3 text-xs text-base-content/65">Read only: you need the operator role to switch skills.</p>
      ) : null}
    </>
  );
}

function SkillRow({
  skill,
  expanded,
  onExpand,
  editable,
  busy,
  onToggle,
  onDelete,
  onToggleGlobal,
  switching,
  unsaved,
}: {
  /** Its texts as typed and not saved, kept by the page: they outlive the row and the file being closed. */
  unsaved: UnsavedTexts;
  /** The agent whose switch for this skill is being saved, which spins. */
  switching?: string;
  skill: CatalogSkill;
  expanded: boolean;
  onExpand: () => void;
  editable: boolean;
  busy: boolean;
  onToggle: (agent: string, enabled: boolean) => void;
  onDelete: () => void;
  onToggleGlobal: () => void;
}) {
  const on = skill.agents.filter(ticked);
  const orchestrator = useOrchestrator();
  const agents = useAgentOrder(skill.agents, (agent) => agent.id);
  const Icon = skill.scope === "builtin" ? Package : BookOpen;

  return (
    <li className="py-3">
      <div className="flex items-start gap-2 sm:gap-3">
        <button
          type="button"
          onClick={onExpand}
          className="btn btn-ghost btn-xs mt-0.5 shrink-0 px-1"
          aria-label={expanded ? `Collapse ${skill.name}` : `Read ${skill.name}`}
          aria-expanded={expanded}
        >
          {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        </button>

        <Icon size={16} className="mt-1 hidden shrink-0 opacity-50 sm:block" />

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium [overflow-wrap:anywhere]">{skill.name}</span>
            {skill.scope === "builtin" ? (
              <span className="badge badge-ghost badge-sm shrink-0 font-mono" title="Ships with Nouride.">
                Built in
              </span>
            ) : skill.replacesBuiltin ? (
              <span className={`badge badge-ghost badge-sm font-mono ${BADGE_WRAPS}`} title="Nouride ships a skill of this name, and this copy is used in its place. Deleted, the one Nouride ships is back.">
                Replaces a built-in
              </span>
            ) : null}
            {/* Its "3/8 on" are the agents' own ticks, kept for when it is switched back on: without this, a row
                under Off saying three agents have it on reads as a mistake. */}
            {skill.offGlobally ? (
              <span className="badge badge-warning badge-sm shrink-0 font-mono" title="Its power button, at the end of the row, switches it back on: each agent's own switch then decides.">
                Off for every agent
              </span>
            ) : null}
            {skill.missing.length > 0 ? (
              <span className={`badge badge-warning badge-sm gap-1 font-mono ${BADGE_WRAPS}`}>
                <TriangleAlert size={11} /> needs {skill.missing.join(", ")}
              </span>
            ) : skill.requires.length > 0 ? (
              <span className={`badge badge-ghost badge-sm gap-1 font-mono ${BADGE_WRAPS}`}>
                <CircleCheck size={11} /> {skill.requires.join(", ")}
              </span>
            ) : null}
            {/*
              A second axis, and it says who rather than whether: host software is missing for the
              whole box, a tool is missing for one agent. The names go here; the per-agent gap is on
              the agent's own chip below, where the decision about that agent is made.
            */}
            {skill.needsTools.length > 0 ? (
              <span className={`badge badge-ghost badge-sm gap-1 font-mono ${BADGE_WRAPS}`} title="Nouride tools this skill calls">
                <Wrench size={11} /> {skill.needsTools.join(", ")}
              </span>
            ) : null}
          </div>
        </div>

        <div className="mt-1 hidden shrink-0 text-right text-xs text-base-content/65 sm:block">
          <div title="The agents whose own switch is on, with every tool this skill needs.">
            {on.length}/{skill.agents.length} on
          </div>
          <div>{skill.lastUsedAt ? `read ${new Date(skill.lastUsedAt).toISOString().slice(0, 10)}` : "no read on record"}</div>
          {/* Counted from the release that began counting, so a number is said only once there is one. */}
          {skill.reads > 0 ? <div>{readsSaid(skill.reads, skill.readsSinceChange)}</div> : null}
        </div>

        {/*
          Off for every agent at once: the other axis from the per-agent chips above.

          A built-in has no other removal: it ships inside the executable, so deleting it is refused
          and would be undone by the next upgrade anyway. Switching it off one agent at a time is the
          same intent expressed six times, and it does not hold — the next agent created would carry
          the skill again with nothing to say why.

          Shown for pool skills too. The mechanism does not care, and "off everywhere but not
          deleted" is a real state: kept for reference, or paused while it is rewritten.
        */}
        <button
          type="button"
          className={`btn btn-xs mt-0.5 shrink-0 ${skill.offGlobally ? "btn-warning" : "btn-ghost"}`}
          disabled={!editable || busy}
          onClick={onToggleGlobal}
          aria-label={`${skill.offGlobally ? "Switch on" : "Switch off"} ${skill.name} for every agent`}
          title={
            skill.offGlobally
              ? "Off for every agent. Click to hand it back to the per-agent switches."
              : "Switch off for every agent, whatever their own settings say"
          }
        >
          {skill.offGlobally ? <PowerOff size={13} /> : <Power size={13} />}
        </button>

        {/*
          Absent for a built-in rather than present and disabled. A greyed-out button invites a
          click and then explains itself; there is no version of this page where deleting one is
          possible, so the honest control is no control. The badge beside the name already says why.
        */}
        {skill.scope === "builtin" ? null : (
          <button
            type="button"
            className="btn btn-ghost btn-xs text-error mt-0.5 shrink-0"
            disabled={!editable || busy}
            onClick={onDelete}
            aria-label={`Delete ${skill.name}`}
            title="Delete this skill for every agent"
          >
            <Trash2 size={13} />
          </button>
        )}
      </div>

      {/* Below the name and its switches, across the row from the chevron on: beside them, a phone left it a third of
          its width. */}
      <div className="pl-8 sm:pl-16">
        <p className="mt-0.5 text-xs text-base-content/65">{skill.description || "No description."}</p>

        <SkillAgents skill={skill} agents={agents} orchestrator={orchestrator} editable={editable} busy={busy} switching={switching} onToggle={onToggle} />
      </div>

      {expanded ? (
        <>
          <SkillSource name={skill.name} editable={editable && skill.scope !== "builtin"} typed={unsaved.texts[skill.name] ?? null} setTyped={(next) => unsaved.keep(skill.name, next)} />
          <SkillFiles name={skill.name} editable={editable && skill.scope !== "builtin"} unsaved={unsaved} />
        </>
      ) : null}
    </li>
  );
}

/**
 * The row's switches, one per agent: on, off, on without a tool the skill needs, or a quiet mark for a coding CLI's
 * agent that is never given such a tool.
 */
function SkillAgents({
  skill,
  agents,
  orchestrator,
  editable,
  busy,
  switching,
  onToggle,
}: {
  skill: CatalogSkill;
  agents: CatalogSkill["agents"];
  orchestrator: ReturnType<typeof useOrchestrator>;
  editable: boolean;
  busy: boolean;
  switching?: string;
  onToggle: (agent: string, enabled: boolean) => void;
}) {
  return (
    <>
      {/*
        Toggles, one per agent, on the row itself. A matrix column per agent looked tidier and
        broke at four agents on a phone — and this is a page an operator opens from a phone.
      */}
      <div className="mt-2 flex flex-wrap gap-2">
        {agents.map((agent) =>
          // A coding CLI's agent that is never given a tool this needs (0.8.13): not a warning to act on — no pack
          // edit changes it, and its CLI is not given the skill — so a quiet mark, not a switch.
          agent.notForCli && agent.notForCli.length > 0 ? (
            <span
              key={agent.id}
              className="badge badge-sm badge-ghost gap-1 font-mono text-base-content/65"
              title={`${agent.displayName} answers through a coding CLI, which is never given ${agent.notForCli.join(", ")}: this skill is not given to it.`}
            >
              – <AgentName id={agent.id} orchestrator={orchestrator} size={10} />
            </span>
          ) : (
            <button
              key={agent.id}
              type="button"
              disabled={!editable || busy}
              onClick={() => onToggle(agent.id, !agent.enabled)}
              className={`badge badge-sm cursor-pointer gap-1 max-sm:min-h-8 ${
                agent.enabled
                  ? agent.missingTools.length > 0
                    ? "badge-warning"
                    : "badge-primary"
                  : "badge-ghost text-base-content/65"
              }`}
              title={
                agent.missingTools.length > 0 && agent.enabled
                  ? `On for ${agent.displayName}, but ${agent.displayName} does not have ${agent.missingTools.join(", ")}, which this skill needs, so it cannot use it. Switch ${agent.missingTools.length === 1 ? "that tool" : "those tools"} on under Tools in ${agent.displayName}'s settings, or switch the skill off here.`
                  : agent.enabled
                    ? `On for ${agent.displayName}${agent.decided ? " (chosen)" : " (default)"}. Click to switch off`
                    : `Off for ${agent.displayName}. Click to switch on`
              }
            >
              {switching === agent.id ? <Spinner className="size-2.5" /> : agent.enabled ? (agent.missingTools.length > 0 ? "!" : "✓") : "✕"} <AgentName id={agent.id} orchestrator={orchestrator} size={10} />
            </button>
          ),
        )}
        {skill.agents.length === 0 ? (
          <span className="text-xs text-base-content/65">No agents are loaded.</span>
        ) : null}
      </div>
    </>
  );
}
