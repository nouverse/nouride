/**
 * The pages one menu item holds, as tabs over each of them (0.8.24): Work's four, Memory's three, Agents with an
 * admin's Workspace beside it (the Office is the top of the Agents page), and System's five, which are an admin's:
 * anyone else reaches Logs and Update from Settings, with no bar over them. Drawn by the shell over a section's list
 * pages, never over one mission or one agent, so each page keeps its own address and a link to it still opens it.
 * Helpers shows one of its own beside the list where the window has room, at that one's address: the tabs stay over
 * both, and go with the list where the one that is open stands in its place.
 *
 * Work's first tab carries the count of what waits there, the same one the menu's item carries: on another of Work's
 * tabs the menu says something waits and the tabs did not say where.
 */

import { Link } from "@tanstack/react-router";
import type { ComponentType } from "react";
import { shownCount, useNeedsYou, workWaiting } from "@/commons/hooks/use-needs-you";
import { SEGMENTED_BAR, segmentClass, useSelectedInView } from "@/commons/components/ui/SegmentedTabs";
import { cn } from "@/commons/lib/utils";

interface Tab {
  to: string;
  label: string;
  /** A tab only an admin has: anyone else on the section's other page sees no bar of one tab. */
  adminOnly?: boolean;
  /** Something waiting on its page, drawn after its name, and nothing when nothing is. */
  badge?: ComponentType;
}

/** How many things wait on Work's overview, in the needs-you pink of the menu's own count. */
function WaitingCount() {
  const waiting = workWaiting(useNeedsYou());
  if (waiting === 0) return null;
  return (
    <span data-tab-badge className="badge badge-sm ml-2 border-0 bg-accent/15 px-1.5 font-mono font-semibold text-accent" title={`${waiting} waiting for your answer`}>
      {shownCount(waiting)}
    </span>
  );
}

const SECTIONS: Tab[][] = [
  [
    { to: "/work", label: "Overview", badge: WaitingCount },
    { to: "/automations", label: "Automations" },
    { to: "/missions", label: "Missions" },
    { to: "/jobs", label: "Helpers" },
  ],
  [
    { to: "/memories", label: "Knowledge & Memory" },
    { to: "/people", label: "People" },
    { to: "/groups", label: "Groups" },
  ],
  [
    { to: "/agents", label: "Agents" },
    { to: "/workspace", label: "Workspace", adminOnly: true },
  ],
  [
    { to: "/system", label: "System", adminOnly: true },
    { to: "/files", label: "Files", adminOnly: true },
    { to: "/update", label: "Update", adminOnly: true },
    { to: "/license", label: "License", adminOnly: true },
    { to: "/logs", label: "Logs" },
  ],
];

/** The tabs over `pathname` for this reader, when it is one of a section's list pages and the section has more than it. */
export function sectionTabs(pathname: string, admin = true): Tab[] | null {
  const path = pathname.replace(/\/+$/, "") || "/";
  const tabs = SECTIONS.find((section) => section.some((tab) => tab.to === path))?.filter((tab) => admin || !tab.adminOnly);
  return tabs && tabs.length > 1 ? tabs : null;
}

/** One of a list that its page can show beside the list. */
const BESIDE_LIST = /^(\/jobs)\/[^/]+$/;
/** Not where the page says that what it shows stands alone (`data-alone`), which only the page can know: it is its width. */
const WITH_LIST = "[main:has([data-alone])_&]:hidden";

export function SectionTabs({ pathname, admin, className }: { pathname: string; admin: boolean; className?: string }) {
  const path = (pathname.replace(/\/+$/, "") || "/").replace(BESIDE_LIST, "$1");
  const tabs = sectionTabs(path, admin);
  const bar = useSelectedInView<HTMLDivElement>(path);
  if (!tabs) return null;
  return (
    <div ref={bar} className={cn(SEGMENTED_BAR, "shrink-0 self-start", WITH_LIST, className)}>
      {tabs.map((tab) => (
        <Link key={tab.to} to={tab.to} aria-current={tab.to === path ? "page" : undefined} className={segmentClass(tab.to === path)}>
          <span>{tab.label}</span>
          {tab.badge ? <tab.badge /> : null}
        </Link>
      ))}
    </div>
  );
}
