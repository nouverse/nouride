/**
 * Coding CLIs on the Models page (0.8.1): each CLI this install knows, whether this box has it, and its accounts — the
 * sign-ins external agents answer with — with the agents on each and whether each can answer. Where sign-ins are
 * managed, apart from which account an agent uses (its Brain tab): mixed together, they were hard to follow.
 *
 * A list, one CLI open at a time: five cards one under the other were a long page to scroll for the one a person came
 * for. A closed row says what there is to know at a glance (its version or that it is not set up, its accounts, an
 * update out, a job or a sign-in running), and what is inside stays there while it is closed, so a sign-in or an install
 * goes on. A link from an agent's Brain tab or Home's update badge opens the CLI it is about.
 *
 * One rule for a person to learn: green answers, amber needs a sign-in, with the button beside it, on the account, for
 * every CLI: an account is signed in where it is added, and an agent is put on it. An account named a sign-in nowhere
 * once, for a CLI whose sign-in is files: each agent signed in on its own Brain tab, which the account did not say.
 *
 * In plain words (0.8.19): the people who read this are not technical. A CLI that is not there yet is one line and a
 * button; how it works (ACP, the registry, the adapters) and the install command are under Details, for whoever runs
 * the server. One Details a CLI: what its installer printed goes in it too (`CliJobLog`).
 */

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useShownMutation } from "@/commons/hooks/use-shown-mutation";
import { ago } from "@/commons/lib/format";
import { signInStands, useCliAccounts } from "@/commons/hooks/use-cli-accounts";
import { useEffect, useRef, useState } from "react";
import { CheckCircle2, ChevronDown, ExternalLink, Info, KeyRound, LogIn, Plus, RefreshCw, Terminal, Trash2, TriangleAlert } from "lucide-react";
import { api } from "@/commons/lib/api";
import { cliLabel } from "@/commons/lib/api.external-agents";
import type { CliAccountsView, CliAccountView, CliPreset } from "@nouride/wire";
import { Card, EmptyState, ErrorNote } from "@/commons/components/ui/ui";
import { AccountSignIn } from "@/commons/components/agents/AccountSignIn";
import { useAgentOrder } from "@/commons/components/agents/AgentName";
import { CliMemoryHint } from "@/commons/components/agents/CliMemoryHint";
import { AskAgentButton } from "@/commons/components/agents/AskAgentButton";
import { CODING_CLIS_ASK } from "@/commons/components/agents/page-asks";
import { CliStanding } from "@/commons/components/agents/CliStanding";
import { CliJob, CliJobLog, jobGlance, useCliJob } from "@/commons/components/agents/CliJob";
import { CliOwnBadge, CliPartsLine } from "@/commons/components/agents/CliParts";
import { Details } from "@/commons/components/ui/Details";
import { isAdmin, useMe } from "@/commons/lib/session";
import { byInstaller, setUpMessage } from "@/commons/lib/set-up";
import { standingWords } from "@/commons/lib/cli-standing";
import { cn } from "@/commons/lib/utils";
import { ListLoading, Spinner } from "@/commons/components/ui/Spinner";
import { ExperimentalBadge, ExperimentalNote } from "@/commons/components/agents/ExperimentalCli";
import { useConfirm } from "@/commons/components/ui/confirm";
import { AccountUse } from "./AccountUse";

const ACCOUNT_NAME = /^[a-z0-9][a-z0-9-]{0,23}$/;
/**
 * Where a person checks the route for themselves: the protocol, its registry, and the two adapters the built-in rows
 * start — each listed in the registry with its CLI's maker among its authors (Anthropic, OpenAI).
 */
const OFFICIAL = [
  { label: "Agent Client Protocol", href: "https://agentclientprotocol.com" },
  { label: "ACP registry", href: "https://agentclientprotocol.com/registry" }, // plain-words-ok: a link shown under Details
  { label: "claude-agent-acp", href: "https://github.com/agentclientprotocol/claude-agent-acp" }, // plain-words-ok: a link shown under Details
  { label: "codex-acp", href: "https://github.com/agentclientprotocol/codex-acp" }, // plain-words-ok: a link shown under Details
];

/**
 * `open`: the CLI a link is about, open when the list is first drawn. `onOpen`: told which row is open, so the page can
 * keep it in its address and a reload comes back to the same one.
 */
