/**
 * The setup's second step: the first agent, a Nourider named Nourider, its headline and personality filled in for the
 * person to keep or change. On a model the provider step connected, or, where a coding CLI was chosen instead
 * (`CliWay.tsx`), answered through that CLI on the account that was signed in.
 */

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useShownMutation } from "@/commons/hooks/use-shown-mutation";
import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Check, Loader2, Sparkles } from "lucide-react";
import { HeadlineField } from "@/commons/components/ui/HeadlineField";
import { Combobox } from "@/commons/components/ui/Combobox";
import { useWide } from "@/commons/hooks/use-wide";
import { api } from "@/commons/lib/api";
import { chatModels } from "@/commons/lib/model-kind";
import type { ChosenCli } from "@/commons/components/agents/CliWay";

/**
 * What answers the agent: a model picked from the provider's, or, where a coding CLI was chosen, a line in its place.
 * Which models a CLI offers is known once it has answered, so there is none to pick here: its Brain tab has them.
 */
function ModelField({ cli, models, loading, value, onChange, wide }: { cli: ChosenCli | null; models: string[]; loading: boolean; value: string; onChange: (model: string) => void; wide: boolean }) {
  if (cli) {
    return (
      <p className="rounded-xl border border-base-content/10 bg-base-200/40 px-3 py-2 text-xs text-base-content/75" data-setup-cli-model>
        It answers through {cli.name}, on the model {cli.name} picks. You can choose another on its Brain tab once it has answered.
      </p>
    );
  }
  // A div rather than a `label` like its neighbours: the suggestion rows are buttons, and a wrapping label forwards
  // every click inside it to the input it names.
  return (
    <div className="space-y-1">
      <label htmlFor="setup-model" className="block text-[11px] font-bold uppercase tracking-wider text-base-content/70 font-mono">
        Model Name
      </label>
      {/* Chat models only, as every other model field offers: an embedding model headed the first agent's list. */}
      <Combobox id="setup-model" options={chatModels(models)} loading={loading} value={value} onChange={onChange} required listOnFocus={wide} listOnPress={wide} />
    </div>
  );
}

