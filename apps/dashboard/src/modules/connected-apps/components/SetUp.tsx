/**
 * Setting an app up, everything to paste in one place: how it is connected, what tells it when to use Nouride, and the
 * wait for its first call. A step's number becomes a tick once what it gives has been copied, or the call came.
 */

import { useState, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Pause, SquareTerminal } from "lucide-react";
import type { McpSessionApp } from "@nouride/wire";
import { CopyButton } from "@/commons/components/ui/CopyButton";
import { Card, ErrorNote } from "@/commons/components/ui/ui";
import { useAgentPicks } from "@/commons/hooks/use-agent-picks";
import { api } from "@/commons/lib/api";
import { DOCS_URL } from "@/commons/lib/docs";
import { cn } from "@/commons/lib/utils";
import { CONNECTED_APPS } from "../hooks/use-connected-apps";
import { callsHere, firstQuestion, hasEnded, isWaiting, toTell } from "../lib/access";
import { asTitle, calledIn, type ConnectedApp, type Piece } from "../lib/apps";
import type { Connection } from "../lib/connections";
import { keepKey, keyOf, masked } from "../lib/keys";
import { LetAppsIn } from "./LetAppsIn";
import { BOX, NotCopied, Paste, small, Stands, Step, WithKey } from "./Pasting";
import { SaveSessions } from "./SaveSessions";

function Pieces({ pieces, value, shown, onCopied }: { pieces: Piece[]; value: string; shown: string; onCopied: (label: string, ok: boolean) => void }) {
  return (
    <div className={cn(BOX, "divide-y divide-base-content/10")}>
      {pieces.map(({ label, text }) => (
        <div key={label} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 py-2 pr-2 pl-4 sm:grid-cols-[6rem_minmax(0,1fr)_auto]">
          <span className="text-sm text-base-content/65 max-sm:col-span-2">{label}</span>
          <span className="font-mono text-[13px] [overflow-wrap:anywhere]">
            <WithKey text={text} value={value} shown={shown} />
          </span>
          <CopyButton text={text} what={label} className={small(false)} onCopied={(ok) => onCopied(label, ok)} />
        </div>
      ))}
    </div>
  );
}

/** What a text in one piece is copied as, where one in several has a label for each. */
const WHOLE = "all";

/** What connects it, with its key in it; or a way to a new key, once the page has forgotten the one it made. */
function ConnectIt({ token, app, on }: { token: Connection; app: ConnectedApp; on: boolean }) {
  const queryClient = useQueryClient();
  const [key, setKey] = useState(() => keyOf(token.id));
  const [copied, setCopied] = useState<ReadonlySet<string>>(new Set());
  // Where the browser would not copy, the key is there to be read.
  const [whole, setWhole] = useState(false);
  const again = useMutation({
    mutationFn: () => api.renewMcpToken(token.id),
    onSuccess: async ({ value }) => {
      if (value !== null) keepKey(token.id, value);
      setKey(value);
      await queryClient.invalidateQueries({ queryKey: CONNECTED_APPS });
    },
  });
  const waiting = isWaiting(token);
  // What the person is here to do now has the page's main button.
  const main = on && waiting;
  if (!key) {
    return (
      <Step mark={1} done={!waiting} title="Connect it">
        <p className="text-sm text-base-content/75">
          {hasEnded(token) ? "Its access has ended. A new key starts it again, for as long as before." : "Its key was shown one time. A new one takes its place when the app first uses it."}
        </p>
        <button type="button" className={small(main)} disabled={again.isPending} onClick={() => again.mutate()}>
          Make a new key
        </button>
        {again.error ? <ErrorNote error={again.error} /> : null}
      </Step>
    );
  }
  const paste = app.paste(`${window.location.origin}/mcp`, key);
  const parts = typeof paste === "string" ? [WHOLE] : paste.map(({ label }) => label);
  const shown = whole ? key : masked(key);
  const took = (label: string, ok: boolean) => (ok ? setCopied((now) => new Set([...now, label])) : setWhole(true));
  const note = token.renewing ? "It is shown this one time. The old one works until the app uses this one." : "It is shown this one time.";
  return (
    <Step mark={1} done={!waiting || parts.every((part) => copied.has(part))} title="Connect it">
      <p className="text-sm leading-relaxed text-base-content/75">{app.how}</p>
      {typeof paste === "string" ? (
        <Paste text={paste} main={main && copied.size === 0} note={`Your key is in it. ${note}`} onCopied={(ok) => took(WHOLE, ok)}>
          <WithKey text={paste} value={key} shown={shown} />
        </Paste>
      ) : (
        <>
          <Pieces pieces={paste} value={key} shown={shown} onCopied={took} />
          <p className="text-sm text-base-content/65">{note.replace(/^It/, "The key")}</p>
        </>
      )}
      {whole ? <NotCopied /> : null}
    </Step>
  );
}

