/**
 * An external agent's coding CLI (0.8.1): which CLI answers it and whether it can, its profiles —
 * each a sign-in run on the box as the agent, the link and code shown here and the answer typed here — and how it runs:
 * the model from what the CLI offers, and what it may do without asking. Who it is comes from its persona pack, on the
 * Files tab like any agent's: the daemon writes it into the CLI's own instruction file.
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useShownMutation } from "@/commons/hooks/use-shown-mutation";
import { useAgentCliProfiles } from "@/commons/hooks/use-cli-accounts";
import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Terminal } from "lucide-react";
import { api } from "@/commons/lib/api";
import type { AgentCli, CliPreset } from "@nouride/wire";
import { isAdmin, useMe } from "@/commons/lib/session";
import { Card, ErrorNote, Field } from "@/commons/components/ui/ui";
import { Combobox } from "@/commons/components/ui/Combobox";
import { AskAgentButton } from "@/commons/components/agents/AskAgentButton";
import { CliStanding, CliVersionNumbers } from "@/commons/components/agents/CliStanding";
import { CliJob, CliJobLog, useCliJob } from "@/commons/components/agents/CliJob";
import { CliOwnBadge, CliPartsLine } from "@/commons/components/agents/CliParts";
import { ExperimentalNote } from "@/commons/components/agents/ExperimentalCli";
import { NextAccounts } from "./components/NextAccounts";
import { Details } from "@/commons/components/ui/Details";
import { byInstaller, setUpMessage } from "@/commons/lib/set-up";
import { CliProfiles } from "./components/CliProfiles";
import { AnsweredByCard } from "./components/AnsweredByCard";
import { nougateStanding, ProviderWays } from "./components/NougateStanding";
import { offeredProfiles } from "@/commons/lib/bundled-gateway";
import AgentModelPage from "./model.page";
import { CardLoading } from "@/commons/components/ui/Skeleton";
import { useWide } from "@/commons/hooks/use-wide";

/** Free in its folder on a server where nothing holds an agent to its folder: said as what it is there. */
const FREE_WITH_NO_WALL = "Works without asking. On this server it is not held to its folder: it can do anything Nouride can.";

const PRESETS: { id: CliPreset; label: string; summary: string }[] = [
  { id: "folder", label: "Free in its folder", summary: "Works without asking inside its own folder." },
  { id: "risky", label: "Ask when risky", summary: "Asks before what changes things outside a read or an edit." },
  { id: "all", label: "Ask for everything", summary: "Asks before every action it takes." },
];

