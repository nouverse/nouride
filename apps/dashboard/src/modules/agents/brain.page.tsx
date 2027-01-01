/**
 * An agent's Brain tab: what answers it and how that runs, one tab for every agent, laid out the same whether a model
 * or a coding app answers. An agent on a model had a tab named for its model and one on a coding app a Brain tab,
 * each with its own cards, buttons and words for the same questions: a person with both kinds learned two pages.
 *
 * In order: what answers it, with the way to change that; for a coding app, the app, its version and its account; how
 * it runs (its model, its lighter and its stronger one, each with its effort, saved together); who answers when it
 * cannot; and for a coding app, folded, the model that answers when the app cannot, drawn with the same form.
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { Link } from "@tanstack/react-router";
import type { AgentSummary } from "@nouride/wire";
import { CardLoading } from "@/commons/components/ui/Skeleton";
import { Card, ErrorNote } from "@/commons/components/ui/ui";
import { useAgentCliProfiles } from "@/commons/hooks/use-cli-accounts";
import { api } from "@/commons/lib/api";
import { offeredProfiles } from "@/commons/lib/bundled-gateway";
import { canWrite, isAdmin, useMe } from "@/commons/lib/session";
import { AgentFallbacks } from "./components/AgentFallbacks";
import { AnsweredByCard } from "./components/AnsweredByCard";
import { CliHowItRuns } from "./components/CliHowItRuns";
import { CliProfiles } from "./components/CliProfiles";
import { CodingCliCard } from "./components/CodingCliCard";
import { HowItRuns } from "./components/HowItRuns";
import { NextAccounts } from "./components/NextAccounts";
import { NougateHidden, nougateStanding, ProviderWays } from "./components/NougateStanding";
import { SideJobTrouble } from "./components/SideJobTrouble";
import { showsError } from "@/commons/lib/held-read";

export default function AgentBrainPage({ agentId }: { agentId: string }) {
  const status = useQuery({ queryKey: ["status"], queryFn: api.status });
  const me = useMe();
  const agent = status.data?.agents.find((one) => one.id === agentId);
  if (status.isPending) return <CardLoading lines={4} />;
  // An agent that is not there is the layout's to say, over this tab.
  if (!agent) return null;
  return (
    <div className="space-y-6">
      <SideJobTrouble agentId={agentId} helpers={status.data?.helpers} details={isAdmin(me.data ?? null)} />
      {agent.external ? <CliBrain agent={agent} /> : <ModelBrain agent={agent} />}
    </div>
  );
}

/** An agent's own model and who answers when it cannot: an agent on a model, and a coding app's agent's fold. */
function OwnModel({ agent, own = false }: { agent: AgentSummary; own?: boolean }) {
  const me = useMe();
  const editable = canWrite(me.data ?? null);
  const providers = useQuery({ queryKey: ["providers"], queryFn: api.providers, retry: false });
  const profiles = offeredProfiles(providers.data?.providers ?? [], agent.provider);
  return (
    <>
      <HowItRuns agent={agent} editable={editable} own={own} />
      <AgentFallbacks agent={agent} profiles={profiles.map((entry) => entry.name)} editable={editable} note={<NougateHidden providers={providers.data?.providers ?? []} />} />
    </>
  );
}

function ModelBrain({ agent }: { agent: AgentSummary }) {
  const me = useMe();
  return (
    <div className="space-y-6" data-brain="model">
      <AnsweredByCard agent={agent} admin={isAdmin(me.data ?? null)} />
      <OwnModel agent={agent} />
    </div>
  );
}

