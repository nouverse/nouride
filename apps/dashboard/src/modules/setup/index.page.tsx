/**
 * The first-run wizard.
 * Remade with Apple HIG: clear 3-step visual progress (provider, agent, memory), segmented preset selector,
 * ambient background blur, interactive probe tests, and tactile buttons.
 */

import { SetupImport } from "@/commons/components/transfer/SetupImport";
import { useCliAccounts } from "@/commons/hooks/use-cli-accounts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useShownMutation } from "@/commons/hooks/use-shown-mutation";
import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useTopOnChange } from "@/commons/hooks/use-top-on-change";
import { AlertTriangle, Check, Loader2 } from "lucide-react";
import { api } from "@/commons/lib/api";
import type { CliAccountsView, SetupState } from "@nouride/wire";
import type { ChosenCli } from "@/commons/components/agents/CliWay";
import { SubscriptionOffer, SubscriptionStep } from "./SubscriptionStep";
import { AgentStep } from "./AgentStep";
import { MemoryStep } from "./MemoryStep";
import { Mascot } from "@/commons/components/brand/Mascot";
import { KeyHints } from "@/commons/components/providers/KeyHints";
import { ExtraHeaders } from "@/commons/components/providers/ExtraHeaders";
import { useProviderDraft } from "@/commons/hooks/use-provider-draft";
import { HomeAppLeave } from "@/commons/components/layout/HomeAppLeave";

const PRESETS: Record<string, { label: string; baseUrl: string; hint: string }> = {
  openai: {
    label: "OpenAI-compatible",
    baseUrl: "https://api.openai.com/v1",
    hint: "Most providers: OpenAI, OpenRouter, Ollama, Nougate and others that work like OpenAI.",
  },
  anthropic: {
    label: "Anthropic",
    baseUrl: "https://api.anthropic.com/v1",
    hint: "Claude, from Anthropic, or a service that works like it.",
  },
};

/**
 * Which step the setup is at. A provider first, then the agent, then how it remembers. A coding CLI chosen and signed
 * in stands in for the provider (`CliWay`): kept here while the agent is made, and read back from an install that is
 * set up with no provider, which only an agent on a coding CLI makes so.
 */
export function setupStep(state: Pick<SetupState, "hasProvider" | "hasAgent" | "complete"> | undefined, cli: ChosenCli | null, held = false): 1 | 2 | 3 {
  // Held at the first step while the person is in the subscription step and has not gone on from it: Nougate turned on
  // there has profiles whose key resolves at once, so the server says a provider is there before any account is
  // signed in, and the wizard went on to the agent with no model to offer.
  if (held && !state?.hasAgent) return 1;
  const onCli = cli !== null || (state?.hasAgent === true && state.complete && !state.hasProvider);
  if (!state?.hasProvider && !onCli) return 1;
  return state?.hasAgent ? 3 : 2;
}

/**
 * Where a person is in the setup beyond what the server knows, kept in the page's address so a reload comes back to it:
 * the subscription step and the way picked there, and the coding app they went on with. It was the page's own state: a
 * reload on the agent step, by a person who had installed a coding app and signed it in, drew the key form again with
 * nothing saying the app was there.
 */
export interface SetupPlace {
  via?: "subscription";
  way?: "cli" | "gateway";
  app?: string;
  account?: string;
}

/** The coding app the address names, where the server has it and that account of it is signed in; null where it is not. */
export function keptCli(place: SetupPlace, clis: readonly CliAccountsView[] | undefined): ChosenCli | null {
  const cli = clis?.find((one) => one.id === place.app && one.installed);
  const account = place.account ?? "default";
  return cli?.accounts.some((one) => one.name === account && one.signedIn === true) ? { cli: cli.id, name: cli.name, account } : null;
}