export function CodingClis({ open: linked, onOpen }: { open?: string | undefined; onOpen?: (cli: string | null) => void } = {}) {
  const me = useMe();
  const admin = isAdmin(me.data ?? null);
  const queryClient = useQueryClient();
  // Answered at once with what was last found, and asked again by the hook while a row is still being checked.
  const accounts = useCliAccounts({ staleTime: 60_000 });
  const recheck = useMutation({ mutationFn: () => api.cliAccounts(true), onSuccess: (answer) => queryClient.setQueryData(["cli-accounts"], answer) });
  const clis = accounts.data?.clis ?? [];
  const [open, setOpen] = useState<string | null>(linked ?? null);
  const toggle = (id: string) => {
    const next = open === id ? null : id;
    setOpen(next);
    onOpen?.(next);
  };

  return (
    <div className="space-y-4">
      {/* The mark beside the first line: centred on the whole box, it floated in the middle once Details was open. */}
      <div className="alert items-start bg-info/10 border border-info/30 text-base-content/80 rounded-xl p-3 text-sm">
        <Info size={16} className="text-info mt-0.5 shrink-0" aria-hidden="true" />
        <div className="space-y-2">
          <p>
            Some agents work inside Claude Code or Codex, signed in with your own account. Nouride uses your subscription the
            way its maker allows: it never pretends to be the app or shares your login with another program.
          </p>
          <CliMemoryHint />
          <AskAgentButton {...CODING_CLIS_ASK} variant="soft" whole />
          <Details>
            <p>
              An external agent runs inside the real coding CLI: Claude Code, Codex, or a CLI you add. The CLI is installed on
              this box and signed in with its own login. Nouride talks to it over the Agent Client Protocol (ACP), using the
              official adapters from the ACP registry. Zed and JetBrains use the same adapters, made with Anthropic and OpenAI.
              Nouride does not turn your subscription into an API.
            </p>
            <p className="flex flex-wrap gap-x-3 gap-y-1">
              {OFFICIAL.map((link) => (
                <a key={link.href} href={link.href} target="_blank" rel="noreferrer noopener" className="link link-hover inline-flex items-center gap-1 text-xs max-sm:min-h-8">
                  {link.label} <ExternalLink size={11} aria-hidden="true" />
                </a>
              ))}
            </p>
          </Details>
        </div>
      </div>
      <div className="flex justify-end">
        <button type="button" className="btn btn-ghost btn-sm gap-1" disabled={accounts.isFetching || recheck.isPending} onClick={() => recheck.mutate()}>
          <RefreshCw size={14} className={accounts.isFetching || recheck.isPending ? "animate-spin" : ""} aria-hidden="true" /> Check again
        </button>
      </div>
      {accounts.isPending ? (
        <ListLoading count={3} />
      ) : !accounts.data ? null : clis.length === 0 ? (
        <Card><EmptyState pose="coding" title="No coding CLIs on this server" /></Card>
      ) : (
        // The design rules' floating card, holding the rows: one frame, a hairline between them.
        <section className="divide-y divide-base-content/[0.08] overflow-hidden rounded-[22px] border border-base-content/[0.08] bg-base-100 shadow-soft" data-cli-list>
          {clis.map((cli) => (
            <CliRow
              key={cli.id}
              cli={cli}
              admin={admin}
              open={open === cli.id}
              linked={linked === cli.id}
              onToggle={() => toggle(cli.id)}
              onChanged={() => void queryClient.invalidateQueries({ queryKey: ["cli-accounts"] })}
              onRecheck={() => recheck.mutate()}
            />
          ))}
        </section>
      )}
      <ErrorNote error={accounts.error ?? recheck.error} />
    </div>
  );
}

/**
 * An account as its row says it: signed in here, answering on each agent's own sign-in, not signed in, or, where it
 * is not signed in here and nothing is known yet of an agent's own sign-in, being asked. Not "not signed in" until a
 * CLI has said so: the list answers before the CLIs have.
 */
export const accountStands = (account: CliAccountView): "in" | "own" | "out" | "asking" => {
  if (account.signedIn === true) return "in";
  if (account.signedIn !== false || account.agents.length === 0) return "out";
  const stands = account.agents.map(signInStands);
  if (stands.every((one) => one === "answers")) return "own";
  return stands.includes("cannot") ? "out" : "asking";
};

