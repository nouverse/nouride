/**
 * The one tab bar: a segmented control, the shape an agent's page, Memory, Skills and Logs all
 * use. It was four shapes — daisyUI `tabs-box` on two pages, two hand-rolled segmented bars of
 * different sizes on the others — so moving between pages changed what a tab looked like.
 *
 * `segmentClass` is exported for the one bar whose tabs are links (an agent's page, routed), so it
 * draws exactly what this draws.
 */

import { useEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/commons/lib/utils";

/**
 * On a phone, one row that scrolls sideways: wrapped, four tabs left "Background jobs" alone on a second line under a
 * gap, and an agent's nine took three rows (0.8.12). The scrollbar is hidden there — the cut-off tab at the edge says
 * there is more — and each tab is a finger's height. From a tablet's width up it wraps, as it did.
 */
export const SEGMENTED_BAR =
  "inline-flex max-w-full flex-nowrap gap-0.5 overflow-x-auto overscroll-x-contain rounded-2xl border border-base-content/[0.08] bg-base-100 p-1 shadow-xs [scrollbar-width:none] sm:flex-wrap sm:[scrollbar-width:auto]";

export function segmentClass(active: boolean): string {
  return `flex shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-3.5 py-2 font-mono text-xs font-medium transition-all active:scale-95 sm:py-1.5 ${
    active ? "bg-secondary/10 font-semibold text-secondary" : "text-base-content/65 hover:bg-base-200/50 hover:text-base-content"
  }`;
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

/**
 * The same as a page's first choice about its own list, a finger's height on every screen: in the interface's face, set
 * into the page's ground beside a search and a picker as tall, and the picked one a shade over it rather than lavender.
 * On a phone its tabs share the row's width.
 */
const TALL_BAR = "flex max-w-full gap-0.5 overflow-x-auto overscroll-x-contain rounded-2xl border border-base-content/[0.08] bg-base-200/50 p-1 [scrollbar-width:none] max-sm:w-full";
const tallClass = (active: boolean): string =>
  cn(
    "flex min-h-11 shrink-0 items-center justify-center whitespace-nowrap rounded-xl px-4 text-[15px] font-semibold transition-colors max-sm:flex-1 max-sm:px-1.5",
    active ? "bg-base-content/[0.14] text-base-content" : "text-base-content/65 hover:text-base-content",
  );

/**
 * The parts of one page, across its column: each tab an equal share and a finger's height on every screen, tied to the
 * part it shows (`partProps`) and gone through with the arrow keys, as a tab bar's are.
 */
const PARTS_BAR = "flex w-full gap-1 overflow-x-auto overscroll-x-contain rounded-[18px] border border-base-content/[0.08] bg-base-100 p-[5px] [scrollbar-width:none]";
const partClass = (active: boolean): string =>
  cn(
    "flex min-h-11 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-[13px] px-3 text-sm font-semibold transition-colors [&_.badge]:h-5 [&_.badge]:min-w-5 [&_.badge]:text-xs",
    active ? "bg-secondary/15 text-secondary" : "text-base-content/65 hover:text-base-content",
  );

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
 * `fill`: a two-way switch across its column, each tab half of it and a finger's height — the chat list's Chats and
 * Groups — rather than a row of tabs as wide as their words. `tall`: `TALL_BAR`. `parts`: `PARTS_BAR`, by the name its
 * page's parts go by.
 */
export function SegmentedTabs<T extends string>({
  tabs,
  value,
  onChange,
  fill = false,
  tall = false,
  parts,
  label,
}: {
  tabs: readonly Segment<T>[];
  value: T;
  onChange: (next: T) => void;
  fill?: boolean;
  tall?: boolean;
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
    <div ref={bar} role="tablist" aria-label={label} className={parts ? PARTS_BAR : tall ? TALL_BAR : fill ? cn(SEGMENTED_BAR, "flex w-full sm:flex-nowrap") : SEGMENTED_BAR}>
      {tabs.map(({ value: tab, label, icon: Icon, picture, after, title }) => (
        <button
          key={tab}
          type="button"
          role="tab"
          aria-selected={tab === value}
          title={title}
          {...(parts ? partOf(tab) : {})}
          // A picture sits near the tab's own edge, as an avatar does in a chip: the bar keeps its width for the words.
          className={parts ? partClass(tab === value) : tall ? tallClass(tab === value) : fill ? cn(segmentClass(tab === value), "min-h-11 flex-1 justify-center font-sans text-[13px] sm:min-h-9") : cn(segmentClass(tab === value), picture ? "pl-1.5" : undefined)}
          onClick={() => onChange(tab)}
        >
          {Icon ? <Icon size={15} /> : null}
          {picture}
          <span>{label}</span>
          {after}
        </button>
      ))}
    </div>
  );
}

/** A tab's count, the one shape every tab bar uses — coloured only when it means somebody has to do something. */
export function Count({ n, highlight }: { n: number; highlight?: boolean }) {
  return <span className={`badge badge-xs font-mono ${highlight ? "badge-warning" : "badge-ghost"}`}>{n}</span>;
}
