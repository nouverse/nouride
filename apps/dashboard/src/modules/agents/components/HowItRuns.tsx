/**
 * How an agent on a model runs: its provider, its model, and its lighter and stronger models, each with the effort it
 * thinks at, saved with one button. They were three cards with a Save each (the model, its effort, its tiers), and a
 * tier's effort was a dropdown under a field: a person changing "what it runs on" pressed three buttons and learned
 * two controls for one question.
 *
 * The lighter and the stronger model are the pack's own `small_model` / `high_model`: empty, each follows the one set
 * for every agent (on the same provider) or this agent's model. An effort left on its first chip is not written, so a
 * change to what it follows reaches this agent.
 *
 * `own`: drawn under an agent a coding app answers, for the model Nouride's own work around it runs on. Its efforts
 * are the ones set with its coding app's models, the pack having one of each, so none is offered a second time here.
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Check, RefreshCw } from "lucide-react";
import type { AgentSummary } from "@nouride/wire";
import { BESIDE_OTHERS, ModelEffort, type EffortPick } from "@/commons/components/models/ModelEffort";
import { ProviderSelect } from "@/commons/components/providers/ProviderSelect";
import { Card, ErrorNote, Field } from "@/commons/components/ui/ui";
import { useSaved } from "@/commons/hooks/use-saved";
import { useShownMutation } from "@/commons/hooks/use-shown-mutation";
import { api } from "@/commons/lib/api";
import { EFFORT_LEVELS } from "@/commons/lib/api.agents";
import { offeredProfiles } from "@/commons/lib/bundled-gateway";
import { chatModels } from "@/commons/lib/model-kind";
import { unlessSent, without } from "@/commons/lib/unsent";
import { AgentWindow } from "./AgentWindow";
import { NougateHidden } from "./NougateStanding";

type Tier = "small" | "high";
const TIERS = ["small", "high"] as const;

/** What each of the two is for, over its field and under it. */
const TIER_WORDS: Record<Tier, { label: string; effort: string; hint: string }> = {
  small: { label: "Lighter model, for small jobs", effort: "Lighter model's effort", hint: "Quick, simple work it hands off: a lookup, a check, a summary." },
  high: { label: "Stronger model, for hard jobs", effort: "Stronger model's effort", hint: "Hard work that has to be right: a subtle bug, a design, a review. Its missions work on it." },
};

/** Its own `[llm] effort` as the chips hold it: "" where it follows the one set for every agent. */
function ownEffort(agent: Pick<AgentSummary, "effort" | "effortDefault">): string {
  return !agent.effort || agent.effort === agent.effortDefault ? "" : agent.effort;
}

/** A tier's first chip: the effort set for every agent's tier where there is one, else this agent's own Effort. */
export function tierFollows(install: string | null | undefined): string {
  return install ? `Default (${install})` : "Same as Effort";
}

/** A tier's pick. One put back as the daemon has it is no pick: kept, it was sent over a change made meanwhile. */
function picked(was: Partial<Record<Tier, string>>, tier: Tier, next: string, kept: string): Partial<Record<Tier, string>> {
  const { [tier]: _before, ...others } = was;
  return next === kept ? others : { ...others, [tier]: next };
}

