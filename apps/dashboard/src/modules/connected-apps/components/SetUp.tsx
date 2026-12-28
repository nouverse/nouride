/**
 * Setting an app up, everything to paste in one place: how it is connected, what tells it when to use Nouride, and the
 * wait for its first call. A step's number becomes a tick once what it gives has been copied, or the call came.
 */

import { useState, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check } from "lucide-react";
import type { McpTokenView } from "@nouride/wire";
import { CopyButton } from "@/commons/components/ui/CopyButton";
import { Card, ErrorNote } from "@/commons/components/ui/ui";
import { useAgentPicks } from "@/commons/hooks/use-agent-picks";
import { api } from "@/commons/lib/api";
import { DOCS_URL } from "@/commons/lib/docs";
import { cn } from "@/commons/lib/utils";
import { CONNECTED_APPS } from "../hooks/use-connected-apps";
import { firstQuestion, hasEnded, toTell } from "../lib/access";
import { asTitle, calledIn, type ConnectedApp, type Piece } from "../lib/apps";
import { keepKey, keyOf, masked } from "../lib/keys";
import { LetAppsIn } from "./LetAppsIn";

/** Nothing has called with the key it was given last. */
export const isWaiting = (token: McpTokenView): boolean => token.lastUsedAt === null || token.renewing;

/** Its number beside its title, and what is to be done under the title; under both on a phone. */
function Step({ number, done, title, children }: { number: number; done: boolean; title: ReactNode; children: ReactNode }) {
  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3.5 gap-y-2.5 py-5 first:pt-0 last:pb-0" data-step={number} data-done={done || undefined}>
      <span className={cn("grid size-8 place-items-center rounded-full text-sm font-bold", done ? "bg-success/15 text-success" : "bg-secondary/10 text-secondary")}>
        {done ? <Check size={16} strokeWidth={3} aria-label="Done" /> : number}
      </span>
      {typeof title === "string" ? <h2 className="text-lg">{title}</h2> : title}
      <div className="col-start-2 min-w-0 space-y-3 max-sm:col-span-2 max-sm:col-start-1">{children}</div>
    </li>
  );
}

const BOX = "overflow-hidden rounded-2xl border border-base-content/10 bg-base-200/50";
const small = (main: boolean) => cn("btn btn-sm shrink-0 gap-1.5 rounded-full by-finger:min-h-11", main ? "btn-primary" : "btn-outline border-base-content/30");

/** A text to paste, with what is worth knowing of it and its Copy at its foot. */
function Paste({ children, text, note, main = false, onCopied }: { children: ReactNode; text: string; note: string; main?: boolean; onCopied: (ok: boolean) => void }) {
  return (
    <div className={BOX}>
      <div className="space-y-2.5 px-4 py-3.5 font-mono text-[13px] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{children}</div>
      <div className="flex items-center justify-between gap-3 border-t border-base-content/10 py-2 pr-2 pl-4">
        <span className="text-sm text-base-content/65">{note}</span>
        <CopyButton text={text} className={small(main)} onCopied={onCopied} />
      </div>
    </div>
  );
}

/** `text` with the key in it drawn as `shown`, in a colour of its own. */
function WithKey({ text, value, shown }: { text: string; value: string; shown: string }) {
  const [before, ...after] = text.split(value);
  return (
    <>
      {before}
      {after.map((rest, at) => (
        <span key={at}>
          <span className="text-success">{shown}</span>
          {rest}
        </span>
      ))}
    </>
  );
}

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
function ConnectIt({ token, app, on }: { token: McpTokenView; app: ConnectedApp; on: boolean }) {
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
      <Step number={1} done={!waiting} title="Connect it">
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
    <Step number={1} done={!waiting || parts.every((part) => copied.has(part))} title="Connect it">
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
      {whole ? <p role="status" className="text-sm text-warning">The browser did not copy it. Select it here and copy it yourself.</p> : null}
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
function PointItHere({ token, app, on, outside }: { token: McpTokenView; app: ConnectedApp; on: boolean; outside: string | null }) {
  const [copied, setCopied] = useState(false);
  const waiting = isWaiting(token);
  const name = calledIn(token);
  const site = siteFor(app, outside);
  if (!site) {
    return (
      <Step number={1} done={!waiting} title="Connect it">
        <p role="note" className="rounded-xl bg-warning/15 px-3.5 py-2.5 text-sm leading-relaxed">
          {asTitle(name)} comes in from the internet, and this server has no public address yet. Whoever runs the server can set one.{" "}
          <a className="link" href={`${DOCS_URL}/docs/manual/schedule/#reaching-a-webhook-from-the-internet`} target="_blank" rel="noreferrer">
            How
          </a>
        </p>
      </Step>
    );
  }
  const address = `${site}/mcp`;
  return (
    <Step number={1} done={!waiting || copied} title="Connect it">
      <p className="text-sm leading-relaxed text-base-content/75">{app.signsInFrom ? app.how : "In the app, add Nouride by this address and sign in from there."}</p>
      <Paste text={address} main={on && waiting && !copied} note={`No key to paste: ${name} brings you back here to say yes.`} onCopied={(ok) => ok && setCopied(true)}>
        {address}
      </Paste>
    </Step>
  );
}

/** Its first call, waited for: what lets it in, where all apps are paused, or what to ask it. */
function FirstCall({ number, token, on }: { number: number; token: McpTokenView; on: boolean }) {
  const { pickOf } = useAgentPicks();
  const name = calledIn(token);
  if (!on) {
    const paused = (
      <p className="text-sm">
        <b>All apps are paused</b>, so {name} cannot get in yet.
      </p>
    );
    return (
      <Step number={number} done={false} title={paused}>
        <LetAppsIn className={small(true)} />
      </Step>
    );
  }
  const waiting = isWaiting(token);
  const stands = (
    <p role="status" className="flex items-center gap-2.5 text-sm font-semibold">
      <span aria-hidden="true" className={cn("size-2.5 shrink-0 rounded-full", waiting ? "animate-pulse bg-secondary" : "bg-success")} />
      {waiting ? "Waiting for the first call" : `${asTitle(name)} is connected`}
    </p>
  );
  return (
    <Step number={number} done={!waiting} title={stands}>
      <p className="text-sm text-base-content/75">
        Ask it: <b>“{firstQuestion(token.scopes, pickOf(token.agents[0] ?? "").name)}”</b>
      </p>
    </Step>
  );
}

export function SetUp({ token, app, on, outside }: { token: McpTokenView; app: ConnectedApp; on: boolean; /** This install's site as the internet reaches it. */ outside: string | null }) {
  const [told, setTold] = useState(false);
  const lines = toTell(token.scopes);
  return (
    <Card>
      <ol className="divide-y divide-base-content/[0.08]">
        {token.signsIn ? <PointItHere token={token} app={app} on={on} outside={outside} /> : <ConnectIt token={token} app={app} on={on} />}
        {lines.length > 0 ? (
          <Step number={2} done={told} title="Tell it when to use Nouride">
            <p className="text-sm leading-relaxed text-base-content/75">{app.tell}</p>
            <Paste text={lines.join("\n\n")} note="Only what you turned on is in it." onCopied={(ok) => ok && setTold(true)}>
              {lines.map((line) => (
                <p key={line}>{line}</p>
              ))}
            </Paste>
          </Step>
        ) : null}
        <FirstCall number={lines.length > 0 ? 3 : 2} token={token} on={on} />
      </ol>
    </Card>
  );
}
