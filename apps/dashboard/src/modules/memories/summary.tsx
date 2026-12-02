/**
 * Memory in one line, above the tabs: is it running, when it last ran and what that did, when it runs next, and does
 * anything wait on a person. The answer to "is this working?" without opening a tab — and when it is not (the pass is
 * off), what to do about it.
 *
 * Each part that has a place is the way to it: what the last pass filed is the Timeline, when the next one runs and
 * whether search by meaning is on are cards of Settings, what waits is Proposals. They were words: "semantic search
 * off" said a thing was off, and where it is turned on was a tab and a scroll to find.
 *
 * Times are the daemon's clock (`[daemon] timezone`), which is when the pass runs, whatever the browser's zone. While a
 * pass runs the line says so and asks again every few seconds: what waits shrinks as it files.
 */

import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { CircleAlert, CircleCheck } from "lucide-react";
import { api } from "@/commons/lib/api";
import type { MemoryTab } from "./index.page";
import { SETTINGS_SECTIONS } from "./sections";

/** One part of the line: its words, and the tab it leads to (and the card of that tab) where it has a place. */
interface Part {
  text: string;
  tab?: MemoryTab;
  section?: string;
}

/**
 * `Thu 23 Oct, 01:05`, on the daemon's clock. Put together from its parts: a whole format joins them as ICU sees fit —
 * "Thu 23 Oct, 01:05" in one engine, "Thu 23 Oct at 01:05" in another.
 */
function when(at: number, timeZone: string): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(at).map((part) => [part.type, part.value]),
  );
  return `${parts.weekday} ${parts.day} ${parts.month}, ${parts.hour}:${parts.minute}`;
}

/** `in 3 h 20 min`, `in 12 min`. */
function fromNow(at: number, now: number): string {
  const minutes = Math.max(1, Math.round((at - now) / 60_000));
  const hours = Math.floor(minutes / 60);
  return hours > 0 ? `in ${hours} h${minutes % 60 ? ` ${minutes % 60} min` : ""}` : `in ${minutes} min`;
}

/** `took 4 min`, `took under a minute`. */
function took(startedAt: number | undefined, finishedAt: number): string | null {
  if (startedAt === undefined) return null;
  const minutes = Math.round((finishedAt - startedAt) / 60_000);
  return minutes < 1 ? "took under a minute" : `took ${minutes} min`;
}

export function MemorySummary({ waiting }: { waiting: number }) {
  const settings = useQuery({ queryKey: ["memory-settings"], queryFn: api.memorySettings });
  const status = useQuery({ queryKey: ["memory-status"], queryFn: api.memoryStatus, refetchInterval: (query) => (query.state.data?.pass?.running ? 5_000 : 30_000) });
  const current = settings.data;
  if (!current) return null;

  const pass = status.data?.pass;
  if (!current.pass) {
    return (
      <div role="status" className="border-warning/30 bg-warning/10 flex items-center gap-2 rounded-2xl border px-4 py-3 text-sm">
        <CircleAlert size={16} className="text-warning shrink-0" />
        <span>
          The nightly pass is off, so nothing new is saved.{" "}
          {/* Where it is turned on, not the name of where: the card of the Settings tab that holds its switch. */}
          <Link to="/memories" search={{ tab: "settings" }} hash={SETTINGS_SECTIONS.pass} className="link">
            Turn it on in Settings.
          </Link>
        </span>
      </div>
    );
  }

  const left = status.data?.waiting ?? 0;
  if (pass?.running) {
    return (
      <div role="status" aria-live="polite" className="border-primary/30 bg-primary/10 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-2xl border px-4 py-3 text-sm">
        <span className="loading loading-spinner loading-xs text-primary shrink-0" aria-hidden="true" />
        <span className="font-medium">The nightly pass is running</span>
        {pass.runningSince ? <span className="text-base-content/65">· since {when(pass.runningSince, pass.timeZone)}</span> : null}
        <span className="text-base-content/65">· {left} conversation(s) left to file</span>
      </div>
    );
  }

  const last = pass?.lastRun;
  const next = pass?.next;
  const parts: Part[] = [
    last
      ? {
          text: `last pass ${when(last.finishedAt, pass!.timeZone)}${took(last.startedAt, last.finishedAt) ? ` (${took(last.startedAt, last.finishedAt)})` : ""}: ${last.filed} filed${last.failed ? `, ${last.failed} failed` : ""}${last.scheduled === false ? ", run by hand" : ""}`,
          // What it filed: the conversations, newest first.
          tab: "timeline",
        }
      : { text: "no pass yet" },
    {
      text: next ? (next.due ? "next pass due now; it waits for the turns running to end" : `next pass ${when(next.at, pass!.timeZone)} (${fromNow(next.at, Date.now())})`) : pass ? `next pass ${pass.at} (${pass.timeZone})` : `next pass ${current.passAt}`,
      tab: "settings",
      section: SETTINGS_SECTIONS.pass,
    },
    ...(left > 0 ? [{ text: `${left} conversation(s) waiting for it` }] : []),
    // On or off, the same way to its card: off is the one a person wants to change.
    { text: current.semantic.enabled ? "semantic search on" : "semantic search off", tab: "settings", section: SETTINGS_SECTIONS.semantic },
    ...(waiting > 0 ? [{ text: `${waiting} in Proposals`, tab: "proposals" as const }] : []),
    ...(status.data?.failed ? [{ text: `${status.data.failed} could not be filed` }] : []),
  ];
  return (
    <div role="status" className="border-base-content/[0.08] bg-base-100/80 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-2xl border px-4 py-3 text-sm">
      <CircleCheck size={16} className="text-success shrink-0" />
      <span className="font-medium">Memory is on</span>
      {parts.map((part) => (
        <span key={part.text} className="text-base-content/65">
          ·{" "}
          {part.tab ? (
            <Link to="/memories" search={{ tab: part.tab }} {...(part.section ? { hash: part.section } : {})} className="link link-hover">
              {part.text}
            </Link>
          ) : (
            part.text
          )}
        </span>
      ))}
    </div>
  );
}