export default function SetupPage({ place = {} }: { place?: SetupPlace }) {
  const { data: state } = useQuery({ queryKey: ["setup"], queryFn: api.setupState });
  const navigate = useNavigate();
  const at = (next: SetupPlace) => void navigate({ to: "/setup", search: next, replace: true });
  // The coding app gone on with is the address's, read against the server: the same list the step itself reads.
  const accounts = useCliAccounts({ enabled: place.app !== undefined });
  const cli = keptCli(place, accounts.data?.clis);
  const reading = place.app !== undefined && accounts.isPending;
  const [held, setHeld] = useState(place.via === "subscription");
  const step = setupStep(state, cli, held);
  // An app the address names that is not signed in any more: back at its step, where it is signed in again.
  const gone = place.app !== undefined && !accounts.isPending && cli === null && state?.hasAgent === false;
  useEffect(() => {
    if (!gone) return;
    setHeld(true);
    void navigate({ to: "/setup", search: { via: "subscription", way: "cli" }, replace: true });
  }, [gone, navigate]);
  // The setup scrolls the window: a step reached from the foot of the one before it is read from its top.
  useTopOnChange("window", String(step));

  return (
    <div className="relative min-h-dvh py-10 pt-[calc(2.5rem+env(safe-area-inset-top))] px-4 flex flex-col items-center justify-center selection:bg-primary/20 overflow-clip">

      <div className="relative w-full max-w-xl space-y-6">
        {/* At the top of the wizard's own column inside Nouride Home, and it scrolls with the page. Each step keeps its
            own back button. */}
        <HomeAppLeave className="mb-3 ml-0" />
        <header className="text-center space-y-2">
          <Mascot pose="waving" decorative className="mx-auto w-28" />
          <h1 className="text-2xl text-base-content sm:text-3xl">Set up Nouride</h1>
          <p className="text-base-content/65 text-sm max-w-md mx-auto">
            Connect a model, create your first agent, and choose how it remembers. Three short steps.
          </p>
        </header>

        {/* Step Indicator */}
        <div className="flex items-center justify-center gap-3">
          <div className={`flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all ${step >= 1 ? "bg-primary text-primary-content shadow-xs" : "bg-base-200 text-base-content/65"}`}>
            <span className="size-4 rounded-full bg-white/20 grid place-items-center text-[10px]">1</span>
            <span>Provider</span>
          </div>
          <div className="w-8 h-0.5 bg-base-content/10" />
          <div className={`flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all ${step >= 2 ? "bg-primary text-primary-content shadow-xs" : "bg-base-200 text-base-content/65"}`}>
            <span className="size-4 rounded-full bg-white/20 grid place-items-center text-[10px]">2</span>
            <span>Agent</span>
          </div>
          <div className="w-8 h-0.5 bg-base-content/10" />
          <div className={`flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all ${step >= 3 ? "bg-primary text-primary-content shadow-xs" : "bg-base-200 text-base-content/65"}`}>
            <span className="size-4 rounded-full bg-white/20 grid place-items-center text-[10px]">3</span>
            <span>Memory</span>
          </div>
        </div>

        {reading ? (
          <p className="text-center text-sm text-base-content/65" data-setup-reading>Looking at your coding apps…</p>
        ) : step === 1 ? (
          <ProviderStep
            place={place}
            onPlace={at}
            onCli={(chosen) => {
              setHeld(false);
              at({ app: chosen.cli, ...(chosen.account === "default" ? {} : { account: chosen.account }) });
            }}
            onHold={setHeld}
          />
        ) : step === 2 ? (
          // Change leads back to where the app was picked, not to the key form.
          <AgentStep cli={cli} onBack={() => { setHeld(true); at({ via: "subscription", way: "cli" }); }} />
        ) : (
          <MemoryStep />
        )}
        {/* For a new install that is a move: the other machine's file, in place of every step here. */}
        {step === 1 && !reading ? <SetupImport /> : null}
      </div>
    </div>
  );
}

/**
 * An API key first, as it always was, and under it one other way in that needs none: a subscription the person already
 * pays for, through a coding CLI or, on a build carrying it, the LLM gateway (`SubscriptionStep.tsx`).
 */
