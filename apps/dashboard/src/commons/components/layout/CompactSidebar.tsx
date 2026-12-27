/**
 * The side menu folded to its icons: from a laptop's width up where a person folded it, and by itself on the pages that
 * need the width the names took (`side-menu-fold.ts`); below it, down to an unfolded phone's, always, and then with no
 * Expand. The same pages as the menu with its names, each its icon over a short name, then Expand and, always under it,
 * More. A phone keeps its tab bar.
 *
 * More is what the menu with its names has at its foot beside the person's name: the look, Reload, Sign out, and Exit
 * inside Nouride Home. As tiles of their own they took the rail's height from the pages, for buttons pressed once a
 * day. Where the rail has no room for every page (`useRailFits`), it keeps the four of every day and More holds the
 * rest over those buttons, each with what waits there. A dot on More then says a page in it has something waiting; a
 * number there would be three pages' counts summed, which is no page's.
 */

import { Link } from "@tanstack/react-router";
import { ChevronLeft, Ellipsis, LogOut, Moon, PanelLeftOpen, RotateCw, Sun, type LucideIcon } from "lucide-react";
import { useRef } from "react";
import { Mascot } from "@/commons/components/brand/Mascot";
import { DAILY, isCurrent, pagesAfterDaily, RailNav, useWaitsAfterDaily } from "@/commons/components/layout/nav";
import { DropdownMenu } from "@/commons/components/ui/DropdownMenu";
import { useRailFits } from "@/commons/hooks/use-rail-fits";
import { HOME_APP_BACK, inHomeApp } from "@/commons/lib/home-app";
import { reloadPage } from "@/commons/lib/reload";
import type { Theme } from "@/commons/lib/theme";
import { cn } from "@/commons/lib/utils";

/** The folded menu's buttons, the same tile as its links. */
const TILE = "flex w-16 flex-col items-center gap-1 rounded-[14px] py-2 text-[10px] font-medium text-base-content/70 transition-colors hover:bg-base-content/[0.05] hover:text-base-content outline-none focus-visible:ring-2 focus-visible:ring-secondary/60";

/** A line of More, a finger's height: a page, or one of the foot's buttons. */
const LINE = "min-h-11 gap-3 rounded-xl text-sm";

type FootButton = { name: string; label: string; icon: LucideIcon; act: () => void; reload?: true } | { name: string; label: string; icon: LucideIcon; href: string };

export function CompactSidebar({
  pathname,
  where,
  onExpand,
  theme,
  toggleTheme,
  signOut,
  reload = reloadPage,
}: {
  pathname: string;
  where: { admin: boolean; onBox: boolean };
  /** Absent where the window has no room for the menu with its names. */
  onExpand?: (() => void) | undefined;
  theme: Theme;
  toggleTheme: () => void;
  /** Absent in a device's session, as in the whole menu (`Sidebar`). */
  signOut?: (() => void) | undefined;
  /** The dashboard loaded again, as in the whole menu. */
  reload?: () => void;
}) {
  const nav = useRef<HTMLElement>(null);
  const pages = pagesAfterDaily(where);
  const whole = useRailFits(nav, DAILY.length + pages.length);
  // The pages More holds: none while the rail has room for them.
  const held = whole ? [] : pages;
  const waits = useWaitsAfterDaily() && !whole;
  // The page you are on is one of More's: More is where you are, as a tile is.
  const inMore = held.some((item) => isCurrent(item, pathname));
  const foot: FootButton[] = [
    { name: theme === "dark" ? "Day" : "Night", label: theme === "dark" ? "Switch to the day look" : "Switch to the night look", icon: theme === "dark" ? Sun : Moon, act: toggleTheme },
    { name: "Reload", label: "Reload the dashboard", icon: RotateCw, act: reload, reload: true },
    ...(signOut ? [{ name: "Sign out", label: "Sign out", icon: LogOut, act: signOut }] : []),
    // Inside Nouride Home, as the whole menu has it: closes the dashboard.
    ...(inHomeApp() ? [{ name: "Exit", label: "Back to Nouride Home", icon: ChevronLeft, href: HOME_APP_BACK }] : []),
  ];
  return (
    <div className="flex h-full w-[5.5rem] flex-col items-center">
      <Link to="/" aria-label="Nouride home" className="mt-4 mb-1 grid size-11 shrink-0 [@media(max-height:26rem)]:hidden place-items-center rounded-[14px] outline-none focus-visible:ring-2 focus-visible:ring-secondary/60">
        <Mascot pose="head" decorative className="w-9" />
      </Link>
      {/* A window as low as a turned phone's keeps its height for the pages: Home is among them. */}
      <div className="hidden h-3 shrink-0 [@media(max-height:26rem)]:block" />
      <RailNav pathname={pathname} where={where} whole={whole} nav={nav} />
      <div className="flex shrink-0 flex-col items-center gap-0.5 pb-3">
        {onExpand ? (
          <button type="button" className={TILE} onClick={onExpand} aria-label="Expand the menu">
            <PanelLeftOpen size={18} aria-hidden="true" />
            <span aria-hidden="true">Expand</span>
          </button>
        ) : null}
        <DropdownMenu
          trigger={
            <>
              <Ellipsis size={18} aria-hidden="true" />
              <span aria-hidden="true">More</span>
              {waits ? <span className="absolute top-1.5 left-1/2 ml-1.5 size-2 rounded-full bg-accent ring-2 ring-base-200" title="Something waits on a page in More" data-more-dot /> : null}
            </>
          }
          triggerClassName={cn(TILE, "relative aria-expanded:bg-secondary/10 aria-expanded:text-secondary", inMore && "font-semibold text-secondary")}
          ariaLabel="More"
          width={236}
          beside
          menuClassName="rounded-[18px] border border-base-content/[0.08] bg-base-100 p-1.5 shadow-soft"
        >
          {(close) => [
            // The pages the rail had no room for, under their name and over a line: with room, More is the buttons alone.
            ...(held.length > 0
              ? [
                  <li key="pages" role="presentation" className="px-2.5 pt-2 pb-1 font-mono text-[11px] font-semibold tracking-wider text-base-content/65 uppercase">
                    Pages
                  </li>,
                  ...held.map((item) => (
                    <li key={item.to}>
                      <Link to={item.to} role="menuitem" aria-current={isCurrent(item, pathname) ? "page" : undefined} className={cn(LINE, isCurrent(item, pathname) && "font-semibold text-secondary")} onClick={close}>
                        <item.icon size={16} aria-hidden="true" />
                        <span className="min-w-0 flex-1 truncate">{item.label}</span>
                        {item.badge ? <item.badge /> : null}
                      </Link>
                    </li>
                  )),
                  <li key="line" role="separator" className="mx-1 my-1.5 h-px bg-base-content/[0.08]" />,
                ]
              : []),
            ...foot.map((one) => (
              <li key={one.name}>
                {"href" in one ? (
                  <a href={one.href} className={LINE} role="menuitem" aria-label={one.label}>
                    <one.icon size={16} aria-hidden="true" />
                    {one.name}
                  </a>
                ) : (
                  <button
                    type="button"
                    className={LINE}
                    role="menuitem"
                    aria-label={one.label}
                    data-reload={one.reload}
                    onClick={() => {
                      close();
                      one.act();
                    }}
                  >
                    <one.icon size={16} aria-hidden="true" />
                    {one.name}
                  </button>
                )}
              </li>
            )),
          ]}
        </DropdownMenu>
      </div>
    </div>
  );
}