/** `cli`: the first agent answers through this coding CLI, on this account of it; it has no model to pick here. */
export function AgentStep({ cli, onBack }: { cli: ChosenCli | null; onBack: () => void }) {
  // The model's list as the field takes the focus: it starts empty, and nobody making their first agent knows a
  // model's name to type. Not on a phone, where the keyboard that focus brings up moves the list under the finger.
  const wide = useWide();
  const queryClient = useQueryClient();
  const cachedModels = queryClient.getQueryData<string[]>(["models"]);

  const { data: fetched, isLoading: modelsLoading } = useQuery({
    queryKey: ["models"],
    queryFn: async () => {
      const result = await api.setupModels();
      return result.models;
    },
    enabled: !cli && !cachedModels?.length,
    staleTime: Infinity,
  });

  const models = cachedModels?.length ? cachedModels : fetched ?? [];

  // The first agent is a Nourider named Nourider, as `nouride setup` makes it (`FIRST_AGENT`).
  const [id, setId] = useState("nourider");
  const [displayName, setDisplayName] = useState("Nourider");
  // Empty until the person types: the first model on the list was chosen for them, and rarely the one they wanted.
  const [model, setModel] = useState("");
  const [systemPrompt, setSystemPrompt] = useState("");
  const [headline, setHeadline] = useState("");
  const presets = useQuery({ queryKey: ["agent-presets"], queryFn: api.agentPresets, staleTime: 5 * 60 * 1000, retry: false });
  /**
   * The Nourider's headline and SOUL.md, filled in once they arrive, for the person to keep or change, as the New Agent form
   * fills a Nourider's. It had "My First Agent" and a generic prompt of its own. Once: a refetch never refills a field the
   * person emptied. Left empty when the presets do not come, the daemon writes the Nourider's (`service.ts`).
   */
  const filled = useRef(false);
  useEffect(() => {
    const first = presets.data?.presets.find((option) => option.id === "nourider");
    if (!first || filled.current) return;
    filled.current = true;
    setHeadline((current) => current || (first.headline ?? ""));
    setSystemPrompt((current) => current || (first.soul ?? ""));
  }, [presets.data]);
  const create = useShownMutation({
    mutationFn: () =>
      api.createAgent({
        id,
        display_name: displayName,
        system_prompt: systemPrompt,
        model: cli ? "" : model,
        preset: "nourider",
        ...(headline.trim() ? { headline: headline.trim() } : {}),
        // On the account that was signed in; the one an agent's pack means when it names none is left unnamed.
        ...(cli ? { external: { cli: cli.cli, ...(cli.account === "default" ? {} : { profile: cli.account }) } } : {}),
      }),
    // On to the memory step: the setup state now says there is an agent.
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["setup"] });
    },
  });

  // What the last press was told goes once a field is changed: it stayed under a form that had been corrected.
  const reset = create.reset;
  useEffect(() => reset(), [id, displayName, model, headline, systemPrompt, reset]);

  return (
    <div className="rounded-[22px] border border-base-content/[0.08] bg-base-100 p-6 sm:p-8 shadow-soft space-y-5">
      <form
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate();
        }}
      >
        <div className="flex flex-wrap items-center gap-2 text-success text-xs font-semibold">
          <Check size={16} />
          <span>{cli ? `${cli.name} is signed in. Now customize your agent.` : "Provider connected. Now customize your agent."}</span>
          {cli ? (
            <button type="button" className="ml-auto font-semibold text-base-content/65 hover:text-base-content" onClick={onBack}>
              Change
            </button>
          ) : null}
        </div>

        <div>
          <h2 className="text-lg font-bold tracking-tight text-base-content">Create your first agent</h2>
          {/* No switches: the first agent is always a Nourider (`presets.ts`), and tools can be changed on
              its page later. What it may do is said in one line rather than asked. */}
          <p className="text-base-content/65 text-sm mt-0.5">
            It can handle anything you ask, and checks with you before anything risky. Your other agents can turn to it too.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="block space-y-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-base-content/70 font-mono">Display Name</span>
            <input
              className="input w-full rounded-xl text-sm"
              value={displayName}
              onChange={(e) => {
                setDisplayName(e.target.value);
                setId(
                  e.target.value
                    .toLowerCase()
                    .replace(/[^a-z0-9-]+/g, "-")
                    .replace(/^-+|-+$/g, "")
                    .slice(0, 32),
                );
              }}
              required
            />
          </label>

          <label className="block space-y-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-base-content/70 font-mono">Agent ID</span>
            <input
              className="input w-full font-mono text-sm rounded-xl"
              value={id}
              onChange={(e) => setId(e.target.value)}
              required
            />
            <span className="block text-xs text-base-content/65" data-agent-id-hint>It cannot be changed later. The name can.</span>
          </label>
        </div>

        <ModelField cli={cli} models={models} loading={modelsLoading} value={model} onChange={setModel} wide={wide} />

        <div className="space-y-1">
          <label htmlFor="setup-headline" className="block text-[11px] font-bold uppercase tracking-wider text-base-content/70 font-mono">
            Headline
          </label>
          <HeadlineField value={headline} onChange={setHeadline} placeholder={presets.data?.presets.find((option) => option.id === "nourider")?.headline ?? "What to bring this agent"} id="setup-headline" />
        </div>

        <label className="block space-y-1">
          <span className="text-[11px] font-bold uppercase tracking-wider text-base-content/70 font-mono">Personality and instructions</span>
          <textarea
            className="textarea h-40 w-full font-mono text-sm rounded-xl leading-relaxed"
            value={systemPrompt}
            onChange={(e) => setSystemPrompt(e.target.value)}
          />
          <span className="block text-xs text-base-content/65">The Nourider's own personality, filled in. Change it now or any time on its Files tab.</span>
        </label>

        {create.isError && (
          <div className="alert alert-error bg-error/10 border border-error/30 text-error text-xs rounded-xl p-3 flex items-center gap-2">
            <AlertTriangle size={15} className="shrink-0" />
            <span>{(create.error as Error).message}</span>
          </div>
        )}

        <button
          type="submit"
          className="btn btn-primary w-full rounded-xl gap-2 shadow-md shadow-primary/25 font-semibold active:scale-95 transition-all text-sm"
          disabled={create.isPending}
        >
          {create.isPending ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />}
          Complete Setup & Enter Dashboard
        </button>
      </form>
    </div>
  );
}

