/**
 * A coding CLI picked, put on this server and signed in, in one place: one of the two ways the setup's subscription
 * step offers (`SubscriptionStep.tsx`), where some people have no API key and the setup had no step they could
 * finish, and the step of an agent's page that changes what answers it (`ChangeAnsweredBy.tsx`).
 *
 * The two things a CLI needs before an agent can answer through it, in the order they happen: it is on this server
 * (Install, run by the server, with how it goes), and an account of it is signed in (the CLI's own sign-in, a link to
 * open and a code to paste). Then Continue, to the agent.
 *
 * Only the tried CLIs are offered: one marked Experimental has not answered on an account yet; the rest are on the
 * Models page. A CLI Nouride cannot set to ask before a command (`asks` not set) is offered all the same, to every
 * agent the orchestrator too, with a hint saying so: which CLI answers is the person's choice.
 */

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useCliAccounts } from "@/commons/hooks/use-cli-accounts";
import { useEffect, useState } from "react";
import { CheckCircle2, Loader2, LogIn } from "lucide-react";
import type { CliAccountsView } from "@nouride/wire";
import { api } from "@/commons/lib/api";
import { AccountSignIn } from "@/commons/components/agents/AccountSignIn";
import { CliMemoryHint } from "@/commons/components/agents/CliMemoryHint";
import { CliJob, CliJobLog, jobHasLog, useCliJob } from "@/commons/components/agents/CliJob";
import { Details } from "@/commons/components/ui/Details";
import { ErrorNote } from "@/commons/components/ui/ui";

/** The CLI and the account of it a first agent answers with, handed to the agent step. */
export interface ChosenCli {
  cli: string;
  name: string;
  account: string;
}

/** The account a first agent is put on where the CLI has none yet: the one an agent's pack means when it names none. */
const FIRST_ACCOUNT = "default";

/** The CLIs offered, of those the server knows. */
export const offeredClis = (clis: readonly CliAccountsView[]): CliAccountsView[] =>
  clis.filter((cli) => !cli.experimental && cli.canLogin && (cli.installed || cli.installs === true));

/** The account of a CLI the setup signs in or goes on with: one signed in already, else its first, else a new one. */
export const accountOf = (cli: CliAccountsView): { name: string; signedIn: boolean; there: boolean } => {
  const account = cli.accounts.find((one) => one.signedIn) ?? cli.accounts[0];
  return account ? { name: account.name, signedIn: account.signedIn === true, there: true } : { name: FIRST_ACCOUNT, signedIn: false, there: false };
};

/** The offered CLIs by name, as a sentence says them: "Claude Code, Codex or Antigravity". */
export const namedClis = (clis: readonly CliAccountsView[]): string => new Intl.ListFormat("en", { style: "long", type: "disjunction" }).format(clis.map((cli) => cli.name));

