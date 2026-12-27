/** One connected app: what it may do, changed where it stands, or its set-up. */

import { useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import type { McpTokenView } from "@nouride/wire";
import { DetailLoading } from "@/commons/components/ui/Skeleton";
import { useToast } from "@/commons/components/ui/toast";
import { EmptyState, ErrorNote, PageHeader } from "@/commons/components/ui/ui";
import { WayBack } from "@/commons/components/ui/WayBack";
import { useShownMutation } from "@/commons/hooks/use-shown-mutation";
import { api } from "@/commons/lib/api";
import { isAdmin, useMe } from "@/commons/lib/session";
import { AccessForm, fitting, isWhole, type AccessChoice } from "./components/AccessForm";
import { AdminsOnly, Foot, Steps } from "./components/Parts";
import { isWaiting, SetUp } from "./components/SetUp";
import { CONNECTED_APPS, useActsFor, useConnectedApps } from "./hooks/use-connected-apps";
import { endOf } from "./lib/access";
import { appOf, asTitle, calledIn } from "./lib/apps";
import { forgetKey } from "./lib/keys";

/** `setup`: its set-up. `access`: a step back from it. Neither: its access, opened from the list. */
export type ConnectionStep = "access" | "setup";
export const isConnectionStep = (value: unknown): value is ConnectionStep => value === "access" || value === "setup";

const FOLLOW_MS = 2_000;

/** The parts of `choice` that are not as the connection has them. */
function changed(token: McpTokenView, { person, agents, scopes, days }: AccessChoice): Parameters<typeof api.changeMcpToken>[1] {
  const same = (one: readonly string[], other: readonly string[]) => one.length === other.length && one.every((item) => other.includes(item));
  return {
    ...(person === token.person ? {} : { person }),
    ...(same(agents, token.agents) ? {} : { agents }),
    ...(same(scopes, token.scopes) ? {} : { scopes }),
    ...(days === null ? {} : { ttl_days: days }),
  };
}

function ChangeAccess({ token, admins, between }: { token: McpTokenView; /** Who is an admin here, by key. */ admins: string[]; /** A step of setting it up, not a change of its own. */ between: boolean }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const { people, nameOf, error } = useActsFor();
  const [choice, setChoice] = useState<AccessChoice>(() => fitting({ person: token.person, agents: token.agents, scopes: token.scopes, days: null }, admins));
  const save = useShownMutation({
    mutationFn: async () => {
      const to = changed(token, choice);
      return Object.keys(to).length > 0 ? await api.changeMcpToken(token.id, to) : null;
    },
    onSuccess: async (answer) => {
      await queryClient.invalidateQueries({ queryKey: CONNECTED_APPS });
      if (between) return navigate({ to: "/connected-apps/$id", params: { id: token.id }, search: { step: "setup" }, replace: true });
      if (answer) toast.success("Access changed");
      return navigate({ to: "/connected-apps" });
    },
  });
  // Whom it acts for is shown whoever that is: also somebody who has no account any more.
  const known = people.some((person) => person.key === token.person) ? people : [{ key: token.person, name: nameOf(token.person) }, ...people];
  return (
    <>
      <WayBack to={between ? "/connected-apps/new" : "/connected-apps"}>{between ? "Another app" : "Connected apps"}</WayBack>
      <PageHeader title={`What ${calledIn(token)} may do`} />
      {between ? <Steps at={2} /> : null}
      {error ? <ErrorNote error={error} /> : null}
      <AccessForm choice={choice} people={known} admins={admins} ends={endOf(token)} onChange={setChoice} />
      {save.error ? <ErrorNote error={save.error} /> : null}
      <Foot>
        <button type="button" className="btn btn-primary" disabled={!isWhole(choice) || save.isPending} onClick={() => save.mutate()}>
          {between ? "Next: set it up" : "Save"}
        </button>
      </Foot>
    </>
  );
}

function SetItUp({ token, on }: { token: McpTokenView; on: boolean }) {
  const navigate = useNavigate();
  const toast = useToast();
  const name = calledIn(token);
  const connected = on && !isWaiting(token);
  return (
    <>
      <WayBack to="/connected-apps/$id" params={{ id: token.id }} search={{ step: "access" }}>
        Access
      </WayBack>
      <PageHeader title={`Set up ${name}`} />
      <Steps at={3} />
      <SetUp token={token} app={appOf(token.app)} on={on} />
      <Foot>
        <button
          type="button"
          className={connected ? "btn btn-primary" : "btn btn-outline border-base-content/30"}
          onClick={() => {
            if (connected) {
              forgetKey(token.id);
              toast.success(`${asTitle(name)} is connected`);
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
  // Looked at again and again while the app's first call is waited for, which nothing else would tell the page of.
  const [follow, setFollow] = useState(step === "setup");
  const server = useConnectedApps(follow ? FOLLOW_MS : false);
  const token = server.data?.tokens.find((one) => one.id === id);
  const waits = step === "setup" && token !== undefined && isWaiting(token);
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
  return step === "setup" ? <SetItUp token={token} on={server.data.enabled} /> : <ChangeAccess key={token.id} token={token} admins={server.data.admins} between={step === "access"} />;
}

export default function ConnectionPage({ id, step }: { id: string; step?: ConnectionStep | undefined }) {
  const me = useMe();
  if (!me.data) return null;
  return <div className="flex max-w-[52rem] flex-col gap-5">{isAdmin(me.data) ? <Connection id={id} step={step} /> : <AdminsOnly />}</div>;
}