export default function AgentCliPage({ agentId }: { agentId: string }) {
  const me = useMe();
  const admin = isAdmin(me.data ?? null);
  const queryClient = useQueryClient();
  // Polled while a sign-in runs, so what its terminal prints arrives as it prints it.
  const cli = useQuery({
    queryKey: ["agent-cli", agentId],
    queryFn: () => api.agentCli(agentId),
    refetchInterval: (query) => (query.state.data?.login?.running ? 1_500 : false),
  });
  const scan = useQuery({ queryKey: ["external-clis"], queryFn: () => api.externalClis(), staleTime: 60_000 });
  const status = useQuery({ queryKey: ["status"], queryFn: api.status });
  const providers = useQuery({ queryKey: ["providers"], queryFn: api.providers, retry: false });
  const profiles = useAgentCliProfiles(agentId);
  const recheck = useMutation({
    mutationFn: () => api.agentCliProfiles(agentId, true),
    onSuccess: (answer) => queryClient.setQueryData(["agent-cli-profiles", agentId], answer),
  });
  // What its CLI said of itself when it was asked (its models, the one it is on) is what the page's head and its
  // chats name it by: read again once the CLI has answered, where they said "its default model" until a reload.
  const asked = profiles.dataUpdatedAt;
  useEffect(() => {
    if (asked > 0) void queryClient.invalidateQueries({ queryKey: ["status"] });
  }, [asked, queryClient]);
  const row = scan.data?.clis.find((entry) => entry.id === cli.data?.cli);
  // Its CLI's install or update, for an admin: the lines it printed go in this card's Details.
  const job = useCliJob(row?.id ?? "", admin && row !== undefined);

  // A sign-in that just ended changed what a profile is: asked again, not taken from the last answer.
  const signingIn = cli.data?.login?.running ?? false;
  const was = useRef(signingIn);
  const askAgain = recheck.mutate;
  useEffect(() => {
    if (was.current && !signingIn) askAgain();
    was.current = signingIn;
  }, [signingIn, askAgain]);

  if (cli.isPending) return <CardLoading lines={4} />;
  if (cli.error || !cli.data) return <ErrorNote error={cli.error} />;
  const data = cli.data;
  const cliName = row?.name ?? data.cli;
  const agent = status.data?.agents.find((one) => one.id === agentId);
  // Whether a model of its own can be picked for it: a provider that can answer. And where Nougate stands, if not.
  const canPick = offeredProfiles(providers.data?.providers ?? []).some((one) => one.hasCredential);
  const standing = nougateStanding(providers.data?.providers ?? []);
  const agentName = agent?.displayName ?? agentId;
  const changed = async () => {
    await queryClient.invalidateQueries({ queryKey: ["agent-cli", agentId] });
    await queryClient.invalidateQueries({ queryKey: ["agent-cli-profiles", agentId] });
  };
  const signedOut = profiles.data?.profiles.some((profile) => profile.inUse && profile.signedIn === false);

  return (
    <div className="space-y-6">
      <p className="text-base-content/65 max-w-2xl text-sm leading-relaxed">
        {cliName} answers {agentName}, running on this server as {agentName}. It reads {agentName}'s files from the
        Files tab and uses Nouride's tools (chat, memory, missions). To get it working, sign in its account below; then
        talk to {agentName} like any agent.
      </p>

      {agent ? <AnsweredByCard agent={agent} admin={admin} /> : null}
      <Card title="Coding CLI">
        <div className="space-y-3 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <Terminal size={16} className="text-base-content/60" aria-hidden="true" />
            <span className="font-semibold">{cliName}</span>
            {row?.installed ? (
              // The CLI's own version, as the files installed say it; its connector's is the line under it.
              <CliOwnBadge parts={row.parts} />
            ) : row ? (
              <span className="badge badge-sm badge-warning font-mono">not installed</span>
            ) : null}
          </div>
          {row?.experimental ? <ExperimentalNote name={cliName} /> : null}
          {row?.installed ? <CliPartsLine parts={row.parts} /> : null}
          {row?.installed ? <CliStanding name={cliName} cli={row.id} admin={admin} wayBack={data.wayBack} pkg={row.package} version={row.version} standing={row.standing} ownDetails={false} /> : null}
          {/* Not there yet: installed from here by an admin where Nouride can, else asked of the orchestrator, else whoever runs the server. */}
          {row && !row.installed ? (
            <div className="space-y-2">
              <p className="text-base-content/70 text-xs">{cliName} is not set up on this server yet.</p>
              {row.installs ? (
                admin ? <CliJob cli={row.id} name={cliName} offer={{ kind: "install" }} /> : <p className="text-base-content/70 text-xs">An admin of this server can install it here.</p>
              ) : byInstaller(row.install) ? (
                <AskAgentButton task="to set it up" message={setUpMessage(cliName)} />
              ) : (
                <p className="text-base-content/70 text-xs">Whoever runs this server needs to set this up.</p>
              )}
            </div>
          ) : null}
          {row ? (
            // The card's one Details: what its installer printed is in it too, and it opens when a job failed.
            <Details open={job?.phase === "failed"}>
              <p className="font-mono">{row.command}</p>
              {row.installed ? <CliVersionNumbers pkg={row.package} version={row.version} standing={row.standing} parts={row.parts} /> : null}
              {!row.installed ? <p className="break-all font-mono">{row.install}</p> : null}
              <CliJobLog job={job} />
            </Details>
          ) : null}
          {/* Not signed in is said on the profile it is about, below; anything else here. */}
          <CliTrouble data={data} cliName={cliName} agentName={agentName} signedOut={signedOut === true} />
        </div>
      </Card>

      <CliProfiles
        agentId={agentId}
        agentName={agentName}
        cliName={cliName}
        cli={data.cli}
        admin={admin}
        canLogin={row?.login ?? true}
        loginNote={row?.loginNote}
        login={data.login}
        noModel={data.noModel === true}
        answer={profiles.data}
        checking={profiles.isFetching || recheck.isPending}
        error={profiles.error ?? recheck.error}
        onRecheck={() => recheck.mutate()}
        onChanged={changed}
      />

      <Settings agentId={agentId} data={data} cliName={cliName} models={profiles.data?.models ?? data.models ?? []} asking={profiles.isFetching} admin={admin} onSaved={async () => {
        await queryClient.invalidateQueries({ queryKey: ["agent-cli", agentId] });
        await queryClient.invalidateQueries({ queryKey: ["status"] });
      }} />

      <NextAccounts agentId={agentId} agentName={agentName} data={data} admin={admin} onSaved={async () => {
        await changed();
        await queryClient.invalidateQueries({ queryKey: ["cli-accounts"] });
      }} />

      {/* The model of Nouride's own work around it — and of a turn the CLI cannot answer — folded: it is not what answers.
          With no model of its own and no provider to pick one from, there is nothing to set: said, where an empty
          form with a guessed reading size, tiers that took any word and a fallback with nothing to choose stood. */}
      {data.noModel && !canPick ? (
        <Card title={`Everything ${agentName} does runs through ${cliName}`} description={`Its helpers, its memory and its reviews use the models chosen above. To give that side work a model of its own, ${standing === "off" ? "turn on Nougate and sign in to an account there, or add a model provider" : standing === "no-account" ? "sign in to an account on Nougate, or add a model provider" : "add a model provider"}.`}>
          <div data-no-own-model={standing ?? "none"}>
            <ProviderWays standing={standing} />
          </div>
        </Card>
      ) : (
        <details className="rounded-2xl border border-base-content/10 p-4">
          <summary className="cursor-pointer text-sm font-semibold">Nouride's own model for {agentName}</summary>
          <div className="mt-4">
            <AgentModelPage agentId={agentId} />
          </div>
        </details>
      )}
    </div>
  );
}

