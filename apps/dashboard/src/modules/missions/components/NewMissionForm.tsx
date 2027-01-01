/**
 * A new mission from the dashboard: who does it, on which model and at what effort, what it is, and how it is judged
 * done (commands that must pass, a reviewer's criteria), with its brief and its own limits, the
 * fields a draft is changed with: they were only there, so a mission could be given neither as it was made. Its model
 * and its effort are picked as a chat's and a mission's page pick theirs (`ModelEffort`), from what its agent's
 * provider or coding CLI offers; left alone, it takes its agent's stronger model and that model's effort. Saved to the backlog it is a draft that
 * waits to be started, as an agent's is; "Start now" starts it at once. It reports to the dashboard's own chat;
 * nothing here parses a goal or a check, and a refusal (no such agent, a folder that is not an absolute path, a limit
 * out of its bounds) is the daemon's sentence, shown under it. One made and then refused its files, or its start, is not
 * made again: the form closes onto that draft and says what is missing.
 */

import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { api } from "@/commons/lib/api";
import { failureWords } from "@/commons/lib/api.client";
import { checksIn } from "@/commons/lib/mission-checks";
import type { AgentSummary, MissionStart, MissionView } from "@nouride/wire";
import { useOrchestrator } from "@/commons/components/agents/AgentName";
import { useToast } from "@/commons/components/ui/toast";
import { ErrorNote, Field } from "@/commons/components/ui/ui";
import { MissionWorker, switchedOn } from "./MissionWorker";
import { limitsAreNumbers, limitsTyped, MILLION, OwnLimits, type OwnLimitValues } from "./OwnLimits";
import { GivenFiles } from "./GivenFiles";
import { SkipReviewer } from "./SkipReviewer";

/** The form's fields as the route takes them: checks one per line, blanks dropped; a reviewer's words or none at all. */
export function startInput(draft: {
  agent: string;
  /** Its name; left empty, the daemon names it from its goal. */
  title?: string;
  goal: string;
  checks: string;
  review: string;
  noReview: boolean;
  workdir: string;
  /** Its brief; left empty, it has none and each turn starts from its goal alone. */
  brief?: string;
  /** Its own limits as typed, tokens in millions; each left empty is the limit every mission starts with. */
  limits?: OwnLimitValues;
  /** A model and an effort for it alone; each left empty is what it takes by itself, and is not sent. */
  model?: string;
  effort?: string;
}): MissionStart {
  const checks = checksIn(draft.checks);
  const limits = draft.limits ? limitsTyped(draft.limits) : {};
  return {
    agent: draft.agent,
    ...(draft.title?.trim() ? { title: draft.title.trim() } : {}),
    goal: draft.goal.trim(),
    ...(checks.length > 0 ? { checks } : {}),
    ...(draft.noReview && checks.length > 0 ? { noReview: true } : draft.review.trim() ? { review: draft.review.trim() } : {}),
    ...(draft.workdir.trim() ? { workdir: draft.workdir.trim() } : {}),
    ...(draft.brief?.trim() ? { brief: draft.brief.trim() } : {}),
    ...(Object.keys(limits).length > 0 ? { limits } : {}),
    ...(draft.model?.trim() ? { model: draft.model.trim() } : {}),
    ...(draft.effort ? { effort: draft.effort } : {}),
  };
}

