/**
 * One connected app on the list: whose it is, with which agents and when it was last used. Pressed, it opens to what it
 * may do and for how long, and to changing that, setting it up again and disconnecting it.
 */

import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { ChevronDown } from "lucide-react";
import type { McpTokenView } from "@nouride/wire";
import { ErrorNote } from "@/commons/components/ui/ui";
import { ago } from "@/commons/lib/format";
import { listed } from "@/commons/lib/listed";
import { cn } from "@/commons/lib/utils";
import { endOf, granted, hasEnded, lasts, mayDo, onlyReads } from "../lib/access";
import { markOf } from "../lib/apps";
import { Mark } from "./Parts";

/** What the row says of its use, and whether it is in use at all. */
function usedWords(token: McpTokenView): { said: string; live: boolean } {
  if (hasEnded(token)) return { said: endOf(token), live: false };
  return token.lastUsedAt === null ? { said: "Not used yet", live: false } : { said: `Used ${ago(token.lastUsedAt)}`, live: true };
}

export function ConnectionRow({
  token,
  person,
  agents,
  admin,
  looks,
  open,
  paused,
  busy,
  error,
  onToggle,
  onAgain,
  onDisconnect,
}: {
  token: McpTokenView;
  /** Who it acts for and the agents it is with, by name. */
  person: string;
  agents: string[];
  /** They are an admin here, whose app may do more. */
  admin: boolean;
  /** They may only look here, and their app only reads. */
  looks: boolean;
  open: boolean;
  /** No app is let in now. */
  paused: boolean;
  /** Something of it is on its way to the daemon. */
  busy: boolean;
  error: unknown;
  onToggle: () => void;
  onAgain: () => void;
  onDisconnect: () => void;
}) {
  const [sure, setSure] = useState(false);
  const name = token.name ?? "New app";
  const { said, live } = usedWords(token);
  const button = "btn btn-outline btn-sm rounded-full border-base-content/30 by-finger:min-h-11";
  return (
    <li data-connection={token.id}>
      <button
        type="button"
        aria-expanded={open}
        className={cn("flex w-full items-center gap-3.5 px-4 py-4 text-left transition-colors sm:px-6", open ? "bg-secondary/10" : "hover:bg-base-content/[0.03]")}
        onClick={() => {
          setSure(false);
          onToggle();
        }}
      >
        <Mark faded={paused} className={cn("self-start", open && "bg-secondary/15")}>{markOf(token)}</Mark>
        <span className="flex min-w-0 flex-1 flex-col gap-x-6 gap-y-1.5 sm:flex-row sm:items-center sm:justify-between">
          <span className="min-w-0 space-y-0.5">
            <span className="block text-[15px] font-bold [overflow-wrap:anywhere]">{name}</span>
            <span className="block text-sm text-base-content/65 [overflow-wrap:anywhere]">
              For {person}, with {listed(agents) || "no agent"}
            </span>
          </span>
          <span className="flex shrink-0 items-center gap-2 text-sm font-medium text-base-content/75">
            <span aria-hidden="true" className={cn("size-2 rounded-full", live && !paused ? "bg-success" : "bg-base-content/40")} />
            {said}
          </span>
        </span>
        <ChevronDown size={18} aria-hidden="true" className={cn("shrink-0 text-base-content/65 transition-transform", open && "rotate-180")} />
      </button>
      {open ? (
        <div className="space-y-4 px-4 pt-3.5 pb-5 sm:pr-6 sm:pl-[5.375rem]">
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-2 text-sm">
            <dt className="text-base-content/65">May do</dt>
            <dd>{looks ? onlyReads(person) : mayDo(granted(token.scopes, admin)) || "Nothing"}</dd>
            <dt className="text-base-content/65">Access lasts</dt>
            <dd>{lasts(token)}</dd>
          </dl>
          {error ? <ErrorNote error={error} /> : null}
          {sure ? (
            <div role="alertdialog" aria-label={`Disconnect ${name}?`} className="space-y-3 rounded-2xl border border-error/25 bg-error/[0.06] p-4 text-sm">
              <p>
                <b className="block">Disconnect {name}?</b>
                It loses access at once. What it saved stays in your memory.
              </p>
              <div className="flex flex-wrap gap-2">
                <button type="button" autoFocus className="btn btn-error btn-sm rounded-full by-finger:min-h-11" disabled={busy} onClick={onDisconnect}>
                  Disconnect
                </button>
                <button type="button" className={button} disabled={busy} onClick={() => setSure(false)}>
                  Keep it
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <Link to="/connected-apps/$id" params={{ id: token.id }} className={button}>
                Change access
              </Link>
              <button type="button" className={button} disabled={busy} onClick={onAgain}>
                Set it up again
              </button>
              <button type="button" className="btn btn-ghost btn-sm rounded-full text-error by-finger:min-h-11" disabled={busy} onClick={() => setSure(true)}>
                Disconnect
              </button>
            </div>
          )}
        </div>
      ) : null}
    </li>
  );
}