export function CliWay({
  onReady,
  current,
}: {
  onReady: (chosen: ChosenCli) => void;
  /** The CLI that answers the agent now, picked to begin with and marked. */
  current?: string;
}) {
  const queryClient = useQueryClient();
  const accounts = useCliAccounts();
  const offered = offeredClis(accounts.data?.clis ?? []);
  const [picked, setPicked] = useState<string | null>(null);
  // The one that is furthest along is picked for the person: signed in, else on the server, else the first.
  useEffect(() => {
    if (picked !== null || offered.length === 0) return;
    setPicked((offered.find((cli) => cli.id === current) ?? offered.find((cli) => accountOf(cli).signedIn) ?? offered.find((cli) => cli.installed) ?? offered[0]!).id);
  }, [offered, picked, current]);
  const cli = offered.find((one) => one.id === picked) ?? null;
  /** The account picked by hand, a CLI: one with several signed in is asked which. */
  const [named, setNamed] = useState<Record<string, string>>({});
  const byHand = cli?.accounts.find((one) => one.name === named[cli.id]);
  const account = cli ? (byHand ? { name: byHand.name, signedIn: byHand.signedIn === true, there: true } : accountOf(cli)) : null;
  const [signing, setSigning] = useState(false);
  const again = () => void queryClient.invalidateQueries({ queryKey: ["cli-accounts"] });
  // An account is added where the CLI has none, then its own sign-in is started on this server.
  // Handed the app and the account by the press, not read from here: what a press runs is the render before's for a
  // moment after a new one is drawn, and that render had no app picked yet. A press in that moment sent nothing and
  // the step went on to "signing in".
  const signIn = useMutation({
    mutationFn: async (on: { cli: string; account: string; there: boolean }) => {
      if (!on.there) await api.addCliAccount(on.cli, on.account);
      await api.startAccountLogin(on.cli, on.account);
    },
    onSuccess: () => setSigning(true),
  });

  return (
    <div className="space-y-5" data-cli-step>
      <p className="text-base-content/65 text-sm">Pick the coding app you have a subscription for.</p>

      {accounts.isPending ? (
        <p className="flex items-center gap-2 text-sm text-base-content/65"><Loader2 size={15} className="animate-spin" aria-hidden="true" /> Looking at what is on this server…</p>
      ) : null}
      <ErrorNote error={accounts.error} />

      <div className="grid gap-2" role="radiogroup" aria-label="The coding app your agent answers through">
        {offered.map((one) => {
          const stands = accountOf(one);
          return (
            <label key={one.id} className={`rounded-xl border p-3 cursor-pointer transition-colors ${picked === one.id ? "border-primary bg-primary/5" : "border-base-content/10"}`} data-cli-choice={one.id}>
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <input type="radio" className="radio radio-sm radio-primary" name="setup-cli" checked={picked === one.id} onChange={() => { setPicked(one.id); setSigning(false); }} />
                <span className="text-sm font-semibold">{one.name}</span>
                {one.maker ? <span className="text-base-content/65 text-xs">by {one.maker}</span> : null}
                <span className="ml-auto flex items-center gap-2 text-xs">
                  {one.id === current ? <span className="text-base-content/65" data-cli-now>Now</span> : null}
                  {stands.signedIn ? <span className="text-success">Signed in</span> : one.installed ? <span className="text-base-content/65">On this server</span> : <span className="text-base-content/65">Not on this server yet</span>}
                </span>
              </span>
              {one.loginNote ? <span className="mt-1 block pl-7 text-xs text-base-content/65">{one.loginNote}</span> : null}
              {one.asks ? null : (
                <span className="mt-1 block pl-7 text-xs text-base-content/65" data-cli-no-ask>
                  Nouride cannot set {one.name} to ask before it runs a command: whether it asks is its own settings&apos; choice.
                </span>
              )}
            </label>
          );
        })}
      </div>

      {cli && account && cli.accounts.length > 1 ? (
        <label className="flex flex-wrap items-center gap-2 text-sm" data-cli-account>
          <span className="font-semibold">Account</span>
          <select className="select select-sm rounded-xl" value={account.name} onChange={(event) => { setNamed((now) => ({ ...now, [cli.id]: event.target.value })); setSigning(false); }}>
            {cli.accounts.map((one) => (
              <option key={one.name} value={one.name}>
                {one.name}{one.signedIn === true ? "" : " (not signed in)"}
              </option>
            ))}
          </select>
        </label>
      ) : null}

      <CliMemoryHint />

      {cli && account ? (
        <ol className="space-y-4">
          <li className="space-y-2" data-cli-install>
            <p className="text-sm font-semibold">1. {cli.name} on this server</p>
            {cli.installed ? (
              <p className="text-success flex items-center gap-1.5 text-xs"><CheckCircle2 size={14} aria-hidden="true" /> {cli.name} is here.</p>
            ) : (
              <p className="text-base-content/65 text-xs">It is not here yet. The server downloads and installs it; this takes a minute or two.</p>
            )}
            {/* The button, the job's line while it runs and how it went: until it is here. Kept on after that, the job's
                last line ("Sign in to it to use it") stood beside "Signed in." */}
            {cli.installed ? null : (
              <>
                <CliJob cli={cli.id} name={cli.name} offer={{ kind: "install" }} />
                <InstallLog cli={cli.id} />
              </>
            )}
          </li>
          <li className="space-y-2" data-cli-sign-in>
            <p className="text-sm font-semibold">2. Sign in with your account</p>
            {account.signedIn ? (
              <p className="text-success flex items-center gap-1.5 text-xs"><CheckCircle2 size={14} aria-hidden="true" /> Signed in.</p>
            ) : signing ? (
              <AccountSignIn cli={cli} account={account.name} admin onEnded={() => { setSigning(false); again(); }} />
            ) : (
              <>
                <p className="text-base-content/65 text-xs">{cli.name} gives you a link to open, on any device. Sign in there, and paste back the code it shows where it asks for one.</p>
                <button type="button" className="btn btn-primary btn-sm gap-1.5 rounded-xl" disabled={!cli.installed || signIn.isPending} onClick={() => signIn.mutate({ cli: cli.id, account: account.name, there: account.there })}>
                  {signIn.isPending ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <LogIn size={14} aria-hidden="true" />} Sign in
                </button>
                {!cli.installed ? <p className="text-base-content/65 text-xs">Once it is installed.</p> : null}
              </>
            )}
            <ErrorNote error={signIn.error} />
          </li>
        </ol>
      ) : null}

      <button
        type="button"
        className="btn btn-primary btn-sm w-full rounded-xl font-semibold shadow-md active:scale-95 transition-all"
        disabled={!cli || !account?.signedIn}
        onClick={() => cli && account && onReady({ cli: cli.id, name: cli.name, account: account.name })}
      >
        {cli && account?.signedIn ? "Continue" : cli?.installed ? "Sign in to continue" : "Install and sign in to continue"}
      </button>
    </div>
  );
}

/**
 * What the installer printed, under one Details: opened by itself where the install did not finish, as the line above
 * it then says only that. The wizard said "did not finish" and nothing of why, on a machine that had no Node.js.
 */
function InstallLog({ cli }: { cli: string }) {
  const job = useCliJob(cli);
  if (!jobHasLog(job)) return null;
  return (
    <Details open={job?.phase === "failed"}>
      <CliJobLog job={job} />
    </Details>
  );
}
