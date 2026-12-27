/**
 * The one tab bar, and its one look: a section's tabs over its pages (Work's Overview, Missions, Helpers), a page's own
 * tabs, a list's filter and a form's switch between two things are all drawn by this. It had grown four looks beside
 * four more drawn by hand, so moving between pages changed what a tab looked like. A bar differs from another in its
 * width alone (`fill`): one that needs more is a reason to change this one, not to draw a second.
 *
 * `SEGMENTED_BAR` and `segmentClass` are exported for the bars whose tabs are links (a section's, an agent's page), so
 * they draw exactly what this draws. `tests/one-tab-bar.test.ts` holds the rest of the dashboard to it.
 */

import { useEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/commons/lib/utils";

/**
 * On a phone, one row that scrolls sideways: wrapped, four tabs left "Background jobs" alone on a second line under a
 * gap, and an agent's nine took three rows. The scrollbar is hidden there — the cut-off tab at the edge says there is
 * more. From a tablet's width up it wraps. As tall there as the search and the pickers it stands beside, with their
 * corners; to a finger a tab is pressed over the bar's whole height.
 */
export const SEGMENTED_BAR =
  "inline-flex max-w-full flex-nowrap gap-0.5 overflow-x-auto overscroll-x-contain rounded-[14px] border border-base-content/[0.08] bg-base-100 p-1 shadow-xs [scrollbar-width:none] sm:flex-wrap sm:[scrollbar-width:auto]";

export function segmentClass(active: boolean): string {
  return cn(
    "relative flex h-7.5 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-[10px] px-3.5 text-sm transition-colors after:absolute after:-inset-y-1 after:inset-x-0 by-finger:h-9",
    active ? "bg-secondary/10 font-semibold text-secondary" : "font-medium text-base-content/65 hover:bg-base-200/50 hover:text-base-content",
  );
}

/**
 * The selected tab scrolled into the bar's view when it is chosen or the page opens on it: on a phone it can sit past
 * the edge. And again as a tab grows: a count that comes in after the bar is drawn pushes the ones after it along.
 */
export function useSelectedInView<T extends HTMLElement>(key: unknown) {
  const bar = useRef<T>(null);
  useEffect(() => {
    const box = bar.current;
    if (!box) return undefined;
    const show = () => {
      const selected = box.querySelector<HTMLElement>('[aria-selected="true"], [aria-current="page"]');
      if (!selected || box.scrollWidth <= box.clientWidth) return;
      const [outer, inner] = [box.getBoundingClientRect(), selected.getBoundingClientRect()];
      box.scrollLeft += inner.left - outer.left - (outer.width - inner.width) / 2;
    };
    show();
    const watch = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(show);
    for (const tab of box.children) watch?.observe(tab);
    return () => watch?.disconnect();
  }, [key]);
  return bar;
}

/** What the element that holds a part is given, by the name its page's bar goes by (`parts`). */
export function partProps(parts: string, tab: string, shown: string): { role: "tabpanel"; id: string; "aria-labelledby": string; hidden: boolean } {
  return { role: "tabpanel", id: `${parts}-${tab}`, "aria-labelledby": `${parts}-tab-${tab}`, hidden: tab !== shown };
}

export interface Segment<T extends string> {
  value: T;
  label: string;
  icon?: LucideIcon;
  /** A small picture before the label, drawing for the eye: the label stays the tab's name. */
  picture?: ReactNode;
  /** A count or a badge after the label. */
  after?: ReactNode;
  title?: string;
}

/**
 * `fill`: across its column, each tab an equal share of it, where the column is narrow (the chat list's Chats and
 * Groups, a phone's) — rather than as wide as its words. One row at any window's width, which scrolls sideways where
 * even that is too narrow, with no scrollbar in it. `parts`: the bar shows one of a page's parts, by the name they
 * go by: each tab is tied to the part it shows (`partProps`) and the arrow keys go through them.
 */
export function SegmentedTabs<T extends string>({
  tabs,
  value,
  onChange,
  fill = false,
  parts,
  label,
}: {
  tabs: readonly Segment<T>[];
  value: T;
  onChange: (next: T) => void;
  fill?: boolean;
  parts?: string;
  label?: string;
}) {
  const bar = useSelectedInView<HTMLDivElement>(value);
  const step = (event: KeyboardEvent<HTMLButtonElement>, by: number) => {
    event.preventDefault();
    const next = (tabs.findIndex((tab) => tab.value === value) + by + tabs.length) % tabs.length;
    onChange(tabs[next]!.value);
    bar.current?.querySelectorAll<HTMLElement>('[role="tab"]')[next]?.focus();
  };
  /** A tab of a page's parts: which part it is, and one stop of the keyboard for the whole bar. */
  const partOf = (tab: T) => ({
    id: `${parts}-tab-${tab}`,
    "aria-controls": `${parts}-${tab}`,
    tabIndex: tab === value ? 0 : -1,
    onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => {
      if (event.key === "ArrowRight") step(event, 1);
      else if (event.key === "ArrowLeft") step(event, -1);
    },
  });
  return (
    <div ref={bar} role="tablist" aria-label={label} className={cn(SEGMENTED_BAR, fill && "flex w-full sm:flex-nowrap sm:[scrollbar-width:none]")}>
      {tabs.map(({ value: tab, label: words, icon: Icon, picture, after, title }) => (
        <button
          key={tab}
          type="button"
          role="tab"
          data-tab={tab}
          aria-selected={tab === value}
          title={title}
          {...(parts ? partOf(tab) : {})}
          // A picture sits near the tab's own edge, as an avatar does in a chip: the bar keeps its width for the words.
          className={cn(segmentClass(tab === value), picture && "pl-1.5", fill && "flex-1 px-2")}
          onClick={() => onChange(tab)}
        >
          {Icon ? <Icon size={15} aria-hidden="true" /> : null}
          {picture}
          <span>{words}</span>
          {after}
        </button>
      ))}
    </div>
  );
}

/** A tab's count, the one shape every tab bar uses — coloured only when it means somebody has to do something. */
export function Count({ n, highlight }: { n: number; highlight?: boolean }) {
  return <span className={`badge badge-xs font-mono ${highlight ? "badge-warning" : "badge-ghost"}`}>{n.toLocaleString("en-US")}</span>;
}
