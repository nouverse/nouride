/**
 * The limit of the account a coding-CLI agent answers with now, as a ring in its chat's header beside the model: how
 * full its shortest window is for the agent's model (a longer one where that is used up), lavender, amber from 80 % and red when it is full, with when it
 * starts again. Pressed: that account's windows, and the accounts the agent goes on with when it is full, in order.
 *
 * Asked for in Telegram: a turn refused at a limit was the first a person heard of one. An agent on a model has no ring
 * and is not asked for one: its row of the agents says whether a coding CLI answers it. Neither has a reader who may
 * not see the accounts (403): nothing is drawn, nothing asked again. Read again every minute while the chat is open;
 * what it reads is kept by the daemon, which asks a maker at most every few minutes (`agent-limits.ts`).
 */

import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { AgentCliLimits } from "@nouride/wire";
import { UseLines } from "@/commons/components/models/UseLines";
import { PopoverSheet } from "@/commons/components/ui/PopoverSheet";
import { SheetRow } from "@/commons/components/ui/SheetRow";
import { api } from "@/commons/lib/api";
import { cn } from "@/commons/lib/utils";

const AROUND = 2 * Math.PI * 7.5;

/** Amber from here: also where the ring earns a place in a phone's header, since lavender below it asks nothing. */
const HIGH = 80;
/** The ring's colour by how full: the page's own lavender, amber from `HIGH`, red when full. */
const toneOf = (used: number) => (used >= 100 ? "text-error" : used >= HIGH ? "text-warning" : "text-secondary");
const clock = (at: number) => new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

/** A ring as full as `used`; `big`, the header's, with the share written inside it, the same on a phone and a desk. */
function Ring({ used, big = false }: { used: number; big?: boolean }) {
  const share = Math.min(100, Math.max(0, used));
  const width = big ? 2 : 3;
  return (
    <span className={cn("relative grid shrink-0 place-items-center", big ? "size-8" : "size-[18px]", toneOf(share))} data-ring={Math.round(share)}>
      <svg viewBox="0 0 20 20" className="absolute inset-0 size-full" aria-hidden="true">
        <circle cx="10" cy="10" r="7.5" fill="none" stroke="currentColor" strokeOpacity="0.22" strokeWidth={width} />
        {share > 0 ? <circle cx="10" cy="10" r="7.5" fill="none" stroke="currentColor" strokeWidth={width} strokeLinecap="round" strokeDasharray={`${(AROUND * share) / 100} ${AROUND}`} transform="rotate(-90 10 10)" /> : null}
      </svg>
      {big ? (
        <span className="relative text-[11px] leading-none font-bold tabular-nums" aria-hidden="true" data-ring-share>
          {Math.round(share)}
        </span>
      ) : null}
    </span>
  );
}

/** What the ring says in words, for whoever cannot see it: the share, or full and until when. */
function ringWords(shown: NonNullable<AgentCliLimits["shown"]>): string {
  if (shown.usedPercent >= 100) return shown.resetsAt ? `Full until ${clock(shown.resetsAt)}` : "Full";
  return `${Math.round(shown.usedPercent)}%`;
}

