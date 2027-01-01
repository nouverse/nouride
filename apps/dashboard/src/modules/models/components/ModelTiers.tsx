/**
 * The install's model tiers and each helper's tier: `[llm.defaults] model`, `small_model` and `high_model`, the effort
 * each works at for an agent that names none of its own, and the tier (or model) that compaction, the nightly pass,
 * the steering reply, image reading and skill learning each run on. A model and its effort are picked as everywhere
 * else (`ModelEffort`): a field that suggests, and chips under it.
 *
 * A button in the Models page's header that opens them in a dialog: it is the page's setting, not its content, and as a
 * panel between the tabs and the providers it pushed the list down and broke its scroll. A helper names a tier with one
 * word, and nothing changes until someone does — every helper is each agent's own model until then. An agent's own pair
 * is on its Brain tab.
 *
 * **Live.** The daemon resolves a tier where it is used, so a save applies to the next piece of work.
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Layers, X } from "lucide-react";
import { api } from "@/commons/lib/api";
import type { ModelTiersPatch, ModelTiersView, TierHelper } from "@nouride/wire";
import { isAdmin, useMe } from "@/commons/lib/session";
import { ErrorNote } from "@/commons/components/ui/ui";
import { Leaving, overPage } from "@/commons/components/ui/OverPage";
import { Details } from "@/commons/components/ui/Details";
import { BESIDE_OTHERS, ModelEffort } from "@/commons/components/models/ModelEffort";
import { SearchSelect } from "@/commons/components/ui/SearchSelect";
import { EFFORT_LEVELS } from "@/commons/lib/api.agents";
import { useSaved } from "@/commons/hooks/use-saved";
import { chatModels } from "@/commons/lib/model-kind";
import { showsError } from "@/commons/lib/held-read";
import { without } from "@/commons/lib/unsent";

/** Each helper, as a person knows it, and what its empty setting means — they do not all mean the same thing. */
const HELPERS: { key: TierHelper; label: string; setting: string; unset: string }[] = [
  { key: "summaryModel", label: "Compacting a long conversation", setting: "[llm.context] summary_model", unset: "Each agent's own model (or the pass's, when it names one)" },
  { key: "passModel", label: "The nightly memory pass", setting: "[memory] pass_model", unset: "Each agent's own model" },
  { key: "steerReplyModel", label: "The reply under a steered message", setting: "[queue] steer_reply_model", unset: "Each agent's own model" },
  { key: "imageModel", label: "Reading an image", setting: "[media] image_model", unset: "Each agent's own model, shown the picture" },
  { key: "learningModel", label: "Skill learning", setting: "[skills.learning] model", unset: "Each agent's own model" },
];

/**
 * The three tiers as the dialog draws them: the model's field and what it is for, and its effort with what the first
 * chip means there. The default's effort unset is none asked for; a tier's unset is each agent's own effort.
 */
const TIERS = [
  { model: "model", effort: "effort", label: "Model", effortLabel: "Effort", hint: "Every agent that names no model of its own runs on it, from its next message.", follow: "The model's own" },
  { model: "smallModel", effort: "smallEffort", label: "Lighter model, for small jobs", effortLabel: "Lighter model's effort", hint: "The cheapest. Empty: the model beside it.", follow: "Same as Effort" },
  { model: "highModel", effort: "highEffort", label: "Stronger model, for hard jobs", effortLabel: "Stronger model's effort", hint: "The strongest and the dearest. Empty: the model beside it.", follow: "Same as Effort" },
] as const;

const TIER_OPTIONS = [
  { value: "small", label: "Small tier (the cheapest)" },
  { value: "default", label: "Default tier (each agent's model)" },
  { value: "high", label: "High tier (the strongest)" },
];

/** The header's button, shown where the daemon answers for its tiers, with the three of them in its tooltip. */
export function ModelTiersButton() {
  const [open, setOpen] = useState(false);
  const view = useQuery({ queryKey: ["model-tiers"], queryFn: api.modelTiers, retry: false });
  // A daemon with no config file to write, or one too old to have tiers: no control rather than a dead one.
  if (showsError(view) || !view.data) return null;
  return (
    <>
      <button
        type="button"
        className="btn btn-ghost btn-sm rounded-xl gap-2 active:scale-95 transition-all"
        onClick={() => setOpen(true)}
        title={`Model tiers: ${tiersLine(view.data.defaults)}`}
      >
        <Layers size={16} aria-hidden="true" /> Model tiers
      </button>
      <Leaving value={open}>{() => <ModelTiersDialog onClose={() => setOpen(false)} />}</Leaving>
    </>
  );
}

/** The three tiers in a line: each one's model with the effort set for it, or that all three are the default. */
function tiersLine(defaults: ModelTiersView["defaults"]): string {
  const at = (model: string, effort: string) => `${model || defaults.model || "—"}${effort ? ` at ${effort}` : ""}`;
  if (!defaults.smallModel && !defaults.highModel && !defaults.smallEffort && !defaults.highEffort) return `all three are the default model${defaults.effort ? `, at ${defaults.effort}` : ""}`;
  return `small ${at(defaults.smallModel, defaults.smallEffort)} · default ${at(defaults.model, defaults.effort)} · high ${at(defaults.highModel, defaults.highEffort)}`;
}

