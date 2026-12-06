/**
 * The setup's way in with no API key: a subscription the person already pays for. One card under the key form leads to
 * one step, which says the two ways a subscription is used and draws the one picked under them.
 *
 * There were two cards, "Use Nougate" and "Use a subscription you already have", each saying a subscription and no API
 * key, and nothing said what told them apart. The difference is said here, where it is chosen, in what a person
 * weighs: what runs on the server and what it takes. A coding app is said to be best for coding work, which is what
 * it is made for; Nougate is not said to be for lighter work, which would read as if an agent on a model could not
 * code.
 *
 * A coding app first, and picked to begin with: it is its maker's own program as its maker ships it, and it is there
 * on every build. Nougate under it, where the build carries it and the page may turn it on: lighter, with nothing to
 * install. Where an install offers one way only, no choice is drawn and that way is the step.
 */

import { useCliAccounts } from "@/commons/hooks/use-cli-accounts";
import { ArrowLeft, ArrowRight, Sparkles, Terminal, TriangleAlert } from "lucide-react";
import type { CliAccountsView, SetupState } from "@nouride/wire";
import { NougateMark } from "@/commons/components/brand/logos";
import { gatewayOffer } from "@/commons/lib/bundled-gateway";
import { CliWay, namedClis, offeredClis, type ChosenCli } from "@/commons/components/agents/CliWay";
import { GatewayWay } from "./GatewayStep";

type SubscriptionWay = "cli" | "gateway";

/** The ways this install offers, in the order they are drawn: a coding app first, where the server lists one. */
function subscriptionWays(clis: readonly CliAccountsView[], state: SetupState | null | undefined): SubscriptionWay[] {
  return [...(offeredClis(clis).length > 0 ? (["cli"] as const) : []), ...(gatewayOffer(state) ? (["gateway"] as const) : [])];
}

const useWays = (state: SetupState | undefined) => {
  const accounts = useCliAccounts();
  const clis = accounts.data?.clis ?? [];
  return { offered: offeredClis(clis), ways: subscriptionWays(clis, state) };
};

/** The card under the key form. Nothing where the install offers no way to use a subscription. */
export function SubscriptionOffer({ state, onUse }: { state: SetupState | undefined; onUse: () => void }) {
  const { ways } = useWays(state);
  if (ways.length === 0) return null;
  return (
    <div className="space-y-4" data-subscription-offer>
      <div className="flex items-center gap-3 text-[11px] font-semibold uppercase tracking-wider text-base-content/65 font-mono">
        <span className="h-px flex-1 bg-base-content/10" /> or <span className="h-px flex-1 bg-base-content/10" />
      </div>
      <button
        type="button"
        onClick={onUse}
        className="group w-full text-left rounded-2xl border border-primary/30 bg-primary/[0.06] hover:bg-primary/[0.1] px-4 py-3.5 flex items-center gap-3 transition-colors active:scale-[0.99]"
      >
        <span className="size-10 shrink-0 rounded-xl bg-base-100 grid place-items-center text-primary shadow-xs">
          <Sparkles size={20} aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-bold text-base-content">Use a subscription you already have</span>
          <span className="block text-xs text-base-content/65">No API key: your agent runs on an AI subscription you already pay for.</span>
        </span>
        <ArrowRight size={16} className="text-primary shrink-0 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
      </button>
    </div>
  );
}

/**
 * `onConnected`: Nougate's way went on, an account signed in and the daemon pointed at it. `picked` and `onPick`: the
 * way picked is the page's to keep, in its address, so a reload comes back to it.
 */
export function SubscriptionStep({
  state,
  picked,
  onPick,
  onBack,
  onReady,
  onConnected,
}: {
  state: SetupState | undefined;
  picked: SubscriptionWay | null;
  onPick: (way: SubscriptionWay) => void;
  onBack: () => void;
  onReady: (chosen: ChosenCli) => void;
  onConnected: () => void;
}) {
  const { offered, ways } = useWays(state);
  const gateway = gatewayOffer(state);
  // The first way offered until the person picks: a coding app, where there is one.
  const way = picked && ways.includes(picked) ? picked : (ways[0] ?? null);
  const rows: Record<SubscriptionWay, { title: string; lines: string }> = {
    cli: {
      title: "Through a coding app",
      lines: `Its maker's own app (${namedClis(offered)}) runs on this server, and your agent works inside it. Needs more memory. Best for coding work.`,
    },
    gateway: {
      title: "Through Nougate",
      lines: "Nouride signs in to your subscription itself, and your agent uses it as a model. Lighter on the server, with nothing to install.",
    },
  };

  return (
    <div className="rounded-[22px] border border-base-content/[0.08] bg-base-100 p-6 sm:p-8 shadow-soft space-y-5" data-subscription-step>
      <button type="button" onClick={onBack} className="inline-flex items-center gap-1.5 text-xs font-semibold text-base-content/65 hover:text-base-content">
        <ArrowLeft size={14} /> Use an API key instead
      </button>

      <div>
        <h2 className="text-lg font-bold tracking-tight text-base-content">Use a subscription you already have</h2>
        <p className="text-base-content/65 text-sm mt-0.5">
          {ways.length > 1 ? "There are two ways to use it. Pick one." : way === "gateway" ? "Sign in, and your agent uses it as a model." : "Your agent answers through a coding app that runs on this server, signed in with your own account."}
        </p>
      </div>

      {ways.length > 1 ? (
        <div className="grid gap-2" role="radiogroup" aria-label="How your subscription is used">
          {ways.map((one) => (
            <label key={one} className={`rounded-xl border p-3 cursor-pointer transition-colors ${way === one ? "border-primary bg-primary/5" : "border-base-content/10"}`} data-subscription-way={one}>
              <span className="flex items-center gap-2">
                <input type="radio" className="radio radio-sm radio-primary" name="setup-subscription-way" checked={way === one} onChange={() => onPick(one)} />
                {one === "gateway" ? <NougateMark className="size-5 shrink-0" /> : <Terminal size={16} className="text-primary shrink-0" aria-hidden="true" />}
                <span className="text-sm font-semibold">{rows[one].title}</span>
              </span>
              <span className="mt-1 block pl-7 text-xs text-base-content/65">{rows[one].lines}</span>
            </label>
          ))}
        </div>
      ) : null}

      {way === "gateway" ? (
        <div role="note" className="rounded-xl border border-warning/40 bg-warning/10 p-3 flex items-start gap-2 text-xs text-base-content" data-gateway-caution>
          <TriangleAlert size={15} className="text-warning shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            Some providers (Antigravity, Claude Code and Codex) do not allow their subscription in third-party apps, and an account used through Nougate may be limited or closed.{" "}
            {ways.includes("cli")
              ? "Where this server has the memory for it, a coding app is the proper way to use them. Or go on with Nougate and accept that risk."
              : "Going on with Nougate means accepting that risk."}
          </span>
        </div>
      ) : null}

      {way === "cli" ? <CliWay onReady={onReady} /> : way === "gateway" && gateway ? <GatewayWay mount={gateway.mount} on={gateway.on} onConnected={onConnected} /> : null}
    </div>
  );
}