/** The accounts of a CLI in a few words, for its closed row: how many, and whether any needs a sign-in. */
export function accountsGlance(accounts: readonly CliAccountView[]): { words: string; out: boolean } | null {
  if (accounts.length === 0) return null;
  const out = accounts.filter((account) => accountStands(account) === "out").length;
  if (out > 0) return { words: out === accounts.length && out === 1 ? "Not signed in" : `${out} of ${accounts.length} not signed in`, out: true };
  if (accounts.some((account) => accountStands(account) === "asking")) return { words: "Checking the sign-in", out: false };
  return { words: accounts.length === 1 ? "1 account signed in" : `${accounts.length} accounts signed in`, out: false };
}

/** When an agent's sign-in was last found, and that it is asked again now: said on its chip, for a pointer over it. */
export function checkedWords(agent: Pick<CliAccountView["agents"][number], "checkedAt" | "checking">, now = Date.now()): string {
  const found = agent.checkedAt === undefined ? "Not checked yet" : `Checked ${ago(agent.checkedAt, now)}`;
  return agent.checking ? `${found}, checking now` : found;
}

function CliRow({ cli, admin, open, linked, onToggle, onChanged, onRecheck }: { cli: CliAccountsView; admin: boolean; open: boolean; linked: boolean; onToggle: () => void; onChanged: () => void; onRecheck: () => void }) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [signing, setSigning] = useState<string | null>(null);
  const add = useMutation({
    mutationFn: async (account: string) => {
      await api.addCliAccount(cli.id, account);
      if (cli.canLogin) await api.startAccountLogin(cli.id, account);
      return account;
    },
    onSuccess: (account) => {
      setAdding(false);
      setName("");
      if (cli.canLogin) setSigning(account);
      onChanged();
    },
  });
  const nameOk = ACCOUNT_NAME.test(name) && !cli.accounts.some((account) => account.name === name);
  const job = useCliJob(cli.id, admin);
  const body = `cli-${cli.id}`;
  // The one a link is about, brought to where it can be seen, once: the list may start below the page's first screen.
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (linked) row.current?.scrollIntoView?.({ block: "nearest" });
  }, [linked]);
  const agents = [...new Set(useAgentOrder(cli.accounts.flatMap((account) => account.agents), (agent) => agent.id).map((agent) => agent.name))];
  const signedIn = cli.accounts.some((account) => accountStands(account) !== "out");

  return (
    <div ref={row} data-cli-row={cli.id} data-open={open ? "yes" : "no"}>
      <button type="button" className="group flex w-full flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-3.5 text-left transition-colors hover:bg-base-content/[0.03] sm:px-6" aria-expanded={open} aria-controls={body} onClick={onToggle}>
        {/* The arrow as a folded card's is (`Card`): a round the height of the title's line. */}
        <span data-fold-arrow className="grid size-7 shrink-0 place-items-center rounded-full bg-base-content/[0.06] text-base-content/70 transition-colors group-hover:bg-base-content/[0.12]">
          <ChevronDown size={16} aria-hidden="true" className={cn("transition-transform", !open && "-rotate-90")} />
        </span>
        {/* A heading to whoever moves by headings, as each CLI's card had one: said so, since a button holds no h2. */}
        <span role="heading" aria-level={2} className="text-lg text-base-content [overflow-wrap:anywhere]">{cliLabel(cli)}</span>
        {cli.experimental ? <ExperimentalBadge /> : null}
        {/* Closed, the row says it at a glance; open, the same is said in full just under it, and twice is noise. */}
        {open ? null : <CliGlance cli={cli} job={job} signing={signing !== null} />}
      </button>
      {/* There while closed, only not shown: a sign-in or an install inside it goes on, and is found as it was. */}
      <div id={body} hidden={!open} className="space-y-3 px-4 pb-4 text-sm sm:px-6 sm:pb-5">
        <p className="text-base-content/65 text-sm">Each account is signed in once, here, and every agent on it answers with it.</p>
        {cli.experimental ? <ExperimentalNote name={cli.name} badge={false} /> : null}
        {cli.installed ? (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <Terminal size={16} className="text-base-content/60" aria-hidden="true" />
              {/* The CLI's own version, read from the files installed: Claude Code's, not its connector's, which is
                  the line under it. */}
              <CliOwnBadge parts={cli.parts} />
            </div>
            <CliPartsLine parts={cli.parts} />
            <CliStanding
              name={cli.name}
              cli={cli.id}
              admin={admin}
              wayBack={cli.wayBack}
              pkg={cli.package}
              version={cli.version}
              standing={cli.standing}
              parts={cli.parts}
              signedIn={signedIn}
              uninstall={cli.uninstalls ? { agents, accounts: cli.accounts.length > 0 } : null}
            />
          </div>
        ) : (
          <div className="space-y-2">
            <p className="flex items-center gap-2">
              <Terminal size={16} className="text-base-content/60 shrink-0" aria-hidden="true" /> {cli.name} is not set up on this server yet.
            </p>
            {/* Nouride installs a built-in one itself, from here, for an admin. One a person added is asked of the
                orchestrator where a package manager installs it; one that installs otherwise is for whoever runs the
                server, and the page says so rather than asking for what cannot be done. */}
            {cli.installs ? (
              admin ? <CliJob cli={cli.id} name={cli.name} offer={{ kind: "install" }} signedIn={signedIn} /> : <p className="text-base-content/70 text-xs">An admin of this server can install it here.</p>
            ) : byInstaller(cli.install) ? (
              <AskAgentButton task="to set it up" message={setUpMessage(cli.name)} />
            ) : (
              <p className="text-base-content/70 text-xs">Whoever runs this server needs to set this up.</p>
            )}
            <Details open={job?.phase === "failed"}>
              <p className="break-all font-mono">{cli.install}</p>
              <CliJobLog job={job} />
            </Details>
          </div>
        )}
        {cli.loginNote && cli.installed ? <p className="text-base-content/65 text-xs">{cli.loginNote}</p> : null}
        {cli.sandboxRefused ? <SandboxRefused name={cli.name} refused={cli.sandboxRefused} /> : null}

        {cli.accounts.length > 0 ? (
          <ul className="divide-y divide-base-content/10 rounded-xl border border-base-content/10">
            {cli.accounts.map((account) => (
              <AccountRow key={account.name} cli={cli} account={account} admin={admin} signing={signing === account.name} onSignIn={() => setSigning(account.name)} onChanged={onChanged} />
            ))}
          </ul>
        ) : (
          <p className="text-base-content/65 text-xs">No account yet.</p>
        )}

        {signing ? <AccountSignIn key={signing} cli={cli} account={signing} admin={admin} onEnded={() => { setSigning(null); onRecheck(); }} /> : null}

        {cli.installed && cli.canLogin ? (
          adding ? (
            <form className="flex flex-wrap items-center gap-2" onSubmit={(event) => { event.preventDefault(); if (nameOk) add.mutate(name); }}>
              <input className="input input-sm font-mono rounded-xl w-48" value={name} placeholder="e.g. team" onChange={(event) => setName(event.target.value.toLowerCase())} autoFocus />
              <button type="submit" className="btn btn-primary btn-sm gap-1" disabled={!nameOk || add.isPending}>
                <LogIn size={14} aria-hidden="true" /> Add and sign in
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setAdding(false); setName(""); }}>Cancel</button>
              <p className="text-base-content/65 w-full text-xs">A name for you to tell accounts apart: lowercase letters, digits and dashes.</p>
            </form>
          ) : (
            <button type="button" className="btn btn-ghost btn-sm gap-1" disabled={!admin || signing !== null} onClick={() => setAdding(true)}>
              <Plus size={14} aria-hidden="true" /> Add an account
            </button>
          )
        ) : null}
        <ErrorNote error={add.error} />
      </div>
    </div>
  );
}