/**
 * The site an app that signs in by itself finds this Nouride at: the one the internet reaches it by, else the one this
 * page is read at, where that is one an app may sign in to. An app somewhere else cannot come to this device's own.
 */
function siteFor(app: ConnectedApp, outside: string | null): string | null {
  const here = app.signsInFrom ? window.location.protocol === "https:" : window.isSecureContext;
  return outside ?? (here ? window.location.origin : null);
}

/** What connects an app that signs in by itself: the address, and an admin's yes when it brings them here. */
function PointItHere({ token, app, on, outside }: { token: Connection; app: ConnectedApp; on: boolean; outside: string | null }) {
  const [copied, setCopied] = useState(false);
  const waiting = isWaiting(token);
  const name = calledIn(token);
  const site = siteFor(app, outside);
  if (!site) {
    return (
      <Step mark={1} done={!waiting} title="Connect it">
        <p role="note" className="rounded-xl bg-warning/15 px-3.5 py-2.5 text-sm leading-relaxed">
          {asTitle(name)} comes in from the internet, and this server has no public address yet. Whoever runs the server can set one.{" "}
          <a className="link" href={`${DOCS_URL}/docs/manual/connected-apps/#an-app-outside-your-network`} target="_blank" rel="noreferrer">
            How
          </a>
        </p>
      </Step>
    );
  }
  const address = `${site}/mcp`;
  return (
    <Step mark={1} done={!waiting || copied} title="Connect it">
      <p className="text-sm leading-relaxed text-base-content/75">{app.signsInFrom ? app.how : "In the app, add Nouride by this address and sign in from there."}</p>
      <Paste text={address} main={on && waiting && !copied} note={`No key to paste: ${name} brings you back here to say yes.`} onCopied={(ok) => ok && setCopied(true)}>
        {address}
      </Paste>
    </Step>
  );
}

/** In place of what is waited for, while all apps are paused: what lets them in. */
function Paused({ mark, token }: { mark: ReactNode; token: Connection }) {
  const paused = (
    <p className="text-sm">
      <b>All apps are paused</b>, so {calledIn(token)} cannot get in yet.
    </p>
  );
  return (
    <Step mark={mark} done={false} title={paused}>
      <LetAppsIn className={small(true)} />
    </Step>
  );
}

/** Its first call, waited for, and what to ask it. */
function FirstCall({ mark, token }: { mark: ReactNode; token: Connection }) {
  const { pickOf } = useAgentPicks();
  const waiting = isWaiting(token);
  return (
    <Step mark={mark} done={!waiting} title={<Stands waiting={waiting}>{waiting ? "Waiting for the first call" : `${asTitle(calledIn(token))} is connected`}</Stands>}>
      <p className="text-sm text-base-content/75">
        Ask it: <b>“{firstQuestion(token.scopes, pickOf(token.agents[0] ?? "").name)}”</b>
      </p>
    </Step>
  );
}

export function SetUp({
  token,
  app,
  on,
  outside,
  saves,
  alone = false,
}: {
  token: Connection;
  app: ConnectedApp;
  on: boolean;
  /** This install's site as the internet reaches it. */
  outside: string | null;
  /** The app its sessions are saved from automatically, where they are. */
  saves: McpSessionApp | undefined;
  /** The saving of its sessions and nothing else: the app is connected already. */
  alone?: boolean;
}) {
  const [told, setTold] = useState(false);
  const calls = !alone && callsHere(token);
  const lines = calls ? toTell(token.scopes) : [];
  const next = lines.length > 0 ? 3 : 2;
  return (
    <Card>
      <ol className="divide-y divide-base-content/[0.08]">
        {!calls ? null : token.signsIn ? <PointItHere token={token} app={app} on={on} outside={outside} /> : <ConnectIt token={token} app={app} on={on} />}
        {lines.length > 0 ? (
          <Step mark={2} done={told} title="Tell it when to use Nouride">
            <p className="text-sm leading-relaxed text-base-content/75">{app.tell}</p>
            <Paste text={lines.join("\n\n")} note="Only what you turned on is in it." onCopied={(ok) => ok && setTold(true)}>
              {lines.map((line) => (
                <p key={line}>{line}</p>
              ))}
            </Paste>
          </Step>
        ) : null}
        {saves ? <SaveSessions token={token} app={saves} mark={calls ? next : <SquareTerminal size={16} aria-hidden="true" />} main={on && !(calls && isWaiting(token))} outside={outside} /> : null}
        {!on ? <Paused mark={calls ? next + Number(saves !== undefined) : <Pause size={16} aria-hidden="true" />} token={token} /> : calls ? <FirstCall mark={next + Number(saves !== undefined)} token={token} /> : null}
      </ol>
    </Card>
  );
}
