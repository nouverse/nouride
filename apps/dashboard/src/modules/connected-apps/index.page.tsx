/**
 * Connected apps: Nouride used from other AI apps, over MCP at `/mcp`. The apps that are let in, each with whom it acts
 * for, what it may do and when it last did, and one switch over them all.
 *
 * The other direction, an outside service an agent here uses, is Connectors.
 *
 * An admin's: an app that is let in reaches what is kept about a person.
 */

import { useState, type ReactNode } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { DetailLoading } from "@/commons/components/ui/Skeleton";
import { ToggleRow } from "@/commons/components/ui/ToggleRow";
import { useToast } from "@/commons/components/ui/toast";
import { Card, EmptyState, ErrorNote, PageHeader } from "@/commons/components/ui/ui";
import { useAgentPicks } from "@/commons/hooks/use-agent-picks";
import { useSaved } from "@/commons/hooks/use-saved";
import { api } from "@/commons/lib/api";
import { isAdmin, useMe } from "@/commons/lib/session";
import { ConnectionRow } from "./components/ConnectionRow";
import { AdminsOnly } from "./components/Parts";
import { forOneMore } from "./components/SaveSessions";
import { CONNECTED_APPS, useActsFor, useConnectedApps } from "./hooks/use-connected-apps";
import type { Connections as Connected } from "./lib/connections";
import { forgetKey, keepKey, sessionsOf } from "./lib/keys";

const connect = (
  <Link to="/connected-apps/new" className="btn btn-primary max-sm:w-full by-finger:min-h-11">
    Connect an app
  </Link>
);

/** The one switch over all of them. */
function LetThemIn({ on }: { on: boolean }) {
  const queryClient = useQueryClient();
  const saved = useSaved();
  const toggle = useMutation({
    mutationFn: api.setMcpServerEnabled,
    onSuccess: (answer) => {
      saved(answer, answer.enabled ? "Connected apps are let in" : "Connected apps are paused");
      return queryClient.invalidateQueries({ queryKey: CONNECTED_APPS });
    },
  });
  return (
    <Card>
      <div className="space-y-3">
        <ToggleRow
          end
          label="Let connected apps in"
          hint={on ? "Turn it off to pause them all. Nothing is deleted." : "All apps are paused. They get in again when you turn this on."}
          checked={on}
          disabled={toggle.isPending}
          onChange={(next) => toggle.mutate(next)}
        />
        {toggle.error ? <ErrorNote error={toggle.error} /> : null}
      </div>
    </Card>
  );
}

function Connections({ server }: { server: Connected }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const toast = useToast();
  const { nameOf } = useActsFor();
  const { pickOf } = useAgentPicks();
  const [open, setOpen] = useState<string | null>(null);
  const again = useMutation({
    mutationFn: (id: string) => api.renewMcpToken(id),
    onSuccess: async ({ token, value }) => {
      if (value !== null) keepKey(token.id, value);
      await queryClient.invalidateQueries({ queryKey: CONNECTED_APPS });
      await navigate({ to: "/connected-apps/$id", params: { id: token.id }, search: { step: "setup" } });
    },
  });
  const computer = useMutation({
    mutationFn: forOneMore,
    onSuccess: async (_, id) => {
      await queryClient.invalidateQueries({ queryKey: CONNECTED_APPS });
      await navigate({ to: "/connected-apps/$id", params: { id }, search: { step: "sessions" } });
    },
  });
  const disconnect = useMutation({
    mutationFn: (id: string) => api.revokeMcpToken(id),
    onSuccess: async ({ id }) => {
      forgetKey(id);
      forgetKey(sessionsOf(id));
      toast.success("Disconnected");
      await queryClient.invalidateQueries({ queryKey: CONNECTED_APPS });
    },
  });
  const all = [again, computer, disconnect];
  const act = (what: (typeof all)[number], id: string) => {
    for (const one of all) one.reset();
    what.mutate(id);
  };
  return (
    <ul className="divide-y divide-base-content/[0.08] overflow-hidden rounded-[22px] border border-base-content/[0.08] bg-base-100 shadow-soft" aria-label="Your apps">
      {server.tokens.map((token) => (
        <ConnectionRow
          key={token.id}
          token={token}
          person={nameOf(token.person)}
          agents={token.agents.map((id) => pickOf(id).name)}
          here={server}
          open={open === token.id}
          paused={!server.enabled}
          busy={all.some((one) => one.isPending)}
          error={all.find((one) => one.variables === token.id && one.error)?.error ?? null}
          onToggle={() => setOpen(open === token.id ? null : token.id)}
          onAgain={() => (server.older ? void navigate({ to: "/connected-apps/$id", params: { id: token.id } }) : act(again, token.id))}
          onComputer={() => act(computer, token.id)}
          onDisconnect={() => act(disconnect, token.id)}
        />
      ))}
    </ul>
  );
}

const Head = ({ actions }: { actions?: ReactNode }) => (
  <PageHeader className="max-sm:*:w-full" title="Connected apps" description="Use your agents, and what they remember, from Claude Code, ChatGPT and other AI apps." actions={actions} />
);

function ConnectedApps() {
  const server = useConnectedApps();
  if (!server.data) {
    return (
      <>
        <Head />
        {server.isPending ? <DetailLoading cards={2} /> : <ErrorNote error={server.error} />}
      </>
    );
  }
  if (server.data.tokens.length === 0) {
    return (
      <>
        <Head />
        <Card>
          <EmptyState pose="delivery" title="No app is connected" description="Pick the app, choose what it may do, and paste what Nouride gives you." action={connect} />
        </Card>
      </>
    );
  }
  return (
    <>
      <Head actions={connect} />
      <LetThemIn on={server.data.enabled} />
      <Connections server={server.data} />
    </>
  );
}

export default function ConnectedAppsPage() {
  const me = useMe();
  if (!me.data) return null;
  return (
    <div className="max-w-[52rem] space-y-5">
      {isAdmin(me.data) ? (
        <ConnectedApps />
      ) : (
        <>
          <Head />
          <AdminsOnly />
        </>
      )}
    </div>
  );
}
