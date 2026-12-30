/**
 * How an agent a coding app answers runs: the app's model, its lighter and its stronger one, each with the effort it
 * thinks at, and what the app may do without asking, saved with one button. The same rows, in the same order, as an
 * agent on a model has (`HowItRuns`), so a person who set one up knows the other.
 *
 * The models are the ones its coding app offers, or another name it takes. Each effort is offered from what the app
 * said it offers for the model it is on: one it does not offer is dimmed and said so, and the daemon refuses a lighter
 * or stronger model's effort the app does not offer, with the ones it does.
 */

import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import type { AgentCli, AgentSummary, CliPreset } from "@nouride/wire";
import { BESIDE_OTHERS, ModelEffort, type EffortPick, type LevelNote } from "@/commons/components/models/ModelEffort";
import { Card, ErrorNote, Field } from "@/commons/components/ui/ui";
import { useShownMutation } from "@/commons/hooks/use-shown-mutation";
import { api } from "@/commons/lib/api";
import { tierFollows } from "./HowItRuns";

/** Free in its folder on a server where nothing holds an agent to its folder: said as what it is there. */
const FREE_WITH_NO_WALL = "Works without asking. On this server it is not held to its folder: it can do anything Nouride can.";

const PRESETS: { id: CliPreset; label: string; summary: string }[] = [
  { id: "folder", label: "Free in its folder", summary: "Works without asking inside its own folder." },
  { id: "risky", label: "Ask when risky", summary: "Reads and edits its files by itself, and asks before what goes further." },
  { id: "all", label: "Ask for everything", summary: "Asks before every action it takes." },
];

type Tier = "small" | "high";
const TIERS = ["small", "high"] as const;

/** Its own `[llm] effort` as the chips hold it: "" where it follows the one set for every agent. */
function ownEffort(data: Pick<AgentCli, "effort" | "effortDefault">): string {
  return data.effort === null || data.effort === data.effortDefault ? "" : data.effort;
}

/** What the line under the Effort chips says: what is set, and whether its coding app took it. */
function effortHint(data: AgentCli, cliName: string): string {
  if (data.efforts.length === 0) return `${cliName} lists its efforts after a turn, where its model offers any; until then the one chosen is tried.`;
  if (data.effort === null) return `No effort is set for it: ${cliName} keeps its own.`;
  return data.efforts.some((entry) => entry.value === data.effort) ? `Its effort is ${data.effort}, set on ${cliName}.` : `Its effort is ${data.effort}, which this model does not offer: ${cliName} keeps its own.`;
}

