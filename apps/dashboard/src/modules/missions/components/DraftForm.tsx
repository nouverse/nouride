/**
 * A draft changed before it starts (0.8.11): the new-mission form's fields, its own three limits and its
 * brief, prefilled from the draft. Only what was changed is sent; the daemon checks it as a start and says what changed,
 * and sends the draft's notice to its chat again. A started mission has no such form: its checks stay its own.
 */

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import { api } from "@/commons/lib/api";
import type { MissionEdit, MissionView } from "@nouride/wire";
import { useToast } from "@/commons/components/ui/toast";
import { SearchSelect } from "@/commons/components/ui/SearchSelect";
import { ErrorNote, Field } from "@/commons/components/ui/ui";
import { checksIn } from "@/commons/lib/mission-checks";
import { missionName } from "@/commons/lib/mission-name";
import { shortId } from "../lib/mission";
import { limitsAreNumbers, MILLION, OwnLimits } from "./OwnLimits";
import { GivenFiles } from "./GivenFiles";
import { SkipReviewer } from "./SkipReviewer";

/** The most a mission's name holds, as the daemon holds it to (`MISSION_TITLE_MAX`). */
const TITLE_MAX = 60;

interface Values {
  title: string;
  goal: string;
  checks: string;
  review: string;
  noReview: boolean;
  workdir: string;
  branch: string;
  /** The mission it starts after, by its id; empty for none. */
  after: string;
  hours: string;
  turns: string;
  /** In millions, as the Limits card takes them: 250, not 250000000, which nobody reads at a glance. */
  tokens: string;
  brief: string;
}

/** The form's values as the draft has them: its own folder shown as empty, as the new-mission form takes it. */
function valuesOf(mission: MissionView, brief: string | null, ownFolder: boolean): Values {
  return {
    title: mission.title ?? "",
    goal: mission.goal,
    checks: mission.checks.join("\n"),
    review: mission.review ?? "",
    noReview: !mission.reviewOn,
    workdir: ownFolder ? "" : mission.workdir,
    branch: mission.branch ?? "",
    after: mission.after?.id ?? "",
    hours: String(mission.limits.hours),
    turns: String(mission.limits.turns),
    tokens: String(mission.limits.tokens / MILLION),
    brief: brief ?? "",
  };
}

/** The draft's newer values, put into the fields the person has not changed: one they changed keeps their words. */
function followed(before: Values, typed: Values, now: Values): Values {
  return Object.fromEntries((Object.keys(now) as (keyof Values)[]).map((key) => [key, typed[key] === before[key] ? now[key] : typed[key]])) as unknown as Values;
}

/** What changed, as the route takes it — nothing else, so a field left alone is not judged again. */
function changeOf(before: Values, after: Values): MissionEdit {
  // With its last check taken away it has the reviewer again, whatever was ticked while it had some.
  const checks = checksIn(after.checks);
  const noReview = after.noReview && checks.length > 0;
  const number = (text: string) => Number(text.trim());
  // Its own limits, the ones retyped: tokens sent as tokens.
  const limits = {
    ...(after.hours.trim() !== before.hours.trim() ? { hours: number(after.hours) } : {}),
    ...(after.turns.trim() !== before.turns.trim() ? { turns: number(after.turns) } : {}),
    ...(after.tokens.trim() !== before.tokens.trim() ? { tokens: Math.round(number(after.tokens) * MILLION) } : {}),
  };
  return {
    ...(after.title.trim() !== before.title.trim() ? { title: after.title.trim() } : {}),
    ...(after.goal.trim() !== before.goal.trim() ? { goal: after.goal.trim() } : {}),
    ...(checks.join("\n") !== checksIn(before.checks).join("\n") ? { checks } : {}),
    ...(noReview !== before.noReview ? (noReview ? { noReview: true } : { noReview: false, ...(after.review.trim() ? { review: after.review.trim() } : {}) }) : !noReview && after.review.trim() !== before.review.trim() ? { review: after.review.trim() } : {}),
    ...(after.workdir.trim() !== before.workdir.trim() ? { workdir: after.workdir.trim() || null } : {}),
    ...(after.branch.trim() !== before.branch.trim() ? { branch: after.branch.trim() || null } : {}),
    ...(after.after !== before.after ? { after: after.after || null } : {}),
    ...(Object.keys(limits).length > 0 ? { limits } : {}),
    ...(after.brief !== before.brief ? { brief: after.brief } : {}),
  };
}