function ModelTiersDialog({ onClose }: { onClose: () => void }) {
  const queryClient = useQueryClient();
  const me = useMe();
  const view = useQuery({ queryKey: ["model-tiers"], queryFn: api.modelTiers, retry: false });
  const provider = view.data?.defaults.provider ?? "";
  const modelList = useQuery({
    queryKey: ["provider-models", provider],
    queryFn: () => api.providerModels(provider),
    enabled: !!provider,
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
  /** What is being changed, by field; absent follows the daemon. */
  const [draft, setDraft] = useState<ModelTiersPatch>({});
  const saved = useSaved();
  const save = useMutation({
    mutationFn: (patch: ModelTiersPatch) => api.saveModelTiers(patch),
    onSuccess: async (answer, patch) => {
      saved(answer, `Model tiers: ${Object.keys(patch).length} setting(s) changed`, "From the next piece of work.");
      // A field changed since the press stays.
      setDraft((was) => without(was, patch));
      await queryClient.invalidateQueries({ queryKey: ["model-tiers"] });
      await queryClient.invalidateQueries({ queryKey: ["status"] });
    },
  });

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  if (showsError(view) || !view.data) return null;
  const live = view.data;
  const editable = live.editable && isAdmin(me.data ?? null);
  const models = modelList.data?.ok ? chatModels(modelList.data.models) : [];
  const value = <K extends keyof ModelTiersPatch>(key: K, current: string) => draft[key] ?? current;
  const helper = (key: TierHelper) => value(key, live.helpers[key]);
  const changed = (Object.keys(draft) as (keyof ModelTiersPatch)[]).filter((key) => {
    const current = key in live.helpers ? live.helpers[key as TierHelper] : live.defaults[key as Exclude<keyof ModelTiersPatch, TierHelper>];
    return (draft[key] ?? "").trim() !== current;
  });

  return overPage(
    <div className="modal modal-open" role="dialog" aria-label="Model tiers">
      <div className="modal-box flex max-h-[90dvh] max-w-3xl flex-col gap-5 overflow-y-auto overscroll-contain rounded-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-0.5">
            <h3 className="flex items-center gap-2 font-semibold">
              <Layers size={16} className="opacity-60" aria-hidden="true" /> Model tiers
            </h3>
            <p className="text-xs text-base-content/65">{tiersLine(live.defaults)}</p>
          </div>
          <button type="button" className="btn btn-ghost btn-sm rounded-xl" aria-label="Close" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <p className="text-xs text-base-content/65">
          An agent picks one of three models for the work it hands off (a helper, another agent's answer): small for
          quick, simple work, high for hard work that has to be right, default when it says nothing. A mission works on
          high. Unset, a tier is the default model, thinking at each agent's own effort. An agent on <b>{provider || "the default provider"}</b> uses these models; every agent uses these efforts. An agent's Brain tab can name its own.
        </p>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3" data-install-tiers>
          {TIERS.map((tier) => (
            <ModelEffort
              key={tier.model}
              label={tier.label}
              hint={tier.hint}
              model={{ value: value(tier.model, live.defaults[tier.model]), onChange: (next) => setDraft((was) => ({ ...was, [tier.model]: next })), options: models, loading: modelList.isLoading, ...(tier.model !== "model" && live.defaults.model ? { placeholder: live.defaults.model } : {}) }}
              effort={{ value: value(tier.effort, live.defaults[tier.effort]), onChange: (next) => setDraft((was) => ({ ...was, [tier.effort]: next })), levels: EFFORT_LEVELS, follow: tier.follow }}
              effortLabel={tier.effortLabel}
              disabled={!editable}
              className={BESIDE_OTHERS}
            />
          ))}
        </div>

        <fieldset className="space-y-3">
          <legend className="text-sm">What each helper runs on</legend>
          {HELPERS.map(({ key, label, unset }) => {
            const current = helper(key);
            const named = current !== "" && !TIER_OPTIONS.some((option) => option.value === current);
            return (
              // Not a <label>: a press on its words would press the list's button.
              <div key={key} className="grid grid-cols-1 gap-1 sm:grid-cols-[1fr_minmax(0,24rem)] sm:items-center" data-helper={key}>
                <span className="text-sm">{label}</span>
                <SearchSelect
                  small
                  align="start"
                  className="w-full"
                  label={label}
                  disabled={!editable}
                  options={[
                    { value: "", label: unset },
                    ...TIER_OPTIONS,
                    // A model of its own, set where the helper is: kept as a choice, so the list says what is in force.
                    ...(named ? [{ value: current, label: `${key === "passModel" && live.passProvider ? `${live.passProvider}/${current}` : current} (a model)` }] : []),
                  ]}
                  value={current}
                  onChange={(next) => setDraft((was) => ({ ...was, [key]: next }))}
                />
              </div>
            );
          })}
          <p className="text-xs text-base-content/65">
            A tier is each agent's own model of it, on its own provider. Choosing one for the nightly pass clears its
            provider; a model of its own for the pass is set on the Knowledge & Memory page.
          </p>
          {/* Where each is written, for whoever runs the server. */}
          <Details>
            <ul className="space-y-0.5">
              <li className="font-mono">[llm.defaults] model: the default model</li>
              {HELPERS.map(({ key, label, setting }) => (
                <li key={key}>
                  {label}: <span className="font-mono">{setting}</span>
                </li>
              ))}
            </ul>
          </Details>
        </fieldset>

        <ErrorNote error={save.error} />
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            className="btn btn-primary btn-sm rounded-xl shadow-xs active:scale-95 transition-all"
            disabled={!editable || changed.length === 0 || save.isPending}
            onClick={() => save.mutate(Object.fromEntries(changed.map((key) => [key, (draft[key] ?? "").trim()])))}
          >
            {save.isPending ? <span className="loading loading-spinner loading-xs" /> : null}
            Save
          </button>
          <span className="text-xs text-base-content/65">
            {editable ? "Live: applies to the next piece of work, no restart." : live.editable ? "Read only: you need the admin role." : "This cannot be changed from the dashboard on this server."}
          </span>
        </div>
      </div>
      <button type="button" className="modal-backdrop" aria-label="Close" onClick={onClose} />
    </div>,
  );
}