function ProviderStep({ place, onPlace, onCli, onHold }: { place: SetupPlace; onPlace: (next: SetupPlace) => void; onCli: (chosen: ChosenCli) => void; onHold: (held: boolean) => void }) {
  // Its own read of the same query, not a prop: this is cached by key, so it costs nothing, and
  // threading a field through one component to reach one button is how props start meaning nothing.
  const { data: state } = useQuery({ queryKey: ["setup"], queryFn: api.setupState });
  const viaSubscription = place.via === "subscription";
  // The key form and the subscription are two pages of this step: the card that leads to the second is at the foot of the first.
  useTopOnChange("window", viaSubscription ? "subscription" : "key");
  // The step is held from the moment the subscription's is opened until the person goes on: with an account signed
  // in to Nougate, a coding app signed in, or a key saved on the form they came back to. Gone on through Nougate, the
  // address lets the subscription step go: a reload on the agent step then drew the subscription step again.
  if (viaSubscription) {
    return <SubscriptionStep state={state} picked={place.way ?? null} onPick={(way) => onPlace({ via: "subscription", way })} onBack={() => onPlace({})} onReady={onCli} onConnected={() => { onHold(false); onPlace({}); }} />;
  }
  return <KeyForm state={state} onSaved={() => onHold(false)} onUseSubscription={() => { onHold(true); onPlace({ via: "subscription" }); }} />;
}

