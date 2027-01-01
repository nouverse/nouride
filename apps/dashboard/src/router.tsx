import { createRouter, type RouterHistory } from "@tanstack/react-router";
import { NotFound, RouteError } from "@/commons/components/layout/RouteError";
import { routeTree } from "./routeTree.gen";

/** The app's router — the one `main.tsx` mounts and the mount test drives, so both have its error and 404 pages. */
export function createAppRouter(history?: RouterHistory) {
  return createRouter({
    routeTree,
    // Matches vite's `base` — the engine serves this app under /dashboard/.
    basepath: "/dashboard",
    defaultErrorComponent: RouteError,
    defaultNotFoundComponent: NotFound,
    // A loader puts on the page what this device keeps of it (`device-copy.ts`), and is waited for at every visit. With
    // the last visit's result kept it is run beside the page, which is then drawn empty until it is done.
    defaultGcTime: 0,
    ...(history ? { history } : {}),
  });
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }

  /** What a route says about itself to the layout around it, set as `staticData` in its route file. */
  interface StaticDataRouteOption {
    /** The page fills the viewport and scrolls inside its own panels, rather than scrolling as a document. */
    ownsViewport?: boolean;
    /** Padded like any page, but held to the window's height: its list scrolls in its own card, the tabs stay put. */
    fillsViewport?: boolean;
    /** The page is the whole window, with no menu, tab bar or floating chat: an artifact full screen, which draws its own way back. */
    fullScreen?: boolean;
  }

  /** What a link says of the visit it makes, kept with it in the browser's history. */
  interface HistoryState {
    /** What it opened stands beside what the page showed already, so the page stays where it is scrolled to. */
    inPlace?: boolean;
    /** Opened from its list, which is the page before it: the way back to the list is Back. */
    fromList?: boolean;
  }
}
