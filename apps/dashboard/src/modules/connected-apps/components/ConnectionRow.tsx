/**
 * One connected app on the list: whose it is, with which agents and when it was last used. Pressed, it opens to what it
 * may do and for how long, and to changing that, setting it up again and disconnecting it.
 */

import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { ChevronDown } from "lucide-react";
import { ErrorNote } from "@/commons/components/ui/ui";
import { ago } from "@/commons/lib/format";
import { listed } from "@/commons/lib/listed";
import { cn } from "@/commons/lib/utils";
import { endOf, granted, hasEnded, heldBack, lasts, mayDo, savesSessions, type Here } from "../lib/access";
import { markOf } from "../lib/apps";
import type { Connection } from "../lib/connections";
import { Mark } from "./Parts";

/** What the row says of its use, and whether it is in use at all. */
function usedWords(token: Connection): { said: string; live: boolean } {
  if (hasEnded(token)) return { said: endOf(token), live: false };
  if (token.standing === "out" || token.standing === "gone") return { said: "Stopped", live: false };
  // By the app itself, or by a computer that saves its sessions.
  const used = Math.max(token.lastUsedAt ?? 0, token.sessions?.usedAt ?? 0);
  return used === 0 ? { said: "Not used yet", live: false } : { said: `Used ${ago(used)}`, live: true };
}

/** How the saving of its sessions goes, and what there is to press for a computer more. */
function savedWords({ usedAt, savedAt }: NonNullable<Connection["sessions"]>): [said: string, press: string] {
  if (usedAt === null) return ["No computer is set up for it yet.", "Set one up"];
  return [savedAt === null ? "None saved yet." : `Last saved ${ago(savedAt)}.`, "Add a computer"];
}

export function ConnectionRow({
  token,
  person,
  agents,
  here,
  open,
  paused,
  busy,
  error,
  onToggle,
  onAgain,
  onComputer,
  onDisconnect,
}: {
  token: Connection;
  /** Who it acts for and the agents it is with, by name. */
  person: string;
  agents: string[];
  here: Here;
  open: boolean;
  /** No app is let in now. */
  paused: boolean;
  /** Something of it is on its way to the daemon. */
  busy: boolean;
  error: unknown;
  onToggle: () => void;
  onAgain: () => void;
  /** One more computer its sessions are saved from. */
  onComputer: () => void;
  onDisconnect: () => void;
}) {
  const [sure, setSure] = useState(false);
  const name = token.name ?? "New app";
  const { said, live } = usedWords(token);
  const [saved, press] = token.sessions && savesSessions(token) ? savedWords(token.sessions) : [];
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
            <dd>{heldBack(token.standing, person) ?? (mayDo(granted(token.scopes, token.person, here)) || "Nothing")}</dd>
            <dt className="text-base-content/65">Access lasts</dt>
            <dd>{lasts(token)}</dd>
            {saved ? (
              <>
                <dt className="text-base-content/65">Sessions</dt>
                <dd className="flex flex-wrap items-center gap-x-2">
                  {saved}
                  <button type="button" className="link by-finger:min-h-11" disabled={busy} onClick={onComputer}>
                    {press}
                  </button>
                </dd>
              </>
            ) : null}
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
