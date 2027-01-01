/**
 * The shell every signed-in page renders inside: the sidebar from a laptop's width up, and on a phone a tab bar at the
 * foot with More for the rest (0.8.24). The menu itself, and why it is in that order, is `nav.tsx`.
 */

import { Link, Outlet, useMatches, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { ChevronLeft } from "lucide-react";
import type { HealthPayload } from "@nouride/wire";
import { api } from "@/commons/lib/api";
import { homeAppPageBack, inHomeApp } from "@/commons/lib/home-app";
import { ReconnectingBanner, ReconnectingScreen, RestartedToast, RestartPendingBar } from "./Reconnecting";
import { NewBuildBar, UpdatedBanner, useNewBuildWaiting } from "./UpdatedBanner";
import { ImageMovedBanner } from "./ImageMovedBanner";
import { ProOffBar } from "./ProOffBar";
import { bundleVersion, staleBundle } from "@/commons/lib/bundle";
import { accountIn } from "@/commons/lib/last-session";
import { chromelessPath, isAdmin, offersSignOut, useGate } from "@/commons/lib/session";
import { useTheme } from "@/commons/lib/theme";
import { useSignOut } from "@/commons/components/layout/sign-out";
import { isPairedBox } from "@/commons/lib/api.appliance";
import { HELD_BOTTOM, PAGE_BOTTOM } from "@/commons/components/ui/ScrollCard";
import { Sheet } from "@/commons/components/ui/Sheet";
import { Sidebar, SidebarBrand } from "@/commons/components/layout/Sidebar";
import { useLaptop, useRail } from "@/commons/hooks/use-wide";
import { useHead } from "@/commons/hooks/use-head";
import { useTopOnChange } from "@/commons/hooks/use-top-on-change";
import { TAB_BAR_SPACE, TabBar } from "@/commons/components/layout/TabBar";
import { CompactSidebar } from "@/commons/components/layout/CompactSidebar";
import { FloatingChat } from "@/commons/components/floating-chat/FloatingChat";
import { chatOpen, onChats } from "@/commons/lib/chat-place";
import { useMenuFold } from "@/commons/lib/side-menu-fold";
import { useViewFull } from "@/commons/lib/view-full";
import { SectionTabs } from "@/commons/components/layout/SectionTabs";
import { SettingsBack } from "@/commons/components/layout/SettingsBack";
import { Mascot } from "@/commons/components/brand/Mascot";
import { shownCount, useNeedsYou } from "@/commons/hooks/use-needs-you";
import { useMissionNotices } from "@/commons/hooks/use-mission-notices";
import { useCopiesOnChats, useCopyShown } from "@/commons/hooks/use-from-device";
import { watchTyping } from "@/commons/lib/unsaved";
import { cn } from "@/commons/lib/utils";

/** The browser tab says how many things wait for you, so a tab in the background still tells you. */
function useTitle(total: number) {
  useEffect(() => {
    document.title = total > 0 ? `(${shownCount(total)}) Nouride` : "Nouride";
  }, [total]);
}

/**
 * What sits over a page: its section's tabs, or the way back to Settings. Over a page that owns the window too (Logs,
 * one of System's), which is why it takes the margins such a page has none of.
 */
function PageTop({ pathname, admin, className }: { pathname: string; admin: boolean; className?: string }) {
  return (
    <>
      <SectionTabs pathname={pathname} admin={admin} {...(className ? { className } : {})} />
      <SettingsBack pathname={pathname} admin={admin} {...(className ? { className } : {})} />
    </>
  );
}

/**
 * What scrolls a page, below the header's place: the header first in it, so a scroll down takes the header up with the
 * page, then the page itself (`<main>`), which holds the page alone.
 *
 * Positioned (`relative`), so what a page places absolutely with nothing positioned around it (a `sr-only` word is
 * one) is placed in here and scrolls with the page. Placed against the document instead, such a word below the
 * window's foot made the document itself taller than the window: the wheel at a page's end scrolled the whole shell
 * up and left a blank band under it (a mission's page, its checklist's words for a screen reader).
 */
const SCROLLS = "relative min-h-0 flex-1 overflow-x-hidden overflow-y-auto";

/**
 * Back, inside Nouride Home (`home-app.ts`), in a signed-in page's header on a phone: a page back, as the phone's own
 * Back is, which asks about leaving only at the first page. Leaving at once is the menu's "Back to Nouride Home". The
 * pages that have no header (the sign-in, the setup, the welcome, a login coming back) draw their own way out, inside
 * their content: `HomeAppLeave`.
 */
function HomeAppBack({ className }: { className: string }) {
  return (
    <a href={homeAppPageBack()} className={cn("btn btn-ghost btn-square size-11 text-secondary active:scale-90 transition-transform", className)} aria-label="Back">
      <ChevronLeft size={22} />
    </a>
  );
}

export function RootLayout() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const search = useRouterState({ select: (s) => s.location.searchStr });
  // The page actually drawn: the location moves at once on a navigation, the matched page only once its route is in.
  const drawnPath = useRouterState({ select: (s) => s.resolvedLocation?.pathname ?? s.location.pathname });
  /** Where a gate redirect went, until that page is the one drawn (see the spinner below). */
  const redirectedTo = useRef<string | null>(null);
  /**
   * Pages that own the viewport rather than growing past it.
   *
   * Everything else scrolls as a document, which is right for a page you read top to bottom. It is
   * wrong for a page whose whole content is a long list: the header, the tabs and the filters scroll
   * away with it, so filtering means scrolling back up to reach the control. Chat, Logs and
   * Secrets keep their chrome fixed and scroll inside their own panels, and the LLM Gateway's frame
   * scrolls itself.
   *
   * Each route says so itself (`staticData`), rather than this matching the address: `includes("/chat")`
   * was also true of `/agents/chatbot/settings`, so every page of an agent called `chatbot`, `logs-bot`
   * or `secrets` lost its scrolling and its padding, with its Save buttons below the fold out of reach.
   */
  const ownsViewport = useMatches({ select: (matches) => matches.some((match) => match.staticData.ownsViewport === true) });
  /**
   * A page whose list scrolls inside its own card (`fillsViewport`): padded and centred like any page, but held to the
   * window's height, so the header and the tabs stay put and only the list moves. The page's root is
   * `FILL_PAGE` and its list a `ScrollArea`; the area still scrolls past the card's minimum height, so a short
   * screen, or a form open above the list, loses nothing. From a laptop's width up: on a phone such a page scrolls as a
   * document, as every other does.
   */
  const fillsViewport = useMatches({ select: (matches) => matches.some((match) => match.staticData.fillsViewport === true) });
  /** A page that is the whole window (`fullScreen`): signed in, with nothing of the shell around it. */
  const fullScreen = useMatches({ select: (matches) => matches.some((match) => match.staticData.fullScreen === true) });
  const gate = useGate(pathname, search);
  const navigate = useNavigate();
  const [theme, toggleTheme] = useTheme();
  /** More, on a phone: the menu's other pages, as a sheet that slides up over the page. */
  const [moreOpen, setMoreOpen] = useState(false);
  const laptop = useLaptop();
  /** The menu stands beside the page: whole from a laptop's width up, its icons alone below it. A phone has the tab bar. */
  const rail = useRail();
  /** What scrolls the page, and the header in it, read for whether the header is up as it scrolls (`useHead`). */
  const [scroller, setScroller] = useState<HTMLElement | null>(null);
  const headerRef = useRef<HTMLElement>(null);
  const headShown = useHead(scroller, headerRef, { active: !rail, page: pathname });
  // The page drawn and its tab, where its address names one: what else an address holds (a search, a row opened) is
  // the same place.
  const drawnTab = useRouterState({ select: (s) => String(((s.resolvedLocation ?? s.location).search as { tab?: unknown }).tab ?? "") });
  // The history's own name for the visit drawn: a page gone back to is shown where it was left, one opened new from its top.
  const drawnVisit = useRouterState({ select: (s) => (s.resolvedLocation ?? s.location).state.__TSR_key ?? "" });
  const inPlace = useRouterState({ select: (s) => (s.resolvedLocation ?? s.location).state.inPlace === true });
  useTopOnChange(scroller, `${drawnPath}?${drawnTab}`, drawnVisit, inPlace);
  // The menu folded to its icons or not: as this browser keeps it, and by itself on Chats and an automation's canvas.
  const menu = useMenuFold(pathname);
  // A file full screen on the preview page (`view-full.ts`): the menu folded, the page's margins given to the file.
  const view = useViewFull();
  const viewFull = laptop && pathname === "/view" && view.full;
  const { total } = useNeedsYou();
  useTitle(total);
  // A mission that ends or needs the reader is said on any page (`use-mission-notices.ts`).
  useMissionNotices();
  useEffect(() => watchTyping(document), []);
  // Whether this is a paired Box decides whether My Box exists (see `NavItem.boxOnly`). Stale for a
  // minute is fine: it changes only with the binary or a flash.
  const health = useQuery({ queryKey: ["health"], queryFn: api.health, staleTime: 60_000 });
  const onBox = isPairedBox(health.data);
  useCopiesOnChats(onChats(pathname));

  useEffect(() => {
    // `href`, not `to`: the login form's address carries the page it goes on to (`?next=`).
    if (!gate.redirectTo) return;
    redirectedTo.current = new URL(gate.redirectTo, "http://dashboard.invalid").pathname;
    void navigate({ href: gate.redirectTo });
  }, [gate.redirectTo, navigate]);

  useEffect(() => {
    if (redirectedTo.current !== null && drawnPath === redirectedTo.current) redirectedTo.current = null;
  }, [drawnPath]);

  useEffect(() => setMoreOpen(false), [pathname]);

  const { signOut: askSignOut, dialog: signOutDialog } = useSignOut();
  // No Sign out in a session a device's token made: Nouride Home on the machine Nouride runs on signs itself in, so
  // signing out there only flashed the sign-in page before the app traded its token again. Told from the session, not
  // the browser: a browser on the same phone, signed in with a password, keeps its Sign out.
  const signOut = offersSignOut(gate.principal) ? askSignOut : undefined;

  // Also while a redirect is on its way, until the page it goes to is the one drawn: the page asked for was drawn first,
  // and then again while the next page's route came in, so an unfinished install opened at Overview showed Overview,
  // then the setup wizard (Nouride Home, 2026-11-07).
  const arriving = redirectedTo.current !== null && drawnPath !== redirectedTo.current;
  if (gate.loading || gate.redirectTo || arriving) {
    return (
      // The cat on its way, where a spinner stood alone: which page comes next (the dashboard, the sign-in, the
      // setup) is not known yet, so no page's shape can be drawn. Its box is sized, and nothing moves when it arrives.
      <div className="bg-base-200/60 flex min-h-dvh flex-col items-center justify-center gap-2" aria-busy="true" aria-label="loading">
        <Mascot pose="speeding" decorative className="w-32" />
        <span className="loading loading-dots loading-md text-primary opacity-60" />
      </div>
    );
  }

  // Nobody known yet and the daemon not answering — a first load during a boot. Not the login form: nobody signed out.
  if (gate.offline && !gate.principal) return <ReconnectingScreen />;

  const chromeless = chromelessPath(pathname);

  if (chromeless || fullScreen) return <BarePage offline={gate.offline} whole={fullScreen} />;

  const where = { admin: isAdmin(gate.principal), onBox };
  // Drawn anew for another person: what a page holds of its own (a turn being written, a question open over it) is the
  // last one's, and is in no cache that could be emptied of it.
  const person = gate.principal ? accountIn(gate.principal) : "";
  const page = <Outlet key={person} />;
  // On a phone a conversation is the whole screen (`chat-place.ts`).
  const chats = onChats(pathname);
  const compact = !laptop || menu.folded || viewFull;
  // Expand, pressed on a file full screen, asks for the menu: it leaves full screen too, which is the menu folded.
  const expandMenu = () => {
    if (viewFull) view.choose(false);
    menu.expand();
  };
  const phoneChat = chatOpen(pathname, search);

  /**
   * A phone's header: the name, and Back inside Nouride Home's app; the rest is the tab bar's. It is the
   * first thing in what scrolls (`SCROLLS`), before the page's `<main>`, held at the top: a scroll down puts it up and
   * gives the page the screen, the first scroll up brings it back (`useHead`). A row a page keeps in reach
   * (`StickyBar`) stops under it.
   */
  const phoneHeader = (
    <header
      ref={headerRef}
      inert={!headShown}
      className={cn(
        "bg-app-bar sticky top-0 z-30 flex h-[calc(3.25rem+env(safe-area-inset-top))] shrink-0 items-center gap-2 px-3 pt-[env(safe-area-inset-top)] transition-[translate] duration-200 ease-out rail:hidden",
        !headShown && "-translate-y-full",
        phoneChat && "max-md:hidden",
      )}
    >
      {inHomeApp() && <HomeAppBack className="-mr-1" />}
      <Link to="/" className="flex min-h-11 items-center gap-2">
        <Mascot pose="head" decorative className="w-7" />
        <span className="font-display text-base font-medium tracking-tight">Nouride</span>
      </Link>
    </header>
  );
  const sidebar = (
    <Sidebar
      pathname={pathname}
      where={where}
      principal={gate.principal}
      theme={theme}
      toggleTheme={toggleTheme}
      signOut={signOut}
      inSheet={!laptop}
      {...(laptop ? { onFold: menu.fold } : {})}
    />
  );

  return (
    /* The page's edges kept clear of a phone's notch, side and top, with `viewport-fit=cover` in index.html: on a
       desktop each inset is 0. The bottom is each page's own (`PAGE_BOTTOM`), past the tab bar that floats there. */
    <div className="bg-app flex h-dvh flex-col overflow-hidden pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] text-base-content selection:bg-secondary/20">
      {/* Beside the menu, not in it: folded, the menu that holds Sign out on a phone is not drawn on a laptop. */}
      {signOutDialog}
      {/* The sidebar, drawn once: fixed beside the page from an unfolded phone's width up, and below it More, a sheet as every
          sheet is (`Sheet`): its head Nouride's name and a close, a swipe down on it puts it away. */}
      {rail ? (
        <div className="fixed inset-y-0 left-0 z-30 flex border-r border-base-content/[0.06] bg-base-200">
          {compact ? <CompactSidebar pathname={pathname} where={where} onExpand={laptop ? expandMenu : undefined} theme={theme} toggleTheme={toggleTheme} signOut={signOut} /> : sidebar}
        </div>
      ) : (
        // Room at its foot for the tab bar, which stays over it while it is open (`TabBar`).
        <Sheet open={moreOpen} onClose={() => setMoreOpen(false)} label="Menu" title={<SidebarBrand />} closeLabel="Close menu" className={TAB_BAR_SPACE}>
          {sidebar}
        </Sheet>
      )}

      <div className={cn("flex h-full min-h-0 flex-1 flex-col overflow-hidden", compact ? "rail:pl-[5.5rem]" : "rail:pl-64")}>
        <ReconnectingBanner offline={gate.offline} />
        <RestartPendingBar />
        <RestartedToast />
        <VersionBars health={health.data} offline={gate.offline} admin={where.admin} />
        {gate.principal?.proOff && pathname !== "/license" && <ProOffBar why={gate.principal.proOff} />}

        {/* A page fades in as it is drawn (`*:animate-fade`): its root is a new element when the page changes, and the
            same one, not moved, while it stays. */}
        {ownsViewport ? (
          /* Above the tab bar on a phone: a chat's composer sits on the page's foot. Nothing scrolls the page here, so the
             header stays above it. */
          <>
            {phoneHeader}
            <main className={cn("flex min-h-0 flex-1 flex-col overflow-hidden *:animate-fade", !phoneChat && TAB_BAR_SPACE)}>
              <PageTop pathname={pathname} admin={where.admin} className="mx-4 mt-2 sm:mx-6 lg:mx-8 lg:mt-4" />
              {page}
            </main>
          </>
        ) : fillsViewport ? (
          /* Never sideways: a tooltip waiting unseen at the edge of a phone's screen made the page pan by a few pixels under
             a finger (a mission's turn chips). What is wider than the page is that element's to wrap or scroll. */
          <div ref={setScroller} className={SCROLLS}>
            {phoneHeader}
            {/* Held to the window from a laptop's width up; on a phone it scrolls as a document, as the page beside it
                does — a list scrolling inside a card inside a scrolling page, under a header, is a sliver there. */}
            <main className={`mx-auto flex w-full max-w-6xl flex-col gap-4 px-4 pt-2 sm:px-6 sm:pt-4 lg:h-full lg:p-8 ${HELD_BOTTOM} *:animate-fade lg:data-full:max-w-none lg:data-full:p-0`} data-full={viewFull ? "" : undefined}>
              <PageTop pathname={pathname} admin={where.admin} />
              {page}
            </main>
          </div>
        ) : (
          <div ref={setScroller} className={SCROLLS}>
            {phoneHeader}
            <main className={`mx-auto w-full max-w-6xl space-y-6 px-4 pt-2 sm:px-6 sm:pt-4 lg:p-8 ${PAGE_BOTTOM} *:animate-fade`}>
              <PageTop pathname={pathname} admin={where.admin} />
              {page}
            </main>
          </div>
        )}
      </div>

      <TabBar pathname={pathname} more={moreOpen} onMore={() => setMoreOpen((open) => !open)} onTab={() => setMoreOpen(false)} phoneChat={phoneChat} />
      {/* A chat over every page but the one that is the chat: there the conversation is the page, and its box is at the foot. */}
      {!chats && <FloatingChat key={person} pathname={pathname} />}
    </div>
  );
}

