/**
 * What answers an agent, changed: from a model to a coding app, from one coding app to another, or back to a model.
 * A dialog of three steps, because the two kinds need different things: which kind, then which one of that kind (a
 * coding app installed and signed in right there, as in the setup; or a provider and a model), then what will change,
 * read before it does.
 *
 * It is rare and it changes who the agent is to talk to, so it is not a field on the page: the page says what answers
 * now and opens this. The daemon could do each of these since coding CLIs came, from its command line alone.
 */

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { ArrowLeft, ArrowRight, Cpu, Terminal, X } from "lucide-react";
import type { AgentSummary } from "@nouride/wire";
import { api } from "@/commons/lib/api";
import { offeredProfiles } from "@/commons/lib/bundled-gateway";
import { chatModels } from "@/commons/lib/model-kind";
import { CliWay, type ChosenCli } from "@/commons/components/agents/CliWay";
import { Combobox } from "@/commons/components/ui/Combobox";
import { overPage } from "@/commons/components/ui/OverPage";
import { ErrorNote, Field } from "@/commons/components/ui/ui";
import { useSaved } from "@/commons/hooks/use-saved";
import { useTopOnChange } from "@/commons/hooks/use-top-on-change";
import { useWide } from "@/commons/hooks/use-wide";
import { nougateStanding, ProviderWays } from "./NougateStanding";

type Step = "kind" | "cli" | "model" | "check";
type To = { kind: "cli"; cli: ChosenCli } | { kind: "model"; provider: string; model: string };

/** What answers an agent now, as one line says it. */
export function answeredByWords(agent: Pick<AgentSummary, "external" | "provider" | "model">): string {
  if (agent.external) return `${agent.external.name ?? agent.external.cli}, account "${agent.external.profile}"`;
  return agent.model ? `${agent.model} on ${agent.provider}` : "No model yet";
}

const toWords = (to: To): string => (to.kind === "cli" ? `${to.cli.name}, account "${to.cli.account}"` : `${to.model} on ${to.provider}`);

/** Whether a choice is what answers the agent already: there is then nothing to switch. */
export function sameAnswer(agent: Pick<AgentSummary, "external" | "provider" | "model">, to: To): boolean {
  if (to.kind === "cli") return agent.external?.cli === to.cli.cli && agent.external.profile === to.cli.account;
  return !agent.external && agent.provider === to.provider && agent.model === to.model;
}

export function ChangeAnsweredBy({ agent, onClose }: { agent: AgentSummary; onClose: () => void }) {
  const name = agent.displayName || agent.id;
  const [step, setStep] = useState<Step>("kind");
  const [to, setTo] = useState<To | null>(null);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const saved = useSaved();
  const status = useQuery({ queryKey: ["status"], queryFn: api.status });
  // Not known yet is taken as the orchestrator: the shorter list, never one the daemon would refuse.
  const orchestrator = status.data ? status.data.orchestrator === agent.id : true;

  const change = useMutation({
    mutationFn: async (next: To) => {
      if (next.kind === "cli") return api.setAnsweredBy(agent.id, { cli: next.cli.cli, profile: next.cli.account });
      // Its model first: an agent made on a coding app alone has none, and is not left with nothing to answer it.
      if (agent.provider !== next.provider || agent.model !== next.model) await api.saveAgentModel(agent.id, { provider: next.provider, model: next.model });
      return agent.external ? api.setAnsweredBy(agent.id, { cli: null }) : { ok: true as const };
    },
    onSuccess: async (answer, next) => {
      await queryClient.invalidateQueries({ queryKey: ["status"] });
      // Everything else read about it is read again, and not waited for: its Brain tab, and its chats, which named
      // the one before in their head until the page was loaded again. Not waited for, because an agent no longer on a
      // coding app is refused its Brain tab's reads, and the page asks a refused read three more times before it
      // gives up, with the dialog still open.
      void queryClient.invalidateQueries();
      saved(answer, `${name} is answered by ${toWords(next)}`, "From its next message.");
      onClose();
      // Its page for what answers it now: a coding app's is Brain, a model's is Model.
      await navigate({ to: next.kind === "cli" ? "/agents/$agentId/cli" : "/agents/$agentId/model", params: { agentId: agent.id } });
    },
  });

  // Each step is read from its top, as a page is.
  const [body, setBody] = useState<HTMLDivElement | null>(null);
  useTopOnChange(body, step);
  const at = step === "kind" ? 1 : step === "check" ? 3 : 2;
  const back = step === "check" ? (to?.kind === "model" ? "model" : "cli") : "kind";

  return overPage(
    <div className="modal modal-open" role="dialog" aria-label={`Change what answers ${name}`} data-change-answered-by>
      {/* Its head stays where it is and the step scrolls under it: a step taller than the window took the title, the
          step's number and the close button up out of sight with it. */}
      <div className="modal-box flex max-h-[90dvh] max-w-2xl flex-col gap-4 overflow-hidden rounded-2xl">
        <div className="flex shrink-0 items-start justify-between gap-3" data-dialog-head>
          <div className="min-w-0 space-y-0.5">
            <h3 className="truncate font-semibold">Change what answers {name}</h3>
            <p className="text-base-content/65 text-xs" data-step>
              Step {at} of 3 · {step === "kind" ? "What should answer?" : step === "cli" ? "Which coding app?" : step === "model" ? "Which model?" : "Check and switch"}
            </p>
          </div>
          <button type="button" className="btn btn-ghost btn-sm rounded-xl" aria-label="Close" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        {step !== "kind" ? (
          <button type="button" className="btn btn-ghost btn-sm w-fit shrink-0 gap-1.5 rounded-xl" onClick={() => setStep(back)}>
            <ArrowLeft size={14} aria-hidden="true" /> Back
          </button>
        ) : null}

        <div ref={setBody} className="-mr-2 min-h-0 flex-1 space-y-4 overflow-y-auto pr-2" data-dialog-body>
        {step === "kind" ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Kind icon={<Terminal size={16} aria-hidden="true" />} title="A coding app" words="Claude Code, Codex and the others, on a subscription." now={agent.external !== undefined} onPick={() => setStep("cli")} />
            <Kind icon={<Cpu size={16} aria-hidden="true" />} title="A model" words="A model provider with an API key, or Nougate." now={agent.external === undefined} onPick={() => setStep("model")} />
          </div>
        ) : null}

        {step === "cli" ? (
          <CliWay
            {...(agent.external ? { current: agent.external.cli } : {})}
            orchestrator={orchestrator}
            onReady={(cli) => {
              setTo({ kind: "cli", cli });
              setStep("check");
            }}
          />
        ) : null}

        {step === "model" ? (
          <ModelStep
            agent={agent}
            onReady={(provider, model) => {
              setTo({ kind: "model", provider, model });
              setStep("check");
            }}
          />
        ) : null}

        {step === "check" && to ? (
          <div className="space-y-4" data-check>
            <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">
              <span>{answeredByWords(agent)}</span>
              <ArrowRight size={14} aria-hidden="true" />
              <span>{toWords(to)}</span>
            </p>
            <div className="text-base-content/75 space-y-1 text-sm">
              <p>Stays: its chats, its memory, its files and its skills.</p>
              {agent.external && !(to.kind === "cli" && to.cli.cli === agent.external.cli) ? (
                <p>Not carried over: what {agent.external.name ?? agent.external.cli} itself remembered of its sessions.</p>
              ) : null}
              {to.kind === "cli" && to.cli.cli !== agent.external?.cli ? <p>{to.cli.name} starts its own sessions from nothing, on its own model until you pick one on the Brain tab.</p> : null}
            </div>
            <ErrorNote error={change.error} />
            {sameAnswer(agent, to) ? <p className="text-base-content/65 text-sm">That is what answers it now.</p> : null}
            <button type="button" className="btn btn-primary btn-sm w-full rounded-xl font-semibold" disabled={change.isPending || sameAnswer(agent, to)} onClick={() => change.mutate(to)}>
              {change.isPending ? "Switching…" : "Switch"}
            </button>
          </div>
        ) : null}
        </div>
      </div>
    </div>,
  );
}