export function NewMissionForm({
  agents,
  onSaved,
  onOpened,
  onCancel,
}: {
  agents: AgentSummary[];
  /** Saved to the backlog: a draft, not started. */
  onSaved: (mission: MissionView) => void;
  /** Its own page is to open: started, or made and left a draft short of what was asked. */
  onOpened: (mission: MissionView) => void;
  onCancel: () => void;
}) {
  const orchestrator = useOrchestrator();
  const [agent, setAgent] = useState("");
  const [model, setModel] = useState("");
  const [effort, setEffort] = useState("");
  const [title, setTitle] = useState("");
  const [goal, setGoal] = useState("");
  const [checks, setChecks] = useState("");
  const [review, setReview] = useState("");
  const [noReview, setNoReview] = useState(false);
  const [workdir, setWorkdir] = useState("");
  const [brief, setBrief] = useState("");
  const [limits, setLimits] = useState<OwnLimitValues>({ hours: "", turns: "", tokens: "" });
  /** Files given with its brief, held here until it is made: a draft is given them, then started if asked. */
  const [given, setGiven] = useState<File[]>([]);
  const toast = useToast();
  // The limits every mission starts with, shown in the empty fields: the Limits card's own read, shared with it.
  const settings = useQuery({ queryKey: ["mission-settings"], queryFn: api.missionSettings, retry: false });
  const usual = settings.data ? { hours: String(settings.data.limitHours), turns: String(settings.data.limitTurns), tokens: String(settings.data.limitTokens / MILLION) } : undefined;
  // The orchestrator where it can be given one, else the first agent that can.
  const offered = agents.filter(switchedOn);
  const chosen = agent || (offered.some((one) => one.id === orchestrator) ? orchestrator : null) || offered[0]?.id || "";

  // One form, two ends: saved to the backlog as a draft (the form's own button, as an agent's mission is one first),
  // or started now. Which was pressed goes with the request, so the answer is handed to the right end.
  const start = useMutation({
    mutationFn: async (draft: boolean) => {
      // With files it is made a draft first, given them, and started after: a started mission's files are fixed.
      const made = await api.startMission({ ...startInput({ agent: chosen, title, goal, checks, review, noReview, workdir, brief, limits, model, effort }), ...(draft || given.length > 0 ? { draft: true } : {}) });
      if (given.length === 0) return made;
      // The mission is made by now: what is refused from here is answered with it, not thrown. Thrown, the form stayed
      // as if nothing had been made, and the next press made a second one.
      let missed = `Not added: ${given.map((file) => file.name).join(", ")}. `;
      try {
        await api.addMissionInputs(made.mission.id, given);
        missed = "";
        if (draft) return made;
        const started = await api.actOnMission(made.mission.id, "accept");
        return { ...made, mission: started.mission };
      } catch (error) {
        const { said, detail } = failureWords(error);
        return { ...made, unfinished: { detail: `${missed}${said}`, ...(detail ? { details: detail } : {}) } };
      }
    },
    onSuccess: (made, draft) => {
      // Made, but its brief could not be kept: said, since the page that opens next shows none.
      if (made.plain) toast.error("Its brief was not kept", made.plain);
      if ("unfinished" in made) toast.show({ kind: "error", message: "Saved as a draft, not started", ...made.unfinished });
      if ("unfinished" in made || !draft) onOpened(made.mission);
      else onSaved(made.mission);
    },
  });
  const skips = noReview && checksIn(checks).length > 0;
  const numbers = limitsAreNumbers(limits);
  const ready = Boolean(chosen && goal.trim()) && numbers;

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (ready) start.mutate(true);
      }}
    >
      <div className="grid grid-cols-1 gap-4 md:grid-cols-[minmax(0,18rem)_1fr]">
        <MissionWorker worker={{ agent: chosen, model, effort }} onChange={(next) => { setAgent(next.agent); setModel(next.model); setEffort(next.effort); }} />
        {/* Beside the agent: what it is called, then what it is to do. */}
        <div className="min-w-0 space-y-4">
          <Field label="Name" hint="What the work is called, in a few words. Empty: named from its goal.">
            <input className="input input-sm w-full rounded-xl" maxLength={60} value={title} placeholder="The new API client" onChange={(e) => setTitle(e.target.value)} />
          </Field>
          <Field label="Goal" hint="What done looks like, in a sentence or two. The agent writes its own checklist from it.">
            <textarea
              className="textarea textarea-sm w-full rounded-xl leading-relaxed"
              rows={2}
              value={goal}
              placeholder="Upgrade the API to the new client and keep the tests green"
              onChange={(e) => setGoal(e.target.value)}
            />
          </Field>
          <Field label="Brief" hint="Optional. Kept in its folder: what the work is, why, what to read, what done means. Each turn starts from it.">
            <textarea className="textarea textarea-sm w-full rounded-xl font-mono text-xs leading-relaxed" rows={4} value={brief} onChange={(e) => setBrief(e.target.value)} />
          </Field>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Field label="Checks" hint="Commands that must pass in its folder, one per line. It is not done until they do.">
          <textarea
            className="textarea textarea-sm w-full rounded-xl font-mono text-xs"
            rows={3}
            value={checks}
            placeholder={"bun test\nbun run lint"}
            onChange={(e) => setChecks(e.target.value)}
          />
        </Field>
        <div className="space-y-3">
          <Field label="Review criteria" hint="What a second agent checks the result against. Empty: the goal itself.">
            <input
              className="input input-sm w-full rounded-xl"
              value={review}
              disabled={skips}
              placeholder="The changelog lists what breaks"
              onChange={(e) => setReview(e.target.value)}
            />
          </Field>
          <SkipReviewer checks={checks} skipped={noReview} onChange={setNoReview} />
        </div>
      </div>

      <Field label="Folder" hint="An absolute path it works in. Empty: a folder of its own under the agent's private workspace.">
        <input
          className="input input-sm w-full rounded-xl font-mono text-xs"
          value={workdir}
          placeholder="/home/you/projects/api"
          onChange={(e) => setWorkdir(e.target.value)}
        />
      </Field>

      <GivenFiles
        hint="Optional. Given with its brief: kept in its folder and named in its brief, a picture shown to its first turn."
        files={given.map((file) => ({ name: file.name, size: file.size }))}
        onAdd={(picked) => setGiven((now) => [...now.filter((one) => !picked.some((p) => p.name === one.name)), ...picked])}
        onRemove={(name) => setGiven((now) => now.filter((one) => one.name !== name))}
      />

      {/* This mission's own, where it stops to ask whether to go on: the Limits card's three, for this one alone. */}
      <OwnLimits
        values={limits}
        usual={usual}
        onChange={(key, value) => setLimits((now) => ({ ...now, [key]: value }))}
        note="Where this mission stops to ask you whether to go on. Only this one. Left empty, it has the limit every mission starts with."
      />

      <ErrorNote error={start.error} />

      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" className="btn btn-primary btn-sm min-h-11 rounded-xl shadow-xs transition-all active:scale-95 sm:min-h-8" disabled={!ready || start.isPending}>
          {start.isPending ? <span className="loading loading-spinner loading-xs" /> : null}
          Save to backlog
        </button>
        <button type="button" className="btn btn-sm min-h-11 rounded-xl border-base-content/15 sm:min-h-8" disabled={!ready || start.isPending} onClick={() => start.mutate(false)}>
          Start now
        </button>
        <button type="button" className="btn btn-ghost btn-sm rounded-xl" onClick={onCancel}>
          Cancel
        </button>
        {!ready && <span className="text-[11px] text-base-content/65">{numbers ? "Needs an agent and a goal." : "A limit is a number: 12, or 0.5 for half an hour."}</span>}
      </div>
    </form>
  );
}