export function DraftForm({ mission, brief, ownFolder, writable, onClose, inputs = [] }: { mission: MissionView; brief: string | null; ownFolder: boolean; writable: boolean; onClose: () => void; /** The files it was given, by name and size. */ inputs?: { name: string; size: number }[] }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  // What the fields were filled from is kept beside what is typed. Compared with a newer copy of the draft instead (a
  // file taken away rewrites its brief), a field nobody touched read as changed and the old words were sent back.
  const saved = valuesOf(mission, brief, ownFolder);
  const [{ before, values }, setForm] = useState({ before: saved, values: saved });
  if (JSON.stringify(saved) !== JSON.stringify(before)) setForm({ before: saved, values: followed(before, values, saved) });
  const set = (key: keyof Values) => (value: string | boolean) => setForm((form) => ({ ...form, values: { ...form.values, [key]: value } }));
  const change = changeOf(before, values);
  // A limit that is no number, or emptied, is said here: sent with another change it was left out, and the draft kept
  // the limit it had while the answer said "Saved".
  const numbers = [values.hours, values.turns, values.tokens].every((typed) => typed.trim() !== "") && limitsAreNumbers(values);
  const ready = numbers && Object.keys(change).length > 0;
  // What it may start after: the reader's other missions not ended, and the one it follows now, whatever became of it.
  const listed = useQuery({ queryKey: ["missions", "followable"], queryFn: () => api.missions(), retry: false });
  const followable = (listed.data?.missions ?? []).filter((one) => one.id !== mission.id && (one.seen === "working" || one.seen === "needs_you" || one.id === before.after));
  // Given and taken away at once, apart from Save: each is a file in its folder and a line in its brief.
  const files = useMutation({
    mutationFn: (change: { add: File[] } | { remove: string }) => ("add" in change ? api.addMissionInputs(mission.id, change.add) : api.removeMissionInput(mission.id, change.remove)),
    onSuccess: (answer) => toast.success("Its files changed", answer.plain),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["missions"] }),
  });
  const save = useMutation({
    mutationFn: () => api.editMission(mission.id, change),
    onSuccess: (answer) => {
      // The page's words (0.8.23): what changed is the chat's list, a folder's path among it, and a brief's failure the
      // server's error.
      toast.success("Draft changed", answer.plain ?? (answer.briefFailed ? `${answer.changed.join(", ")}. The brief could not be written: ${answer.briefFailed}` : answer.changed.join(", ")));
      onClose();
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["missions"] }),
  });

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (ready) save.mutate();
      }}
    >
      <Field label="Name" hint="What the work is called, in a few words. Empty: named from its goal.">
        <input className="input input-sm w-full rounded-xl" maxLength={TITLE_MAX} value={values.title} readOnly={save.isPending} onChange={(e) => set("title")(e.target.value)} />
      </Field>
      <Field label="Goal" hint="What done looks like. Each turn starts from it.">
        <textarea className="textarea textarea-sm w-full rounded-xl leading-relaxed" rows={2} value={values.goal} readOnly={save.isPending} onChange={(e) => set("goal")(e.target.value)} />
      </Field>
      <Field label="Brief" hint="Kept in its folder: what the work is, why, what to read, what done means. Each turn starts from it.">
        <textarea className="textarea textarea-sm w-full rounded-xl font-mono text-xs leading-relaxed" rows={8} value={values.brief} readOnly={save.isPending} onChange={(e) => set("brief")(e.target.value)} />
      </Field>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Field label="Checks" hint="Commands that must pass in its folder, one per line.">
          <textarea className="textarea textarea-sm w-full rounded-xl font-mono text-xs" rows={3} value={values.checks} readOnly={save.isPending} onChange={(e) => set("checks")(e.target.value)} />
        </Field>
        <div className="space-y-3">
          <Field label="Review criteria" hint="What a second agent checks the result against. Empty: the goal itself.">
            <input className="input input-sm w-full rounded-xl" value={values.review} readOnly={save.isPending} disabled={values.noReview && checksIn(values.checks).length > 0} onChange={(e) => set("review")(e.target.value)} />
          </Field>
          <SkipReviewer checks={values.checks} skipped={values.noReview} onChange={set("noReview")} />
        </div>
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,14rem)]">
        <Field label="Folder" hint="An absolute path it works in. Empty: a folder of its own.">
          <input className="input input-sm w-full rounded-xl font-mono text-xs" value={values.workdir} readOnly={save.isPending} onChange={(e) => set("workdir")(e.target.value)} />
        </Field>
        <Field label="Branch" hint="The branch it works on, when the folder keeps a history of its changes.">
          <input className="input input-sm w-full rounded-xl font-mono text-xs" value={values.branch} readOnly={save.isPending} disabled={!values.workdir.trim()} onChange={(e) => set("branch")(e.target.value)} />
        </Field>
      </div>
      <Field label="Starts after" hint="Another mission it waits for: once you start this one, it begins when that one is done. None: it begins at once.">
        <span data-after-choice className="block">
          <SearchSelect
            small
            align="start"
            className="w-full"
            label="Starts after"
            searchLabel="Find a mission"
            noMatch={(typed) => `No mission called “${typed}”`}
            options={[
              { value: "", label: "None" },
              // The one it follows now, where it is no longer one that can be followed: shown, so the field says what is kept.
              ...(values.after && !followable.some((one) => one.id === values.after) ? [{ value: values.after, label: mission.after?.title ?? shortId(values.after) }] : []),
              ...followable.map((one) => ({ value: one.id, label: `${missionName(one)} · ${shortId(one.id)}` })),
            ]}
            value={values.after}
            onChange={set("after")}
          />
        </span>
      </Field>
      <GivenFiles hint="Given with its brief: kept in its folder and named in its brief, a picture shown to its first turn. Added and taken away at once." files={inputs} busy={files.isPending || !writable} onAdd={(picked) => files.mutate({ add: picked })} onRemove={(name) => files.mutate({ remove: name })} />
      <ErrorNote error={files.error} />
      {/* This mission's own, where it stops to ask whether to go on: the Limits card's three, for this one alone. */}
      <OwnLimits values={values} readOnly={save.isPending} onChange={(key, value) => set(key)(value)} note="Where this mission stops to ask you whether to go on. Only this one: the limits every mission starts with stay as they are." />

      <ErrorNote error={save.error} />

      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" className="btn btn-primary btn-sm rounded-xl shadow-xs transition-all active:scale-95" disabled={!writable || save.isPending || !ready}>
          {save.isPending ? <span className="loading loading-spinner loading-xs" /> : null}
          Save the draft
        </button>
        <button type="button" className="btn btn-ghost btn-sm gap-1.5 rounded-xl" onClick={onClose}>
          <X size={13} aria-hidden="true" /> Cancel
        </button>
        {!ready && <span className="text-[11px] text-base-content/65">{numbers ? "Nothing changed yet." : "A limit is a number: 12, or 0.5 for half an hour."}</span>}
      </div>
    </form>
  );
}