export function HowItRuns({ agent, editable, own = false }: { agent: AgentSummary; editable: boolean; own?: boolean }) {
  const queryClient = useQueryClient();
  const saved = useSaved();
  const providers = useQuery({ queryKey: ["providers"], queryFn: api.providers, retry: false });
  /** Each field as changed; absent follows the daemon until it is touched. */
  const [provider, setProvider] = useState<string | null>(null);
  const [model, setModel] = useState<string | null>(null);
  const [effort, setEffort] = useState<string | null>(null);
  const [tierModel, setTierModel] = useState<Partial<Record<Tier, string>>>({});
  const [tierEffort, setTierEffort] = useState<Partial<Record<Tier, string>>>({});

  const currentProvider = provider ?? agent.provider ?? "";
  const currentModel = model ?? agent.model ?? "";
  const currentEffort = effort ?? ownEffort(agent);
  const tiers = agent.tiers;
  const modelOf = (tier: Tier) => tierModel[tier] ?? tiers?.[tier].own ?? "";
  const effortOf = (tier: Tier) => tierEffort[tier] ?? tiers?.[tier].effort?.own ?? "";

  const profiles = offeredProfiles(providers.data?.providers ?? [], agent.provider);
  const profile = profiles.find((entry) => entry.name === currentProvider);
  const modelList = useQuery({ queryKey: ["provider-models", currentProvider], queryFn: () => api.providerModels(currentProvider), enabled: !!currentProvider, staleTime: 5 * 60 * 1000, retry: false });
  const fetchModels = useMutation({ mutationFn: () => api.providerModels(currentProvider), onSuccess: (data) => queryClient.setQueryData(["provider-models", currentProvider], data) });
  const models = modelList.data?.ok ? chatModels(modelList.data.models) : [];

  const modelDirty = currentProvider !== agent.provider || currentModel.trim() !== agent.model;
  const effortDirty = !own && agent.effort !== undefined && currentEffort !== ownEffort(agent);
  const tierChanges: Record<string, string | null> = {
    ...Object.fromEntries(TIERS.filter((tier) => tiers && modelOf(tier).trim() !== (tiers[tier].own ?? "")).map((tier) => [tier, modelOf(tier).trim() || null])),
    ...Object.fromEntries(TIERS.filter((tier) => !own && tiers?.[tier].effort && effortOf(tier) !== (tiers[tier].effort?.own ?? "")).map((tier) => [`${tier}Effort`, effortOf(tier) || null])),
  };
  const dirty = modelDirty || effortDirty || Object.keys(tierChanges).length > 0;

  // One press, each part that changed sent to where it is kept: the model first, which reloads the agent the others are
  // then written for. One that is refused stops the rest, and its reason is said under the form.
  const save = useShownMutation({
    mutationFn: async () => {
      const sent = { provider, model, effort, tierModel, tierEffort };
      let answer: unknown = { ok: true };
      if (modelDirty) answer = await api.saveAgentModel(agent.id, { provider: currentProvider, model: currentModel.trim() });
      if (effortDirty) answer = await api.saveAgentEffort(agent.id, currentEffort || "default");
      if (Object.keys(tierChanges).length > 0) answer = await api.saveAgentTiers(agent.id, tierChanges);
      return { answer, sent };
    },
    onSuccess: ({ answer, sent }) => {
      saved(answer, `${agent.displayName || agent.id} runs as set`, "From its next turn, and the next piece of work it hands off.");
      setProvider(unlessSent(sent.provider));
      setModel(unlessSent(sent.model));
      setEffort(unlessSent(sent.effort));
      setTierModel((was) => without(was, sent.tierModel));
      setTierEffort((was) => without(was, sent.tierEffort));
    },
    // Also after a refusal: what was sent before it was kept, and the page shows it.
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["status"] }),
  });

  const levels: EffortPick | undefined =
    own || agent.effort === undefined
      ? undefined
      : {
          value: currentEffort,
          onChange: (next: string) => setEffort(unlessSent(ownEffort(agent))(next)),
          levels: EFFORT_LEVELS,
          follow: `Default${agent.effortDefault ? ` (${agent.effortDefault})` : ""}`,
          hint: currentEffort ? `Each request asks for ${currentEffort}. A model that refuses it is sent none. A chat's own pick comes before it.` : agent.effortDefault ? `Follows the effort set for every agent, ${agent.effortDefault}.` : "No effort is asked for: the model thinks as its provider has it.",
        };

  return (
    <Card title={own ? "Its model" : "How it runs"} description={own ? undefined : "The model it answers with, the two it hands work to, and how long each thinks before it answers."}>
      <form
        className="space-y-5"
        data-how-it-runs
        onSubmit={(event) => {
          event.preventDefault();
          if (dirty) save.mutate();
        }}
      >
        <div className="space-y-2 lg:max-w-sm">
          <Field label="Provider" hint={profile ? `At ${profile.baseUrl}` : "Set up on the Models page."}>
            <ProviderSelect profiles={profiles} value={currentProvider} onChange={(next) => setProvider(unlessSent(agent.provider)(next))} disabled={!editable} />
          </Field>
          <NougateHidden providers={providers.data?.providers ?? []} />
        </div>

        {/* The three side by side from a laptop's width: the model, then the two it hands work to, each with its effort. */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3" data-tiers>
          <ModelEffort
            label="Model"
            hint="Pick one from the list, or type a model's name this provider takes."
            model={{ value: currentModel, onChange: (next) => setModel(unlessSent(agent.model)(next)), options: models, loading: modelList.isLoading }}
            effort={levels}
            disabled={!editable}
            {...(levels ? { className: BESIDE_OTHERS } : {})}
          />
          {TIERS.map((tier) =>
            tiers ? (
              <ModelEffort
                key={tier}
                label={TIER_WORDS[tier].label}
                hint={`${TIER_WORDS[tier].hint} Empty: ${tiers[tier].inherits}.`}
                model={{ value: modelOf(tier), onChange: (next) => setTierModel((was) => picked(was, tier, next, tiers[tier].own ?? "")), options: models, loading: modelList.isLoading, placeholder: tiers[tier].inherits }}
                effort={own || !tiers[tier].effort ? undefined : { value: effortOf(tier), onChange: (next) => setTierEffort((was) => picked(was, tier, next, tiers[tier].effort?.own ?? "")), levels: EFFORT_LEVELS, follow: tierFollows(tiers[tier].effort.install) }}
                effortLabel={TIER_WORDS[tier].effort}
                disabled={!editable}
                {...(levels ? { className: BESIDE_OTHERS } : {})}
              />
            ) : null,
          )}
        </div>

        <AgentWindow agent={agent} />
        {profile && !profile.hasCredential ? (
          <div className="alert alert-warning bg-warning/10 border border-warning/30 text-warning text-xs rounded-xl p-3">
            <span>This provider has no API key yet. Add one on the Models page.</span>
          </div>
        ) : null}
        {modelList.data && !modelList.data.ok ? (
          <p className="text-base-content/65 text-xs">Could not list its models ({modelList.data.plain ?? modelList.data.error ?? "no answer"}). You can type the model's exact name instead.</p>
        ) : null}
        {own ? <p className="text-base-content/65 text-xs" data-own-efforts>Each thinks at the effort set above, with its coding app's models.</p> : null}

        <ErrorNote error={save.error ?? fetchModels.error} />
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" className="btn btn-primary btn-sm rounded-xl gap-1.5 shadow-xs active:scale-95 transition-all" disabled={!editable || !dirty || !currentModel.trim() || save.isPending}>
            {save.isPending ? <span className="loading loading-spinner loading-xs" /> : <Check size={14} aria-hidden="true" />}
            Save
          </button>
          <button type="button" className="btn btn-ghost btn-sm rounded-xl gap-2 font-medium active:scale-95 transition-all" disabled={!profile || fetchModels.isPending} onClick={() => fetchModels.mutate()}>
            {fetchModels.isPending ? <span className="loading loading-spinner loading-xs" /> : <RefreshCw size={14} aria-hidden="true" />}
            Fetch Models
          </button>
          {save.isSuccess && !dirty ? <span className="text-success text-xs font-semibold">Saved.</span> : null}
        </div>
      </form>
    </Card>
  );
}