/**
 * What a closed row says of its CLI, at its end: what runs now first (a job, a sign-in), then what a person may want to
 * act on (an update out, an account not signed in), then what is simply so (its version, its accounts). Read without
 * opening anything; the same things are said in full inside.
 */
function CliGlance({ cli, job, signing }: { cli: CliAccountsView; job: ReturnType<typeof useCliJob>; signing: boolean }) {
  const running = jobGlance(job);
  const accounts = accountsGlance(cli.accounts);
  const update = cli.installed && cli.standing && standingWords(cli.name, cli.standing).update ? standingWords(cli.name, cli.standing) : null;
  // The CLI's own version, as its badge inside has it; its connector's is not the number the CLI shows.
  const own = cli.parts?.find((part) => part.kind === "cli")?.version;
  return (
    <span className="ml-auto flex flex-wrap items-center justify-end gap-x-3 gap-y-1 text-xs" data-cli-glance>
      {running ? (
        <span className={cn("flex items-center gap-1.5", running.failed ? "text-error" : "text-base-content/75")} data-glance="job">
          {running.failed ? <TriangleAlert size={13} aria-hidden="true" /> : <Spinner />} {running.words}
        </span>
      ) : null}
      {signing ? (
        <span className="flex items-center gap-1.5 text-base-content/75" data-glance="signing">
          <Spinner /> Signing in
        </span>
      ) : null}
      {update ? <span className={`badge badge-sm badge-soft shrink-0 font-mono ${update.tone === "warning" ? "badge-warning" : "badge-info"}`} data-glance="update">{update.badge}</span> : null}
      {accounts ? (
        accounts.out ? <Amber text={accounts.words} /> : <Ok text={accounts.words} />
      ) : cli.installed ? (
        <span className="text-base-content/65">No account yet</span>
      ) : null}
      {cli.installed ? (
        <span className="badge badge-sm badge-ghost font-mono" data-glance="version">{own ?? "installed"}</span>
      ) : (
        <span className="text-base-content/65" data-glance="version">Not set up</span>
      )}
    </span>
  );
}

