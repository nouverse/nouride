/**
 * The side menu folded to its icons, from a laptop's width up, on the pages that need the width the names took
 * (`side-menu-fold.ts`): Chats, for its list beside the conversation, and an automation's canvas. Each page keeps its icon
 * and a short name under it, and Expand gives the menu back — a choice kept in this browser for that place, so it opens
 * the way it was left. Every other page keeps the whole menu, and a phone keeps its tab bar.
 */

import { Link } from "@tanstack/react-router";
import { ChevronLeft, LogOut, Moon, PanelLeftOpen, RotateCw, Sun } from "lucide-react";
import { Mascot } from "@/commons/components/brand/Mascot";
import { SidebarNav } from "@/commons/components/layout/nav";
import { HOME_APP_BACK, inHomeApp } from "@/commons/lib/home-app";
import { reloadPage } from "@/commons/lib/reload";
import type { Theme } from "@/commons/lib/theme";

/** The folded menu's buttons, the same tile as its links. */
const TILE = "flex w-16 flex-col items-center gap-1 rounded-[14px] py-2 text-[10px] font-medium text-base-content/70 transition-colors hover:bg-base-content/[0.05] hover:text-base-content outline-none focus-visible:ring-2 focus-visible:ring-secondary/60";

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
  onExpand: () => void;
  theme: Theme;
  toggleTheme: () => void;
  /** Absent in a device's session, as in the whole menu (`Sidebar`). */
  signOut?: (() => void) | undefined;
  /** The dashboard loaded again, as in the whole menu. */
  reload?: () => void;
}) {
  return (
    <div className="flex h-full w-[5.5rem] flex-col items-center">
      <Link to="/" aria-label="Nouride home" className="mt-4 mb-1 grid size-11 shrink-0 place-items-center rounded-[14px] outline-none focus-visible:ring-2 focus-visible:ring-secondary/60">
        <Mascot pose="head" decorative className="w-9" />
      </Link>
      <SidebarNav pathname={pathname} where={where} compact />
      <div className="flex shrink-0 flex-col items-center gap-0.5 pb-3">
        <button type="button" className={TILE} onClick={onExpand} aria-label="Expand the menu">
          <PanelLeftOpen size={18} aria-hidden="true" />
          <span aria-hidden="true">Expand</span>
        </button>
        <button type="button" className={TILE} onClick={toggleTheme} aria-label={theme === "dark" ? "Switch to the day look" : "Switch to the night look"}>
          {theme === "dark" ? <Sun size={18} aria-hidden="true" /> : <Moon size={18} aria-hidden="true" />}
          <span aria-hidden="true">{theme === "dark" ? "Day" : "Night"}</span>
        </button>
        <button type="button" className={TILE} onClick={reload} aria-label="Reload the dashboard" data-reload>
          <RotateCw size={18} aria-hidden="true" />
          <span aria-hidden="true">Reload</span>
        </button>
        {signOut ? (
          <button type="button" className={TILE} onClick={signOut} aria-label="Sign out">
            <LogOut size={18} aria-hidden="true" />
            <span aria-hidden="true">Sign out</span>
          </button>
        ) : null}
        {/* Inside Nouride Home, as the whole menu has it: closes the dashboard. */}
        {inHomeApp() && (
          <a href={HOME_APP_BACK} className={TILE} aria-label="Back to Nouride Home">
            <ChevronLeft size={18} aria-hidden="true" />
            <span aria-hidden="true">Exit</span>
          </a>
        )}
      </div>
    </div>
  );
}
