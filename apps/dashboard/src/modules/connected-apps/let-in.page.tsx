/**
 * Where an app that signs in by itself is let in: the app sent the browser here, and an admin's answer sends it back.
 * They read which app asks, where their answer goes and what the app may do with a yes.
 *
 * Anybody can send a browser here, under any name. So what is said of an app is where its answer goes, which the daemon
 * holds it to, and its name is its own word, unless that site is one of an app this page knows.
 */

import { useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Check, TriangleAlert } from "lucide-react";
import type { McpSignInAsked } from "@nouride/wire";
import { Mascot } from "@/commons/components/brand/Mascot";
import { HomeAppLeave } from "@/commons/components/layout/HomeAppLeave";
import { DetailLoading } from "@/commons/components/ui/Skeleton";
import { Card, EmptyState, ErrorNote } from "@/commons/components/ui/ui";
import { useAgentPicks } from "@/commons/hooks/use-agent-picks";
import { useShownMutation } from "@/commons/hooks/use-shown-mutation";
import { api } from "@/commons/lib/api";
import { ApiError } from "@/commons/lib/api.client";
import { showsError } from "@/commons/lib/held-read";
import { listed } from "@/commons/lib/listed";
import { isAdmin, useMe } from "@/commons/lib/session";
import { AccessForm, fitting, isWhole, type AccessChoice, useChoice } from "./components/AccessForm";
import { LetAppsIn } from "./components/LetAppsIn";
import { useActsFor, useConnectedApps } from "./hooks/use-connected-apps";
import { allowed, heldBack, isWaiting, LASTS, NEW_LASTS, savesSessions, type Here } from "./lib/access";
import { appFrom, type ConnectedApp } from "./lib/apps";
import type { Connection, Connections } from "./lib/connections";

const quiet = "btn btn-outline border-base-content/30";
const toNouride = (
  <Link to="/" className={`${quiet} by-finger:min-h-11`}>
    Open Nouride
  </Link>
);

/** What an app is let in with until the reader says otherwise, and the connection made for it beforehand. */
interface Start {
  /** What it had when it was let in before, or what was picked for it on Connected apps; null for one nothing is known of. */
  from: Connection | null;
  again: boolean;
  ready?: string;
}

/**
 * An app that was here before starts from what it had: the reader's own connection, else one that acts for somebody who
 * cannot say yes here themselves. The daemon finds that one by the app and the person. One that is new starts from what
 * was made for it on Connected apps and still waits, which only an app known by its site can be told to be.
 */
function startOf({ before }: McpSignInAsked, { tokens, admins }: Connections, known: ConnectedApp | null, mine: string | undefined): Start {
  const was = before.flatMap((id) => tokens.filter((one) => one.id === id));
  const own = was.find((one) => one.person === mine) ?? was.find((one) => !admins.includes(one.person));
  if (own) return { from: own, again: true };
  const made = tokens.filter((one) => known && one.signsIn && one.app === known.id && isWaiting(one)).sort((one, other) => other.createdAt - one.createdAt)[0];
  return made ? { from: made, again: false, ready: made.id } : { from: null, again: false };
}

/** Which app asks, and where the answer goes: with a warning where nothing but that is known of it. */
function WhoAsks({ asked: { name, host }, known }: { asked: McpSignInAsked; known: ConnectedApp | null }) {
  if (host && !known) {
    return (
      <p role="note" className="rounded-xl bg-warning/15 px-3.5 py-2.5 text-sm leading-relaxed">
        {name ? <>This app calls itself “{name}”. </> : null}Your answer goes to <b className="[overflow-wrap:anywhere]">{host}</b>. Say yes only if you know that site and started this there.
      </p>
    );
  }
  return (
    <p className="text-sm leading-relaxed text-base-content/75">
      It asks to use your Nouride, and your answer goes back to {host ? <b className="text-base-content">{host}</b> : "a program on this device"}. Say yes only if you started this there.
    </p>
  );
}

/** What a yes gives it, in words. */
function Gives({ choice, here, person, agents, onChange }: { choice: AccessChoice; here: Here; /** Whom it acts for and the agents it is with, by name. */ person: string; agents: string[]; onChange: () => void }) {
  const short = heldBack(here.stands[choice.person], person);
  return (
    <Card
      title="What it may do"
      actions={
        <button type="button" className={`${quiet} btn-sm rounded-full by-finger:min-h-11`} onClick={onChange}>
          Change
        </button>
      }
    >
      <ul className="space-y-3.5">
        {allowed(choice.scopes, here).map(({ label, hint, trusted }) => (
          <li key={label} className="flex items-start gap-3 text-sm" data-may>
            {trusted ? <TriangleAlert size={18} aria-hidden="true" className="mt-0.5 shrink-0 text-warning" /> : <Check size={18} strokeWidth={3} aria-hidden="true" className="mt-0.5 shrink-0 text-success" />}
            <span className="space-y-0.5">
              <span className="block font-bold">{label}</span>
              {hint ? <span className="block leading-relaxed text-base-content/65">{hint}</span> : null}
            </span>
          </li>
        ))}
      </ul>
      <dl className="mt-5 grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-2 border-t border-base-content/[0.08] pt-4 text-sm">
        <dt className="text-base-content/65">Acts for</dt>
        <dd>
          {person}
          {short ? <span className="mt-0.5 block text-base-content/75">{short}</span> : null}
        </dd>
        <dt className="text-base-content/65">With</dt>
        <dd>{listed(agents)}</dd>
        <dt className="text-base-content/65">Access lasts</dt>
        <dd>{LASTS.find(({ days }) => days === choice.days)?.label}</dd>
      </dl>
    </Card>
  );
}