function KeyForm({ state, onSaved, onUseSubscription }: { state: SetupState | undefined; onSaved: () => void; onUseSubscription: () => void }) {
  const draft = useProviderDraft({ name: "openai", kind: "openai", baseUrl: PRESETS.openai?.baseUrl ?? "" });
  const { kind, name, setName, baseUrl, setBaseUrl } = draft;
  const [apiKey, setApiKey] = useState("");
  const queryClient = useQueryClient();

  /** What a test passed with, as it was sent: the fields can change while its answer is on its way. */
  const [passed, setPassed] = useState<string | null>(null);
  const toTest = () => ({ kind, base_url: baseUrl, api_key: apiKey, headers: draft.sentHeaders() });
  const tested = passed === JSON.stringify(toTest());

  const probe = useMutation({
    mutationFn: api.probeProvider,
    onSuccess: (result, sent) => {
      if (!result.ok) throw new Error(result.plain || result.error || "Connection failed.");
      setPassed(JSON.stringify(sent));
      queryClient.prefetchQuery({
        queryKey: ["models"],
        queryFn: async () => result.models,
        staleTime: Infinity,
      });
    },
  });

  const save = useShownMutation({
    mutationFn: async () => {
      const result = await api.saveProvider({ kind, name, base_url: baseUrl, api_key: apiKey, headers: draft.sentHeaders(), skip_probe: true });
      const modelsResult = await api.setupModels();
      queryClient.setQueryData(["models"], modelsResult.models);
      return result;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["setup"] });
      onSaved();
    },
  });

  const resetTested = () => { setPassed(null); probe.reset(); };
  return (
    <div className="rounded-[22px] border border-base-content/[0.08] bg-base-100 p-6 sm:p-8 shadow-soft space-y-5">
      <form
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <div>
          <h2 className="text-lg font-bold tracking-tight text-base-content">Connect an AI provider</h2>
          <p className="text-base-content/65 text-sm mt-0.5">
            One is enough to start. You can add more later, on the Models page.
          </p>
        </div>

        {/* Preset Selector */}
        <div className="inline-flex p-1 rounded-2xl bg-base-200/80 border border-base-content/[0.08] w-full">
          {Object.entries(PRESETS).map(([value, p]) => (
            <button
              key={value}
              type="button"
              className={`flex-1 py-2 text-sm font-semibold rounded-xl transition-all active:scale-95 ${
                kind === value
                  ? "bg-base-100 text-base-content shadow-xs"
                  : "text-base-content/65 hover:text-base-content"
              }`}
              onClick={() => {
                draft.point({ kind: value as typeof kind, baseUrl: p.baseUrl, name: value });
                resetTested();
              }}
            >
              {p.label}
            </button>
          ))}
        </div>
        <p className="text-base-content/65 -mt-2 text-xs">{PRESETS[kind]?.hint}</p>

        <div className="space-y-3.5">
          <label className="block space-y-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-base-content/70 font-mono">Name</span>
            <input
              className="input w-full font-mono text-sm rounded-xl"
              value={name}
              onChange={(e) =>
                setName(
                  e.target.value
                    .toLowerCase()
                    .replace(/[^a-z0-9_-]+/g, "-")
                    // One at its end stays, or "my-openai" could not be typed.
                    .replace(/^-+/, "")
                    .slice(0, 32),
                )
              }
              placeholder="e.g. openai, anthropic, nougate"
              required
            />
          </label>

          <label className="block space-y-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-base-content/70 font-mono">Base URL</span>
            <input
              className="input w-full font-mono text-sm rounded-xl"
              value={baseUrl}
              onChange={(e) => { setBaseUrl(e.target.value); resetTested(); }}
              placeholder="https://api.openai.com/v1"
              required
            />
          </label>

          <label className="block space-y-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-base-content/70 font-mono">API Key</span>
            <input
              className="input w-full font-mono text-sm rounded-xl"
              type="password"
              value={apiKey}
              onChange={(e) => { setApiKey(e.target.value); resetTested(); }}
              autoComplete="off"
              placeholder="••••••••••••"
              required
            />
            <span className="text-base-content/65 block text-[11px] mt-1">
              Kept safe on this server and never shown again.
            </span>
          </label>
          {/* Where a key comes from and what it costs; a line's "Use it" fills what the line knows, the name and the headers it asks for with it, unless the person typed their own. */}
          <KeyHints
            onUse={(hint) => {
              draft.point({ kind: hint.kind, baseUrl: hint.baseUrl, name: hint.id, ...(hint.headers ? { headers: hint.headers } : {}) });
              resetTested();
            }}
          />
          {/* The headers are part of what was tested: left as "Connected", Save skipped the test of the new ones. */}
          <ExtraHeaders value={draft.headers} onChange={(text) => { draft.setHeaders(text); resetTested(); }} />
        </div>

        {(probe.isError || save.isError) && (
          <div className="alert alert-error bg-error/10 border border-error/30 text-error text-xs rounded-xl p-3 flex items-center gap-2">
            <AlertTriangle size={15} className="shrink-0" />
            <span>{((probe.error || save.error) as Error).message}</span>
          </div>
        )}

        {tested && (
          <div className="alert alert-success bg-success/10 border border-success/30 text-success text-xs rounded-xl p-3 flex items-center gap-2">
            <Check size={16} className="shrink-0" />
            <span className="font-semibold">Connected, and it answers.</span>
          </div>
        )}

        <div className="flex items-center gap-3 pt-2">
          <button
            type="button"
            className={`btn btn-sm rounded-xl flex-1 font-semibold active:scale-95 transition-all ${tested ? "btn-success btn-outline" : "btn-ghost bg-base-200 border border-base-content/10"}`}
            disabled={probe.isPending || !baseUrl || !apiKey}
            onClick={() => probe.mutate(toTest())}
          >
            {probe.isPending ? (
              <><Loader2 size={15} className="animate-spin" /> Verifying…</>
            ) : tested ? (
              <><Check size={15} /> Verified</>
            ) : (
              "Test Connection"
            )}
          </button>
          <button
            type="submit"
            className="btn btn-primary btn-sm rounded-xl flex-1 font-semibold shadow-md active:scale-95 transition-all"
            disabled={!tested || save.isPending}
          >
            {save.isPending && <Loader2 size={15} className="animate-spin" />}
            {save.isPending ? "Saving…" : "Save & Continue"}
          </button>
        </div>
      </form>

      <SubscriptionOffer state={state} onUse={onUseSubscription} />
    </div>
  );
}