function Kind({ icon, title, words, now, onPick }: { icon: React.ReactNode; title: string; words: string; now: boolean; onPick: () => void }) {
  return (
    <button type="button" className="rounded-2xl border border-base-content/10 p-4 text-left transition-colors hover:border-primary/40 active:scale-[0.99]" onClick={onPick} data-kind={title}>
      <span className="flex items-center gap-2 text-sm font-semibold">
        {icon} {title}
        {now ? <span className="text-base-content/65 ml-auto text-xs font-normal">Now</span> : null}
      </span>
      <span className="text-base-content/65 mt-1 block text-xs">{words}</span>
    </button>
  );
}

/** A provider and a model: the agent's own where it has them, since one that ran on a model once keeps its settings. */
function ModelStep({ agent, onReady }: { agent: AgentSummary; onReady: (provider: string, model: string) => void }) {
  const wide = useWide();
  const providers = useQuery({ queryKey: ["providers"], queryFn: api.providers, retry: false });
  const profiles = offeredProfiles(providers.data?.providers ?? [], agent.provider || undefined).filter((one) => one.hasCredential);
  const [provider, setProvider] = useState<string | null>(null);
  const [model, setModel] = useState<string | null>(null);
  const currentProvider = provider ?? (profiles.some((one) => one.name === agent.provider) ? agent.provider : (profiles[0]?.name ?? ""));
  const currentModel = model ?? (currentProvider === agent.provider ? (agent.model ?? "") : "");
  const list = useQuery({ queryKey: ["provider-models", currentProvider], queryFn: () => api.providerModels(currentProvider), enabled: currentProvider !== "", staleTime: 5 * 60 * 1000 });

  if (providers.isPending) return <p className="text-base-content/65 text-sm">Looking at your model providers…</p>;
  if (profiles.length === 0) {
    const standing = nougateStanding(providers.data?.providers ?? []);
    return (
      <div className="space-y-3" data-no-provider={standing ?? "none"}>
        <p className="text-sm">
          {standing === "off"
            ? "Nougate is on this server but turned off, and no other model provider has a key yet. Turn it on and sign in to an account there, or add another provider."
            : standing === "no-account"
              ? "Nougate is on, with no account signed in to it yet, and no other model provider has a key. Sign in to an account there, or add another provider."
              : "No model provider here has a key yet, so there is no model to move it to."}
        </p>
        <ProviderWays standing={standing} />
      </div>
    );
  }
  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (currentProvider && currentModel.trim()) onReady(currentProvider, currentModel.trim());
      }}
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Provider">
          <select
            className="select w-full rounded-xl text-sm"
            aria-label="Provider"
            value={currentProvider}
            onChange={(event) => {
              setProvider(event.target.value);
              setModel(null);
            }}
          >
            {profiles.map((one) => (
              <option key={one.name} value={one.name}>
                {one.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Model Name" hint="Search or enter a model name this provider takes.">
          <Combobox options={list.data?.ok ? chatModels(list.data.models) : []} loading={list.isLoading} value={currentModel} onChange={setModel} listOnPress={wide} />
        </Field>
      </div>
      <button type="submit" className="btn btn-primary btn-sm w-full rounded-xl font-semibold" disabled={!currentProvider || !currentModel.trim()}>
        Continue
      </button>
    </form>
  );
}