interface AskedProps {
  id: string;
  asked: McpSignInAsked;
  server: Connections;
}

function Answer({ id, asked, server }: AskedProps) {
  const { people, withAlso, mine, nameOf } = useActsFor();
  const { picks, pickOf } = useAgentPicks();
  const known = appFrom(asked.host);
  // A name nothing vouches for is said as the app's own word (`WhoAsks`), and not in the page's.
  const name = known?.name ?? (asked.host ? "" : asked.name);
  const [start] = useState(() => startOf(asked, server, known, mine));
  const { again, ready } = start;
  // The connection as it is now, not as it was when this page opened: somebody may have taken a thing off it since.
  const from = server.tokens.find((one) => one.id === start.from?.id) ?? start.from;
  const [changing, setChanging] = useState(!from && !mine);
  // One with nothing known of it starts narrow: one agent to ask, the orchestrator, for whoever reads the page. Where
  // that is nobody in People, the form is open from the start: whom it acts for is theirs to pick.
  const lasts = from ? (LASTS.find(({ days }) => days === (from.lastsDays ?? 0))?.days ?? NEW_LASTS) : NEW_LASTS;
  const agents = from?.agents.filter((one) => picks.some((pick) => pick.value === one)) ?? picks.slice(0, 1).map((pick) => pick.value);
  const [choice, setChoice] = useChoice(fitting({ person: from?.person ?? people[0]?.key ?? "", agents, scopes: from?.scopes ?? ["agents"], days: lasts }, server), server);
  const answer = useShownMutation({
    mutationFn: (allow: boolean) => {
      const { person, agents: with_, scopes, days } = choice;
      return api.answerMcpSignIn(
        id,
        allow ? { allow, person, agents: with_, scopes, ttl_days: days ?? NEW_LASTS, app: known?.id ?? "other", ...(known ? { name: known.name } : {}), ...(ready ? { connection: ready } : {}) } : { allow },
      );
    },
    onSuccess: ({ to }) => window.location.assign(to),
  });
  if (answer.isSuccess) return <EmptyState pose="speeding" title={`Going back to ${name || "the app"}`} description="If nothing happens, start again there." />;
  const whole = isWhole(choice);
  return (
    <>
      <header className="space-y-3">
        <Mascot pose="security" decorative className="w-24" />
        <h1 className="text-2xl [overflow-wrap:anywhere] sm:text-3xl">
          Let {name || "this app"} in{again ? " again" : ""}?
        </h1>
        <WhoAsks asked={asked} known={known} />
      </header>
      {/* What cannot be said yes to as it stands is opened to be put right. */}
      {changing || !whole ? (
        <AccessForm choice={choice} people={withAlso(from?.person ?? "")} here={server} told={false} saving={from && savesSessions(from) ? { was: true } : undefined} onChange={setChoice} />
      ) : (
        <Gives choice={choice} here={server} person={nameOf(choice.person)} agents={choice.agents.map((one) => pickOf(one).name)} onChange={() => setChanging(true)} />
      )}
      {server.enabled ? null : (
        <div role="note" className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-warning/15 px-3.5 py-2.5 text-sm">
          <p>
            <b>All apps are paused</b>, so it cannot get in yet.
          </p>
          <LetAppsIn className={`${quiet} btn-sm rounded-full by-finger:min-h-11`} />
        </div>
      )}
      {answer.error ? <ErrorNote error={answer.error} /> : null}
      <div className="flex flex-col-reverse gap-2.5 by-finger:*:min-h-11 sm:flex-row sm:justify-end">
        <button type="button" className={quiet} disabled={answer.isPending} onClick={() => answer.mutate(false)}>
          No
        </button>
        <button type="button" className="btn btn-primary" disabled={!whole || answer.isPending} onClick={() => answer.mutate(true)}>
          Let it in
        </button>
      </div>
    </>
  );
}

const Over = () => <EmptyState pose="confused" title="This is over" description="It was answered, or nobody answered in time. Go back to the app and start again there." action={toNouride} />;

function Asked({ id }: { id: string }) {
  // Asked once: answered, it is gone from the daemon, and this page says so by itself.
  const asked = useQuery({ queryKey: ["mcp-sign-in", id], queryFn: () => api.mcpSignIn(id), retry: false, staleTime: Infinity, refetchOnWindowFocus: false });
  const server = useConnectedApps();
  const { loading } = useActsFor();
  const { loading: picking } = useAgentPicks();
  if (asked.error instanceof ApiError && asked.error.status === 404) return <Over />;
  if (showsError(asked) || showsError(server)) return <ErrorNote error={asked.error ?? server.error} />;
  if (!asked.data || !server.data || loading || picking) return <DetailLoading cards={1} />;
  return <Answer id={id} asked={asked.data} server={server.data} />;
}

const Page = ({ children }: { children: ReactNode }) => (
  <main className="mx-auto flex w-full max-w-[38rem] flex-col gap-5 px-4 pt-[calc(1.5rem+env(safe-area-inset-top))] pb-[calc(2rem+env(safe-area-inset-bottom))] sm:px-6 sm:pt-14">{children}</main>
);

const AdminsAlone = () => <EmptyState pose="security" title="Admins only" description="Only an admin can let an app in. Sign in here as one, then start again in the app." action={toNouride} />;

export default function LetInPage({ id }: { id: string }) {
  const me = useMe();
  if (!me.data) return null;
  return (
    <Page>
      <HomeAppLeave />
      {!isAdmin(me.data) ? <AdminsAlone /> : id ? <Asked id={id} /> : <Over />}
    </Page>
  );
}