export function CliHowItRuns({
  agentId,
  data,
  tiers,
  cliName,
  models,
  asking,
  admin,
  onSaved,
}: {
  agentId: string;
  data: AgentCli;
  /** Its lighter and stronger models' efforts, as the agent's own summary has them. */
  tiers: AgentSummary["tiers"];
  cliName: string;
  models: { value: string; name?: string }[];
  /** Its CLI is being asked for what it offers. */
  asking: boolean;
  admin: boolean;
  onSaved: () => Promise<void>;
}) {
  const queryClient = useQueryClient();
  const [permissions, setPermissions] = useState<CliPreset>(data.permissions);
  const [model, setModel] = useState(data.model ?? "");
  const [tierModel, setTierModel] = useState<Record<Tier, string>>({ small: data.smallModel ?? "", high: data.highModel ?? "" });
  const [effort, setEffort] = useState(ownEffort(data));
  /** Each tier's effort as picked; absent follows the daemon until it is touched. */
  const [tierEffort, setTierEffort] = useState<Partial<Record<Tier, string>>>({});
  useEffect(() => {
    setPermissions(data.permissions);
    setModel(data.model ?? "");
    setTierModel({ small: data.smallModel ?? "", high: data.highModel ?? "" });
    setEffort(ownEffort(data));
  }, [data.permissions, data.model, data.smallModel, data.highModel, data.effort, data.effortDefault]);

  const effortOf = (tier: Tier) => tierEffort[tier] ?? tiers?.[tier].effort?.own ?? "";
  // Each only when it changed: a page saved by someone who never touched a field writes nothing for it.
  const kept = { small: data.smallModel ?? "", high: data.highModel ?? "" };
  const changedModels = { ...(tierModel.small !== kept.small ? { small_model: tierModel.small } : {}), ...(tierModel.high !== kept.high ? { high_model: tierModel.high } : {}) };
  const changedEfforts = Object.fromEntries(TIERS.filter((tier) => tiers?.[tier].effort && effortOf(tier) !== (tiers[tier].effort?.own ?? "")).map((tier) => [`${tier}Effort`, effortOf(tier) || null]));
  const save = useShownMutation({
    mutationFn: async () => {
      // The efforts first: one its coding app does not offer is refused there, before anything else is written.
      if (Object.keys(changedEfforts).length > 0) await api.saveAgentTiers(agentId, changedEfforts);
      return await api.setAgentCli(agentId, { permissions, model, ...changedModels, ...(effort !== ownEffort(data) ? { effort: effort || "default" } : {}) });
    },
    onSuccess: async () => {
      setTierEffort({});
      await onSaved();
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["status"] }),
  });

  // "Saved." is said of what was sent: a field changed since is not saved.
  const edit = <T,>(set: (next: T) => void) => (next: T) => {
    if (save.isSuccess) save.reset();
    set(next);
  };

  const options = models.map((entry) => entry.value);
  const named = (value: string) => models.find((entry) => entry.value === value)?.name;
  const same = model.trim() ? "the model above" : `${cliName}'s default`;
  // What the two are for depends on where this agent's helpers run: through its coding app where that is its only
  // model, on Nouride's own model for it where it has one. What another agent asks of it reaches the coding app either way.
  const usedFor = (work: string) => (data.noModel ? `Used when it hands ${work} to a helper, or another agent asks it for some.` : `Used when another agent asks it for ${work}. Its own helpers run on Nouride's own model for it, below.`);
  const current = data.efforts.find((entry) => entry.current)?.value;
  // The level its coding app is on now is said under the model it answers with alone: it is that session's, and under
  // the lighter or the stronger model the same mark read as that model's own level.
  const noted = (level: string, answers: boolean): LevelNote | undefined => {
    const unoffered = data.efforts.length > 0 && !data.efforts.some((entry) => entry.value === level);
    if (unoffered) return { title: `${cliName} does not offer this for its model: it keeps its own`, dim: true };
    return answers && current === level ? { title: `${cliName} is on this now`, now: true } : undefined;
  };
  const levels = (pick: Pick<EffortPick, "value" | "onChange" | "follow" | "hint">, answers = false): EffortPick => ({ ...pick, levels: data.effortChoices, note: (level) => noted(level, answers) });
  const tierWords: Record<Tier, { label: string; effort: string; hint: string }> = {
    small: { label: "Lighter model, for small jobs", effort: "Lighter model's effort", hint: `${usedFor("quick, simple work")} Empty: ${same}.` },
    high: { label: "Stronger model, for hard jobs", effort: "Stronger model's effort", hint: `${usedFor("hard work that has to be right")} Its missions work on it too. Empty: ${same}.` },
  };

  return (
    <Card title="How it runs" description={`The model ${cliName} answers with, the two it hands work to, how long each thinks, and what it may do without asking.`}>
      <form className="space-y-5" data-how-it-runs onSubmit={(event) => { event.preventDefault(); save.mutate(); }}>
        {/* The three side by side from a laptop's width, as an agent on a model has them: the model, then a lighter and
            a stronger one of the same coding app for the work this agent hands to a helper or to another agent. Empty,
            everything runs on the first. */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3" data-cli-tiers>
          <ModelEffort
            label="Model"
            hint={models.length > 0 ? `One ${cliName} offers, or another name it takes. Empty: ${cliName}'s own default.` : asking ? `Asking ${cliName} for its models…` : `${cliName} lists its models here once a profile is signed in. Empty: its own default.`}
            model={{ value: model, onChange: edit(setModel), options, describe: named, placeholder: `${cliName}'s default` }}
            effort={levels({ value: effort, onChange: edit(setEffort), follow: `Default${data.effortDefault ? ` (${data.effortDefault})` : ""}`, hint: effortHint(data, cliName) }, true)}
            disabled={!admin}
            className={BESIDE_OTHERS}
          />
          {TIERS.map((tier) => (
            <ModelEffort
              key={tier}
              label={tierWords[tier].label}
              hint={tierWords[tier].hint}
              model={{ value: tierModel[tier], onChange: edit((next: string) => setTierModel((was) => ({ ...was, [tier]: next }))), options, describe: named, placeholder: `Same as ${same}` }}
              effort={tiers?.[tier].effort ? levels({ value: effortOf(tier), onChange: edit((next: string) => setTierEffort((was) => ({ ...was, [tier]: next }))), follow: tierFollows(tiers[tier].effort.install) }) : undefined}
              effortLabel={tierWords[tier].effort}
              disabled={!admin}
              className={BESIDE_OTHERS}
            />
          ))}
        </div>
        <Field group label="What it may do without asking" hint={`Each is ${cliName}'s own mode. What it asks comes to you as an approval, in chat or here.`} className="border-t border-base-content/[0.08] pt-5">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {PRESETS.map((preset) => (
              <label key={preset.id} className={`cursor-pointer rounded-xl border p-3 transition-colors ${permissions === preset.id ? "border-primary bg-primary/5" : "border-base-content/10"}`}>
                <input type="radio" className="radio radio-sm radio-primary mr-2" name="preset" checked={permissions === preset.id} onChange={() => edit(setPermissions)(preset.id)} disabled={!admin} />
                <span className="text-sm font-semibold">{preset.label}</span>
                <p className="text-base-content/65 mt-1 text-xs">{preset.id === "folder" && data.sharesUser ? FREE_WITH_NO_WALL : preset.summary}</p>
              </label>
            ))}
          </div>
          {data.asksAdmin ? (
            <p className="text-base-content/75 mt-2 text-xs" data-asks-admin>
              This agent is the orchestrator, the one anyone in a room reaches. What it asks, only an admin can answer.
            </p>
          ) : null}
        </Field>
        <ErrorNote error={save.error} />
        <div className="flex items-center gap-3">
          <button type="submit" className="btn btn-primary btn-sm rounded-xl active:scale-95" disabled={!admin || save.isPending}>Save</button>
          {save.isSuccess ? <span className="text-success text-xs font-semibold">Saved.</span> : null}
        </div>
      </form>
    </Card>
  );
}