function CliBrain({ agent }: { agent: AgentSummary }) {
  const agentId = agent.id;
  const me = useMe();
  const admin = isAdmin(me.data ?? null);
  const queryClient = useQueryClient();
  // Polled while a sign-in runs, so what its terminal prints arrives as it prints it.
  const cli = useQuery({ queryKey: ["agent-cli", agentId], queryFn: () => api.agentCli(agentId), refetchInterval: (query) => (query.state.data?.login?.running ? 1_500 : false) });
  const scan = useQuery({ queryKey: ["external-clis"], queryFn: () => api.externalClis(), staleTime: 60_000 });
  const providers = useQuery({ queryKey: ["providers"], queryFn: api.providers, retry: false });
  const profiles = useAgentCliProfiles(agentId);
  const recheck = useMutation({ mutationFn: () => api.agentCliProfiles(agentId, true), onSuccess: (answer) => queryClient.setQueryData(["agent-cli-profiles", agentId], answer) });
  // What its CLI said of itself when it was asked (its models, the one it is on) is what the page's head and its
  // chats name it by: read again once the CLI has answered, where they said "its default model" until a reload.
  const asked = profiles.dataUpdatedAt;
  useEffect(() => {
    if (asked > 0) void queryClient.invalidateQueries({ queryKey: ["status"] });
  }, [asked, queryClient]);
  // A sign-in that just ended changed what a profile is: asked again, not taken from the last answer.
  const signingIn = cli.data?.login?.running ?? false;
  const was = useRef(signingIn);
  const askAgain = recheck.mutate;
  useEffect(() => {
    if (was.current && !signingIn) askAgain();
    was.current = signingIn;
  }, [signingIn, askAgain]);

  if (cli.isPending) return <CardLoading lines={4} />;
  if (showsError(cli) || !cli.data) return <ErrorNote error={cli.error} />;
  const data = cli.data;
  const row = scan.data?.clis.find((entry) => entry.id === data.cli);
  const cliName = row?.name ?? data.cli;
  const agentName = agent.displayName ?? agentId;
  // Whether a model of its own can be picked for it: a provider that can answer. And where Nougate stands, if not.
  const canPick = offeredProfiles(providers.data?.providers ?? []).some((one) => one.hasCredential);
  const standing = nougateStanding(providers.data?.providers ?? []);
  const changed = async () => {
    await queryClient.invalidateQueries({ queryKey: ["agent-cli", agentId] });
    await queryClient.invalidateQueries({ queryKey: ["agent-cli-profiles", agentId] });
  };
  const signedOut = profiles.data?.profiles.some((profile) => profile.inUse && profile.signedIn === false) === true;
  // What is left to do before it answers, said at the top; one that answers is told nothing of a sign-in it has.
  const left = row && !row.installed ? `install ${cliName} and sign in to it` : signedOut ? "sign in its account" : null;

  return (
    <div className="space-y-6" data-brain="cli">
      <p className="text-base-content/65 max-w-2xl text-sm leading-relaxed">
        {cliName} answers {agentName}, running on this server as {agentName}. It reads {agentName}'s files from the
        Files tab and uses Nouride's tools (chat, memory, missions). {left ? `To get it working, ${left} below; then talk` : "Talk"} to{" "}
        {agentName} like any agent.
      </p>

      <AnsweredByCard agent={agent} admin={admin} />
      <CodingCliCard row={row} data={data} cliName={cliName} agentName={agentName} admin={admin} signedOut={signedOut} />
      <CliProfiles
        agentId={agentId}
        agentName={agentName}
        cliName={cliName}
        cli={data.cli}
        admin={admin}
        canLogin={row?.login ?? true}
        loginNote={row?.loginNote}
        login={data.login}
        accounts={data.accounts}
        noModel={data.noModel === true}
        answer={profiles.data}
        checking={profiles.isFetching || recheck.isPending}
        error={profiles.error ?? recheck.error}
        onRecheck={() => recheck.mutate()}
        onChanged={changed}
      />

      <CliHowItRuns agentId={agentId} data={data} tiers={agent.tiers} cliName={cliName} models={profiles.data?.models ?? data.models ?? []} asking={profiles.isFetching} admin={admin} onSaved={async () => {
        await queryClient.invalidateQueries({ queryKey: ["agent-cli", agentId] });
        await queryClient.invalidateQueries({ queryKey: ["status"] });
      }} />

      <NextAccounts agentId={agentId} agentName={agentName} data={data} admin={admin} onSaved={async () => {
        await changed();
        await queryClient.invalidateQueries({ queryKey: ["cli-accounts"] });
      }} />

      {/* The model of a turn the coding app cannot answer and of the helpers it starts, folded: it is not what answers.
          Nouride's side jobs for it are said to run elsewhere: they ran on this one, which nobody looked at once the app
          answered, and a model its provider stopped serving failed each of them with nothing shown. With no model of its own and no provider to pick one from, there is nothing to set: said, where an
          empty form with a guessed reading size and a fallback with nothing to choose stood. */}
      {data.noModel && !canPick ? (
        <Card title={`Everything ${agentName} does runs through ${cliName}`} description={`Its helpers, its memory and its reviews use the models chosen above. To give that side work a model of its own, ${standing === "off" ? "turn on Nougate and sign in to an account there, or add a model provider" : standing === "no-account" ? "sign in to an account on Nougate, or add a model provider" : "add a model provider"}.`}>
          <div data-no-own-model={standing ?? "none"}>
            <ProviderWays standing={standing} />
          </div>
        </Card>
      ) : (
        <details className="rounded-2xl border border-base-content/10 p-4" data-own-model>
          <summary className="cursor-pointer text-sm font-semibold">Nouride's own model for {agentName}</summary>
          <div className="mt-4 space-y-6">
            <p className="text-base-content/65 max-w-2xl text-sm leading-relaxed">
              It answers a turn {cliName} cannot, signed out or at its account's limit, saying so, and runs a mission's review and the helpers {agentName} hands work to.
            </p>
            <p className="text-base-content/65 max-w-2xl text-sm leading-relaxed" data-side-jobs>
              Nouride's side jobs for {agentName} do not run on it: the memory pass, learning a skill, reading an image, the quick reply while it works and a side question run on the default model, set on the <Link to="/models" className="link">Models</Link> page, and through {cliName} where none is set.
            </p>
            <OwnModel agent={agent} own />
          </div>
        </details>
      )}
    </div>
  );
}