export function LimitRing({
  agentId,
  name,
  buttonClassName,
  onlyHigh = false,
  row,
}: {
  agentId: string;
  name: string;
  buttonClassName: string;
  /** Drawn only from `HIGH`: a phone's header, where its share is in More below it. */
  onlyHigh?: boolean;
  /** A row of a conversation's More on a phone, in place of the ring: called as it is pressed, before its panel opens. */
  row?: () => void;
}) {
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  // Only an agent a coding CLI answers is asked for: the route answers 404 for any other, and asked of every agent it
  // left that 404 in the browser's console on each chat with an agent on a model. A conversation opened by its address
  // names its agent only once it has loaded, and no agent is on a CLI until the agents are read: nothing is asked then.
  const status = useQuery({ queryKey: ["status"], queryFn: api.status });
  const onCli = status.data?.agents.some((agent) => agent.id === agentId && agent.external !== undefined) ?? false;
  const limits = useQuery({
    queryKey: ["cli-limits", agentId],
    queryFn: () => api.agentCliLimits(agentId),
    enabled: onCli,
    retry: false,
    staleTime: 30_000,
    // A reader who may not see accounts is asked once.
    refetchInterval: (query) => (query.state.error ? false : 60_000),
  });
  const data = limits.data;
  // Drawn only once a share is known: a ring that says "not known", or that is still loading, says nothing.
  if (!data?.shown) return null;
  const used = data.shown.usedPercent;
  if (onlyHigh && used < HIGH) return null;
  const words = ringWords(data.shown);
  const others = data.accounts.filter((one) => one.name !== data.account);
  const on = data.accounts.find((one) => one.name === data.account);

  const until = data.shown.resetsAt ? ` · starts again at ${clock(data.shown.resetsAt)}` : "";

  return (
    <>
      {row ? (
        <SheetRow ref={anchor} icon={<Ring used={used} />} title={`${data.cliName} use`} detail={used >= 100 ? words : `${words} used${until}`} opens aria-haspopup="dialog" onClick={() => { row(); setOpen(true); }} data-limit-ring={Math.round(used)} />
      ) : (
      <button
        ref={anchor}
        type="button"
        className={cn(buttonClassName, "px-1.5", open && "bg-secondary/10 text-secondary", !open && used >= 100 && "bg-error/10 text-error", !open && used >= HIGH && used < 100 && "text-warning")}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={`${data.cliName} use: ${words}, on the account ${data.account}`}
        onClick={() => setOpen((was) => !was)}
        data-limit-ring={Math.round(used)}
      >
        <Ring used={used} big />
        {/* Full, when it starts again is what matters, written beside it where there is room; a phone's is in the details. */}
        {used >= 100 && data.shown.resetsAt ? (
          <span className="text-xs font-semibold tabular-nums max-sm:hidden bar-icons:hidden" data-ring-until>
            until {clock(data.shown.resetsAt)}
          </span>
        ) : null}
      </button>
      )}

      <PopoverSheet open={open} onClose={() => setOpen(false)} anchor={anchor} label={`${data.cliName} use`} title={`${data.cliName} use`} width={360}>
        <div className="space-y-4 p-4" data-limit-details>
          <div className="space-y-2">
            <p className="text-base-content/65 text-xs font-semibold max-md:hidden">{data.cliName}, answering now with</p>
            <p className="text-sm">
              <span className="font-semibold">{data.account}</span>
              {data.accounts.length > 1 ? <span className="text-base-content/65"> · {name}'s account now</span> : null}
            </p>
            {on ? <UseLines seen={on} /> : null}
          </div>
          {others.length > 0 ? (
            <div className="space-y-1.5 border-t border-base-content/[0.08] pt-3">
              <p className="text-base-content/65 text-xs font-semibold">When this one is full, {name} goes on with</p>
              <ol className="space-y-1" data-limit-next>
                {others.map((one, index) => (
                  <li key={one.name} className="flex min-h-9 items-center gap-2.5 text-sm">
                    <span className="grid size-5 shrink-0 place-items-center rounded-md bg-base-content/[0.08] text-[11px] font-bold text-base-content/65">{index + 1}</span>
                    <span className="min-w-0 flex-1 truncate">{one.name}</span>
                    <Ring used={one.freeAt ? 100 : one.share} />
                    <span className={cn("text-xs font-semibold", one.freeAt ? "text-error" : one.use ? "text-success" : "text-base-content/65")}>
                      {one.freeAt ? `full, free at ${clock(one.freeAt)}` : one.use ? `${Math.round(one.share)}%, ready` : "not known yet"}
                    </span>
                  </li>
                ))}
              </ol>
            </div>
          ) : null}
          <Link to="/agents/$agentId/brain" params={{ agentId }} className="link link-secondary inline-flex min-h-11 items-center text-sm font-semibold" onClick={() => setOpen(false)}>
            Change its accounts on the Brain tab
          </Link>
        </div>
      </PopoverSheet>
    </>
  );
}