function AccountRow({ cli, account, admin, signing, onSignIn, onChanged }: { cli: CliAccountsView; account: CliAccountView; admin: boolean; signing: boolean; onSignIn: () => void; onChanged: () => void }) {
  const start = useShownMutation({ mutationFn: () => api.startAccountLogin(cli.id, account.name), onSuccess: onSignIn });
  const remove = useShownMutation({ mutationFn: () => api.removeCliAccount(cli.id, account.name), onSuccess: onChanged });
  const { ask, dialog } = useConfirm();
  const stands = accountStands(account);
  const agents = useAgentOrder(account.agents, (agent) => agent.id);
  return (
    <li className="space-y-2 p-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="font-mono text-sm font-semibold">{account.name}</span>
        {stands === "in" ? (
          <Ok text="Signed in" />
        ) : stands === "own" ? (
          // Its agents signed in on their own before accounts were shared (0.8.1, the live box): they answer.
          <span className="text-base-content/65 text-xs">Each agent signed in on its own. Sign in here once to share one sign-in</span>
        ) : stands === "asking" ? (
          <span className="text-base-content/65 flex items-center gap-1.5 text-xs" data-account-asking>
            <span className="loading loading-spinner loading-xs" aria-hidden="true" /> Checking the sign-in…
          </span>
        ) : (
          <Amber text="Not signed in" />
        )}
        {account.agents.length > 1 ? <span className="text-base-content/65 text-xs">(its agents share its limits)</span> : null}
        <span className="ml-auto flex gap-2">
          {cli.canLogin && cli.installed && !signing ? (
            <button type="button" className={`btn btn-xs gap-1 ${account.signedIn ? "btn-ghost" : "btn-primary"}`} disabled={!admin || start.isPending} onClick={() => start.mutate()}>
              <LogIn size={13} aria-hidden="true" /> {account.signedIn ? "Sign in again" : "Sign in"}
            </button>
          ) : null}
          {account.agents.length === 0 && !account.next ? (
            <button type="button" className="btn btn-ghost btn-xs gap-1" disabled={!admin || remove.isPending} onClick={async () => {
              const yes = await ask({ title: `Remove the account ${account.name}?`, body: `Its ${cli.name} sign-in is deleted. To use it again, you sign in again.`, confirmLabel: "Remove" });
              if (yes) remove.mutate();
            }} aria-label={`Remove the account ${account.name}`}>
              <Trash2 size={13} aria-hidden="true" />
            </button>
          ) : null}
        </span>
      </div>
      {account.limits?.map((limit) => (
        <p key={limit} className="text-warning text-xs" data-account-limit>{limit.replaceAll("`", "")}</p>
      ))}
      <AccountUse cli={cli.id} account={account.name} names={Object.fromEntries(account.agents.map((agent) => [agent.id, agent.name]))} />
      {account.agents.length > 0 ? (
        <ul className="flex flex-wrap gap-2">
          {agents.map((agent) => (
            <li key={agent.id} className="flex items-center gap-1.5 rounded-lg border border-base-content/10 px-2 py-1 text-xs" title={checkedWords(agent)} data-agent-sign-in={signInStands(agent)}>
              {/* What was last found, kept while its CLI is asked again; a spinner only where nothing is known yet. */}
              {signInStands(agent) === "answers" ? (
                <CheckCircle2 size={13} className="text-success" aria-label="answers" />
              ) : signInStands(agent) === "asking" ? (
                <span className="loading loading-spinner loading-xs" aria-label="checking" />
              ) : (
                <KeyRound size={13} className="text-warning" aria-label="cannot answer" />
              )}
              <span>{agent.name}</span>
              {agent.checking && agent.signedIn !== null ? <span className="text-base-content/65" data-agent-checking>checking…</span> : null}
              {/* Moved to another of its accounts while this one is at its limit. */}
              {agent.on ? <span className="text-info">on {agent.on} now</span> : null}
            </li>
          ))}
        </ul>
      ) : account.next ? null : (
        <p className="text-base-content/65 text-xs">No agent uses it yet. Pick it on an agent's Brain tab, or when you make one.</p>
      )}
      {account.next ? (
        <p className="text-base-content/65 text-xs" data-account-next>
          {new Intl.ListFormat("en").format(account.next.map((agent) => agent.name))} {account.next.length === 1 ? "moves" : "move"} on to it at a limit.
        </p>
      ) : null}
      {/* Signed in, and refused all the same: an account in a mode its maker does not serve said so only in the chat. */}
      {agents
        .filter((agent) => agent.refused)
        .map((agent) => (
          <p key={agent.id} className="text-warning flex items-start gap-1.5 text-xs break-words" data-agent-refused={agent.id}>
            <TriangleAlert size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span>
              <span className="font-semibold">{agent.name}'s last message was not answered.</span> {agent.refused}
            </span>
          </p>
        ))}
      <ErrorNote error={start.error ?? remove.error} />
      {dialog}
    </li>
  );
}

