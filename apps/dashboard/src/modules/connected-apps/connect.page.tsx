/** Connecting an app, first two of its three steps: which app it is, then what it may do. The third is its own page's. */

import { useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { DetailLoading } from "@/commons/components/ui/Skeleton";
import { ErrorNote, PageHeader } from "@/commons/components/ui/ui";
import { WayBack } from "@/commons/components/ui/WayBack";
import { useAgentPicks } from "@/commons/hooks/use-agent-picks";
import { useShownMutation } from "@/commons/hooks/use-shown-mutation";
import { api } from "@/commons/lib/api";
import { isAdmin, useMe } from "@/commons/lib/session";
import { AccessForm, isWhole, type AccessChoice } from "./components/AccessForm";
import { AdminsOnly, AfterRestart, Foot, Mark, Steps } from "./components/Parts";
import { forOneMore } from "./components/SaveSessions";
import { CONNECTED_APPS, useActsFor, useConnectedApps } from "./hooks/use-connected-apps";
import { isOn, NEW_LASTS, SESSIONS } from "./lib/access";
import { APPS, appOf, type ConnectedApp } from "./lib/apps";
import { keepKey } from "./lib/keys";

function PickApp() {
  return (
    <>
      <WayBack to="/connected-apps">Connected apps</WayBack>
      <PageHeader title="Which app do you want to connect?" />
      <Steps at={1} />
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3" aria-label="Apps">
        {APPS.map((app) => (
          <li key={app.id}>
            <Link
              to="/connected-apps/new"
              search={{ app: app.id }}
              className="flex h-full flex-col items-center rounded-[22px] border border-base-content/[0.08] bg-base-100 px-3 py-5 text-center shadow-soft transition-colors hover:border-secondary/40"
            >
              <Mark className="mb-2.5">{app.mark}</Mark>
              <span className="text-[15px] font-bold">{app.name}</span>
              <span className="text-sm text-base-content/65">{app.kind}</span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}

function NewAccess({ app }: { app: ConnectedApp }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const server = useConnectedApps();
  const { people, loading, error } = useActsFor();
  const { picks, loading: picking } = useAgentPicks();
  const [made, setMade] = useState<AccessChoice | null>(null);
  // Narrow until somebody says more: one agent to ask, the orchestrator, and nothing that is kept about anybody.
  const choice = made ?? { person: people[0]?.key ?? "", agents: picks.slice(0, 1).map((pick) => pick.value), scopes: ["agents"], days: NEW_LASTS };
  const create = useShownMutation({
    mutationFn: async () => {
      const { person, agents, scopes, days } = choice;
      const first = server.data?.tokens.length === 0;
      const answer = await api.createMcpToken({ person, agents, scopes, ttl_days: days ?? NEW_LASTS, app: app.id, ...(app.id === "other" ? {} : { name: app.name }), ...(app.signsInFrom ? { signs_in: true } : {}) });
      // The first app connected is let in with it. Where that fails, its set-up says that apps are paused and offers it.
      if (first && !answer.enabled) await api.setMcpServerEnabled(true).catch(() => null);
      // The same for the command that has its sessions saved: its step makes one where this failed.
      if (isOn(SESSIONS, scopes)) await forOneMore(answer.token.id).catch(() => null);
      return answer;
    },
    onSuccess: async ({ token, value }) => {
      if (value !== null) keepKey(token.id, value);
      await queryClient.invalidateQueries({ queryKey: CONNECTED_APPS });
      // In this step's place: a step back is which app, not a second connection.
      await navigate({ to: "/connected-apps/$id", params: { id: token.id }, search: { step: "setup" }, replace: true });
    },
  });
  if (loading || picking || server.isPending) return <DetailLoading cards={2} />;
  if (!server.data) return <ErrorNote error={server.error} />;
  if (server.data.older) return <AfterRestart />;
  return (
    <>
      <WayBack to="/connected-apps/new">Another app</WayBack>
      <PageHeader title={`What ${app.id === "other" ? "the app" : app.name} may do`} />
      <Steps at={2} />
      {error ? <ErrorNote error={error} /> : null}
      <AccessForm choice={choice} people={people} here={server.data} saving={server.data.sessionApps.some(({ id }) => id === app.id) ? { was: false } : undefined} onChange={setMade} />
      {create.error ? <ErrorNote error={create.error} /> : null}
      <Foot>
        <button type="button" className="btn btn-primary" disabled={!isWhole(choice) || create.isPending} onClick={() => create.mutate()}>
          Next: set it up
        </button>
      </Foot>
    </>
  );
}

export default function ConnectPage({ app }: { app?: string | undefined }) {
  const me = useMe();
  if (!me.data) return null;
  return <div className="flex max-w-[52rem] flex-col gap-5">{!isAdmin(me.data) ? <AdminsOnly /> : app ? <NewAccess key={app} app={appOf(app)} /> : <PickApp />}</div>;
}