/** What is to be done about the version that runs, as the daemon says it now: this device may have kept the last one's. */
function VersionBars({ health, offline, admin }: { health: HealthPayload | undefined; offline: boolean; admin: boolean }) {
  const running = useCopyShown([["health"]]) ? undefined : health;
  const newBuild = useNewBuildWaiting();
  return (
    <>
      {newBuild ? <NewBuildBar /> : !offline && running && staleBundle(bundleVersion(), running.version) && <UpdatedBanner running={running.version} />}
      {/* For whoever can change how the server runs: the image's new name is theirs to switch to. */}
      {admin && running?.imageMovedTo && <ImageMovedBanner to={running.imageMovedTo} />}
    </>
  );
}

/**
 * A page with nothing of the shell around it. The sign-in and setup pages scroll as documents; each draws its own way
 * back to Nouride Home inside its content (`HomeAppLeave`). One that is the whole window (`whole`, an artifact full
 * screen) is held to it, and draws its own way back to the chat it came from.
 */
function BarePage({ offline, whole }: { offline: boolean; whole: boolean }) {
  const newBuild = useNewBuildWaiting();
  return (
    <div className={cn("text-base-content selection:bg-primary/20", whole ? "bg-base-100 h-dvh overflow-hidden" : "bg-base-200/50 min-h-dvh *:animate-fade")}>
      <ReconnectingBanner offline={offline} />
      {newBuild && !whole && <NewBuildBar />}
      <Outlet />
    </div>
  );
}