/**
 * What stands in its way, under its CLI: that it cannot answer, in the page's words with its CLI's under Details; or
 * that it answers, and its CLI refused its last message all the same, in the CLI's words, which carry what to change.
 */
function CliTrouble({ data, cliName, agentName, signedOut }: { data: AgentCli; cliName: string; agentName: string; signedOut: boolean }) {
  return (
    <>
      {/* In the page's words (0.8.23): why is its CLI's own, an install command or a process's error, under Details. */}
      {data.unavailable && !signedOut ? (
        <div className="alert alert-warning bg-warning/10 border border-warning/30 text-warning rounded-xl p-3 text-xs">
          <AlertTriangle size={16} className="shrink-0" aria-hidden="true" />
          {data.plain ? (
            <div className="min-w-0 space-y-1">
              <span>{data.plain}</span>
              <Details>
                <p className="break-words">{data.unavailable}</p>
              </Details>
            </div>
          ) : (
            <span>{data.unavailable}</span>
          )}
        </div>
      ) : null}
      {/* It answers, and its last message was refused all the same: the CLI's words carry what to change. */}
      {data.refused && !data.unavailable ? (
        <div className="alert alert-warning bg-warning/10 border border-warning/30 text-warning rounded-xl p-3 text-xs" data-cli-refused>
          <AlertTriangle size={16} className="shrink-0" aria-hidden="true" />
          <div className="min-w-0 space-y-1 break-words">
            <span className="font-semibold">
              {cliName} did not answer {agentName}'s last message{data.noModel ? "." : `, so ${agentName}'s own model answered it.`}
            </span>{" "}
            <span>{data.refused}</span>
          </div>
        </div>
      ) : null}
    </>
  );
}

function Settings({ agentId, data, cliName, models, asking, admin, onSaved }: { agentId: string; data: AgentCli; cliName: string; models: { value: string; name?: string }[]; /** Its CLI is being asked for what it offers. */ asking: boolean; admin: boolean; onSaved: () => Promise<void> }) {
  const [permissions, setPermissions] = useState<CliPreset>(data.permissions);
  const [model, setModel] = useState(data.model ?? "");
  const [smallModel, setSmallModel] = useState(data.smallModel ?? "");
  const [highModel, setHighModel] = useState(data.highModel ?? "");
  // The CLI's whole list on a press, in a wide window: a person who has not picked one knows no name to type. On a
  // phone the list waits for typing or the field's arrow, since one opened on a press moves under the keyboard.
  const wide = useWide();
  const [effort, setEffort] = useState(ownEffort(data));
  useEffect(() => {
    setPermissions(data.permissions);
    setModel(data.model ?? "");
    setSmallModel(data.smallModel ?? "");
    setHighModel(data.highModel ?? "");
    setEffort(ownEffort(data));
  }, [data.permissions, data.model, data.smallModel, data.highModel, data.effort, data.effortDefault]);
  // Its effort only when it changed: unchanged, a save of the model leaves `[llm]` as it was. Its lighter and stronger
  // models the same: a page saved by someone who never touched them writes neither.
  const tiers = { ...(smallModel !== (data.smallModel ?? "") ? { small_model: smallModel } : {}), ...(highModel !== (data.highModel ?? "") ? { high_model: highModel } : {}) };
  const save = useShownMutation({ mutationFn: () => api.setAgentCli(agentId, { permissions, model, ...tiers, ...(effort !== ownEffort(data) ? { effort } : {}) }), onSuccess: onSaved });
  const same = model.trim() ? "the model above" : `${cliName}'s default`;
  // What the two are for depends on where this agent's helpers run: through its coding app where that is its only
  // model, on Nouride's own model for it where it has one. What another agent asks of it reaches the coding app either way.
  const usedFor = (work: string) => (data.noModel ? `Used when it hands ${work} to a helper, or another agent asks it for some.` : `Used when another agent asks it for ${work}. Its own helpers run on Nouride's own model for it, below.`);

  return (
    <Card title="How it runs">
      <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); save.mutate(); }}>
        <Field label="Model" hint={models.length > 0 ? `One ${cliName} offers, or another name it takes. Empty: ${cliName}'s own default.` : asking ? `Asking ${cliName} for its models…` : `${cliName} lists its models here once a profile is signed in. Empty: its own default.`}>
          <Combobox
            options={models.map((entry) => entry.value)}
            describe={(value) => models.find((entry) => entry.value === value)?.name}
            value={model}
            onChange={setModel}
            disabled={!admin}
            placeholder={`${cliName}'s default`}
            listOnPress={wide}
          />
        </Field>
        {/* A lighter and a stronger model of the same coding app, for the work this agent hands to a helper or to
            another agent: it says which of the three each piece of work needs. Beside the model, where a person picking
            one model looks; empty, as it was before there were three, everything runs on the one above. */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2" data-cli-tiers>
          <Field label="Lighter model, for small jobs" hint={`${usedFor("quick, simple work")} Empty: ${same}.`}>
            <Combobox options={models.map((entry) => entry.value)} describe={(value) => models.find((entry) => entry.value === value)?.name} value={smallModel} onChange={setSmallModel} disabled={!admin} placeholder={`Same as ${same}`} listOnPress={wide} />
          </Field>
          <Field label="Stronger model, for hard jobs" hint={`${usedFor("hard work that has to be right")} Its missions work on it too. Empty: ${same}.`}>
            <Combobox options={models.map((entry) => entry.value)} describe={(value) => models.find((entry) => entry.value === value)?.name} value={highModel} onChange={setHighModel} disabled={!admin} placeholder={`Same as ${same}`} listOnPress={wide} />
          </Field>
        </div>
        <Effort data={data} cliName={cliName} value={effort} onChange={setEffort} disabled={!admin} />
        <Field label="What it may do without asking" hint={`Each is ${cliName}'s own mode. What it asks comes to you as an approval, in chat or here.`}>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {PRESETS.map((preset) => (
              <label key={preset.id} className={`cursor-pointer rounded-xl border p-3 transition-colors ${permissions === preset.id ? "border-primary bg-primary/5" : "border-base-content/10"}`}>
                <input type="radio" className="radio radio-sm radio-primary mr-2" name="preset" checked={permissions === preset.id} onChange={() => setPermissions(preset.id)} disabled={!admin} />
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
        <div className="flex items-center gap-3">
          <button type="submit" className="btn btn-primary btn-sm active:scale-95" disabled={!admin || save.isPending}>Save</button>
          {save.isSuccess ? <span className="text-success text-xs">Saved.</span> : null}
        </div>
        <ErrorNote error={save.error} />
      </form>
    </Card>
  );
}

/** Its own `[llm] effort`, or "default" where it follows the install's — the same value either way. */
function ownEffort(data: Pick<AgentCli, "effort" | "effortDefault">): string {
  return data.effort === null || data.effort === data.effortDefault ? "default" : data.effort;
}

/**
 * The effort it thinks with: the agent's one `[llm] effort` (or `[llm.defaults] effort`), set on the CLI where the model
 * it is on offers that value, its own kept where not. Chosen here (0.8.7) — it was shown and could not be changed — with
 * what the CLI offers, and the level it is on, beside each choice.
 */
function Effort({ data, cliName, value, onChange, disabled }: { data: AgentCli; cliName: string; value: string; onChange: (value: string) => void; disabled: boolean }) {
  const offered = data.efforts.some((entry) => entry.value === data.effort);
  const current = data.efforts.find((entry) => entry.current)?.value;
  const hint = data.efforts.length === 0
    ? `${cliName} lists its efforts after a turn, where its model offers any; until then the one chosen is tried.`
    : data.effort === null
      ? `No effort is set for it: ${cliName} keeps its own.`
      : offered
        ? `Its effort is ${data.effort}, set on ${cliName}.`
        : `Its effort is ${data.effort}, which this model does not offer: ${cliName} keeps its own.`;
  const choices = ["default", ...data.effortChoices];
  return (
    <Field label="Effort" hint={hint}>
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Effort">
        {choices.map((choice) => {
          const unoffered = choice !== "default" && data.efforts.length > 0 && !data.efforts.some((entry) => entry.value === choice);
          const label = choice === "default" ? `Default${data.effortDefault ? ` (${data.effortDefault})` : ""}` : choice;
          return (
            <button
              key={choice}
              type="button"
              role="radio"
              aria-checked={value === choice}
              disabled={disabled}
              onClick={() => onChange(choice)}
              title={unoffered ? `${cliName} does not offer this for its model: it keeps its own` : current === choice ? `${cliName} is on this now` : undefined}
              className={`btn btn-xs rounded-lg font-mono ${value === choice ? "btn-primary" : "btn-ghost border border-base-content/10"} ${unoffered ? "opacity-60" : ""}`}
            >
              {label}
              {current === choice ? " ·" : ""}
            </button>
          );
        })}
      </div>
    </Field>
  );
}
