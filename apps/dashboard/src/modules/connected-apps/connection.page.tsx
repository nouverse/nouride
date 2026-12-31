/** One connected app: what it may do, changed where it stands, or its set-up. */

import { useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import type { McpSessionApp } from "@nouride/wire";
import { DetailLoading } from "@/commons/components/ui/Skeleton";
import { useToast } from "@/commons/components/ui/toast";
import { EmptyState, ErrorNote, PageHeader } from "@/commons/components/ui/ui";
import { WayBack } from "@/commons/components/ui/WayBack";
import { useShownMutation } from "@/commons/hooks/use-shown-mutation";
import { api } from "@/commons/lib/api";
import { isAdmin, useMe } from "@/commons/lib/session";
import { AccessForm, fitting, isWhole, useChoice, type AccessChoice } from "./components/AccessForm";
import { AdminsOnly, AfterRestart, Foot, Steps } from "./components/Parts";
import { forOneMore } from "./components/SaveSessions";
import { SetUp } from "./components/SetUp";
import { CONNECTED_APPS, useActsFor, useConnectedApps } from "./hooks/use-connected-apps";
import { endOf, isOn, isWaiting, savesSessions, SESSIONS, waitsForComputer } from "./lib/access";
import { appOf, asTitle, calledIn } from "./lib/apps";
import type { Connection as Connected, Connections } from "./lib/connections";
import { forgetKey, sessionsOf } from "./lib/keys";

/** `setup`: its set-up. `access`: a step back from it. `sessions`: having its sessions saved. None: its access, opened from the list. */
const STEPS = ["access", "setup", "sessions"] as const;
export type ConnectionStep = (typeof STEPS)[number];
export const isConnectionStep = (value: unknown): value is ConnectionStep => STEPS.some((step) => step === value);

const FOLLOW_MS = 2_000;

/** The app a connection's sessions can be saved from automatically, whether or not they are. */
const sessionAppOf = ({ sessions }: Connected, { sessionApps }: Connections): McpSessionApp | undefined => sessionApps.find(({ id }) => id === sessions?.app);

/** The parts of `choice` that are not as the connection has them. One whose account is gone is said anew for its person. */
function changed(token: Connected, { person, agents, scopes, days }: AccessChoice): Parameters<typeof api.changeMcpToken>[1] {
  const same = (one: readonly string[], other: readonly string[]) => one.length === other.length && one.every((item) => other.includes(item));
  return {
    ...(person === token.person && token.standing !== "gone" ? {} : { person }),
    ...(same(agents, token.agents) ? {} : { agents }),
    ...(same(scopes, token.scopes) ? {} : { scopes }),
    ...(days === null ? {} : { ttl_days: days }),
  };
}

function ChangeAccess({ token, server, between }: { token: Connected; server: Connections; /** A step of setting it up, not a change of its own. */ between: boolean }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const { withAlso, error } = useActsFor();
  const [choice, setChoice] = useChoice(fitting({ person: token.person, agents: token.agents, scopes: token.scopes, days: null }, server), server);
  // The computers of its person until now save nothing for somebody else.
  const saves = savesSessions(token) && choice.person === token.person;
  // From off to on there is a command to run, so a step more.
  const more = isOn(SESSIONS, choice.scopes) && !saves;
  const save = useShownMutation({
    mutationFn: async () => {
      const to = changed(token, choice);
      const answer = Object.keys(to).length > 0 ? await api.changeMcpToken(token.id, to) : null;
      // Where that fails, the step itself makes one.
      if (more) await forOneMore(token.id).catch(() => null);
      return { answer, more };
    },
    onSuccess: async ({ answer, more }) => {
      await queryClient.invalidateQueries({ queryKey: CONNECTED_APPS });
      const step = (step: ConnectionStep) => navigate({ to: "/connected-apps/$id", params: { id: token.id }, search: { step }, replace: true });
      if (between) return step("setup");
      if (answer) toast.success("Access changed");
      return more ? step("sessions") : navigate({ to: "/connected-apps" });
    },
  });
  return (
    <>
      <WayBack to={between ? "/connected-apps/new" : "/connected-apps"}>{between ? "Another app" : "Connected apps"}</WayBack>
      <PageHeader title={`What ${calledIn(token)} may do`} />
      {between ? <Steps at={2} /> : null}
      {error ? <ErrorNote error={error} /> : null}
      <AccessForm choice={choice} people={withAlso(token.person)} here={server} ends={endOf(token)} saving={sessionAppOf(token, server) && { was: saves }} onChange={setChoice} />
      {save.error ? <ErrorNote error={save.error} /> : null}
      <Foot>
        <button type="button" className="btn btn-primary" disabled={!isWhole(choice) || save.isPending} onClick={() => save.mutate()}>
          {between || more ? "Next: set it up" : "Save"}
        </button>
      </Foot>
    </>
  );
}

/** Whether something is waited for from outside: the app's first call, or its computer's. */
const waitsFor = (token: Connected, alone: boolean): boolean => (!alone && isWaiting(token)) || waitsForComputer(token);

function SetItUp({ token, server: { enabled, outside }, saves, alone }: { token: Connected; server: Connections; saves: McpSessionApp | undefined; /** The saving of its sessions, and nothing else. */ alone: boolean }) {
  const navigate = useNavigate();
  const toast = useToast();
  const name = calledIn(token);
  const connected = enabled && !waitsFor(token, alone);
  return (
    <>
      {alone ? (
        <WayBack to="/connected-apps">Connected apps</WayBack>
      ) : (
        <WayBack to="/connected-apps/$id" params={{ id: token.id }} search={{ step: "access" }}>
          Access
        </WayBack>
      )}
      <PageHeader title={alone ? `Save ${name}'s sessions` : `Set up ${name}`} />
      {alone ? null : <Steps at={3} />}
      <SetUp token={token} app={appOf(token.app)} on={enabled} outside={outside} saves={saves} alone={alone} />
      <Foot>
        <button
          type="button"
          className={connected ? "btn btn-primary" : "btn btn-outline border-base-content/30"}
          onClick={() => {
            if (connected) {
              if (!alone) forgetKey(token.id);
              forgetKey(sessionsOf(token.id));
              toast.success(alone ? `${asTitle(name)}'s sessions are saved from now on` : `${asTitle(name)} is connected`);
            }
            void navigate({ to: "/connected-apps" });
          }}
        >
          Done
        </button>
      </Foot>
    </>
  );
}

function Connection({ id, step }: { id: string; step: ConnectionStep | undefined }) {
  // Looked at again and again while a first call is waited for, which nothing else would tell the page of.
  const [follow, setFollow] = useState(step === "setup" || step === "sessions");
  const server = useConnectedApps(follow ? FOLLOW_MS : false);
  const token = server.data?.tokens.find((one) => one.id === id);
  const saves = token && server.data && savesSessions(token) ? sessionAppOf(token, server.data) : undefined;
  // Where that was turned off meanwhile, its access is what there is to see.
  const sets = step === "setup" || (step === "sessions" && saves !== undefined);
  const waits = sets && token !== undefined && waitsFor(token, step === "sessions");
  if (follow !== waits && server.data) setFollow(waits);
  if (server.isPending) return <DetailLoading cards={2} />;
  if (!server.data) return <ErrorNote error={server.error} />;
  if (!token) {
    return (
      <EmptyState
        pose="noSignal"
        title="This app is not connected"
        description="It was disconnected, or this address is an old one."
        action={
          <Link to="/connected-apps" className="btn btn-primary by-finger:min-h-11">
            Connected apps
          </Link>
        }
      />
    );
  }
  if (server.data.older) return <AfterRestart />;
  return sets ? <SetItUp token={token} server={server.data} saves={saves} alone={step === "sessions"} /> : <ChangeAccess key={token.id} token={token} server={server.data} between={step === "access"} />;
}

export default function ConnectionPage({ id, step }: { id: string; step?: ConnectionStep | undefined }) {
  const me = useMe();
  if (!me.data) return null;
  return <div className="flex max-w-[52rem] flex-col gap-5">{isAdmin(me.data) ? <Connection id={id} step={step} /> : <AdminsOnly />}</div>;
}