/** A preset as the agent's Brain tab names it. */
const PRESET_WORDS: Record<CliPreset, string> = { folder: "Free in its folder", risky: "Ask when risky", all: "Ask for everything" };

/**
 * This server will not let the CLI start its own sandbox (`ScannedCli.sandboxRefused`): an agent on it set to one of
 * those presets fails every command. On Ubuntu 24.04 an agent on Codex failed them all, and nothing on its page said why.
 *
 * Nothing is said where the sandbox is one of the CLI's own modes and the limit is Nouride's own service: the agent
 * runs in another mode, its preset decides each command, and nobody has anything to change. That is how an agent on a
 * CLI with no sandbox of its own runs, with no warning; a yellow box there read as a fault on every install the
 * installer makes.
 */
function SandboxRefused({ name, refused }: { name: string; refused: { presets: CliPreset[]; said: string; needs?: "namespace"; by?: "service" } }) {
  if (refused.needs === "namespace" && refused.by === "service") return null;
  const presets = refused.presets.map((preset) => `"${PRESET_WORDS[preset]}"`).join(" or ");
  const said =
    refused.needs !== "namespace"
      ? `An agent on ${name} set to ${presets} cannot run a command. Set it to "${PRESET_WORDS.folder}" on its Brain tab, or ask whoever runs the server to allow it.`
      : // A sandbox one of its own modes runs (Antigravity's `auto`): Nouride sets those presets to another of its modes.
        `An agent on ${name} set to ${presets} runs its commands in a mode without that sandbox, and its preset still decides each one. For its sandbox, ask whoever runs the server to allow user namespaces (on Proxmox or LXD: nesting).`;
  return (
    <p className="text-warning flex items-start gap-1.5 text-xs break-words" data-sandbox-refused={refused.said}>
      <TriangleAlert size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
      <span>
        <span className="font-semibold">This server does not let {name} start its own sandbox.</span> {said}
      </span>
    </p>
  );
}

const Ok = ({ text }: { text: string }) => <span className="text-success flex items-center gap-1 text-xs"><CheckCircle2 size={14} aria-hidden="true" /> {text}</span>;
const Amber = ({ text }: { text: string }) => <span className="text-warning flex items-center gap-1 text-xs"><KeyRound size={14} aria-hidden="true" /> {text}</span>;
