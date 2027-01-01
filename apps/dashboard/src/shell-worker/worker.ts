/**
 * The service worker that keeps the dashboard's shell: `index.html`, `theme-boot.js`, the manifest and its
 * icons, and the build's hashed `assets/*`, answered from a cache in this browser, so a dashboard far from its Nouride
 * draws at once. Measured at a 1000 ms round trip: the first paint came 4.8 s after the address was opened, with the
 * HTTP cache warm, because `index.html` and every script it names were asked about over that link first.
 *
 * Nothing else is kept. The API, the event stream and any other answer go to the network as they did: the worker
 * answers only GET requests for the shell, and leaves every other request alone. A tap on a notification it showed for
 * a page (`notifyThroughWorker` in `commons/lib/shell-worker.ts`) comes to it too, and opens what the notice is about.
 *
 * A build never runs against another build's files, which is what kept a cache out of the dashboard before:
 * - the cache is named by the build (`nouride-shell-<build>`), and a worker keeps only its own;
 * - every opening of a page is answered from the cache and then checked: `index.html` is asked for again, and its build
 *   (`<meta name="nouride-build">`) compared with this worker's. Another build asks the browser to fetch the new
 *   worker, which caches the new build's shell before it takes over and tells the pages (`shell-worker.ts` in
 *   `commons/lib` reloads them, or shows a bar while something is being typed). A build with no worker at all (a
 *   rollback to a release from before it) takes this one out, with its caches, and reloads the pages;
 * - an asset of this build the server no longer has (a 404) means the server moved on before the check above saw it:
 *   openings go to the network from then on, so a reload lands on the new build.
 *
 * Built into `dist/sw.js` by `apps/dashboard/scripts/shell-worker.ts`, which calls `shellWorker(self, BUILD, SHELL)`. Written against
 * the small part of the worker's scope it uses, so the page's types (DOM) and a test's fake can both hold it.
 */

/** What this worker uses of `ServiceWorkerGlobalScope`. */
export interface ShellScope {
  addEventListener(type: "install" | "activate", listener: (event: ShellExtendableEvent) => void): void;
  addEventListener(type: "fetch", listener: (event: ShellFetchEvent) => void): void;
  addEventListener(type: "notificationclick", listener: (event: ShellTapEvent) => void): void;
  readonly caches: CacheStorage;
  readonly clients: {
    claim(): Promise<void>;
    matchAll(options: { type: "window" }): Promise<readonly { postMessage(message: unknown): void; focus(): Promise<unknown> }[]>;
    openWindow(url: string): Promise<unknown>;
  };
  readonly registration: { update(): Promise<unknown>; unregister(): Promise<boolean> };
  readonly location: { readonly origin: string };
  skipWaiting(): Promise<void>;
  fetch(request: Request | string, init?: RequestInit): Promise<Response>;
}

export interface ShellExtendableEvent {
  waitUntil(promise: Promise<unknown>): void;
}

export interface ShellFetchEvent extends ShellExtendableEvent {
  readonly request: Request;
  respondWith(response: Promise<Response>): void;
}

/** A tap on a notification: `data.page` is the address, in the dashboard, of what it was about. */
export interface ShellTapEvent extends ShellExtendableEvent {
  readonly notification: { readonly data?: { page?: string } | null; close(): void };
}

/** What the worker tells the pages it controls: the build now kept, or null when it took itself out. */
export interface BuildMessage {
  type: "nouride-build";
  build: string | null;
}

export const CACHE_PREFIX = "nouride-shell-";
const BASE = "/dashboard/";
const INDEX = `${BASE}index.html`;

/** The build a page of the dashboard was made by, from its `<meta name="nouride-build">`; null when it has none. */
export function buildOf(html: string): string | null {
  return /<meta\s+name="nouride-build"\s+content="([^"]+)"/.exec(html)?.[1] ?? null;
}

export function shellWorker(scope: ShellScope, build: string, shell: readonly string[]): void {
  const cacheName = `${CACHE_PREFIX}${build}`;
  const shellPaths = new Set(shell.map((path) => `${BASE}${path}`));
  /** The server answered with another build, or none, since this worker started: openings go to the network. */
  let moved = false;

  const tell = async (message: BuildMessage) => {
    for (const client of await scope.clients.matchAll({ type: "window" })) client.postMessage(message);
  };

  scope.addEventListener("install", (event) => {
    event.waitUntil(
      (async () => {
        const cache = await scope.caches.open(cacheName);
        // Asked past the HTTP cache: an `index.html` kept there could be the build before.
        const page = await scope.fetch(INDEX, { cache: "no-cache" });
        const html = page.ok ? await page.clone().text() : "";
        // The server moved on again while this worker was on its way: it is not installed, and the browser asks for the
        // worker the server has now at the next opening.
        if (buildOf(html) !== build) throw new Error(`the server answers build ${buildOf(html) ?? "none"}, not ${build}`);
        await cache.put(INDEX, page);
        await cache.addAll([...shellPaths].filter((path) => path !== INDEX));
        await scope.skipWaiting();
      })(),
    );
  });

  scope.addEventListener("activate", (event) => {
    event.waitUntil(
      (async () => {
        for (const name of await scope.caches.keys()) if (name.startsWith(CACHE_PREFIX) && name !== cacheName) await scope.caches.delete(name);
        await scope.clients.claim();
        await tell({ type: "nouride-build", build });
      })(),
    );
  });

  /** `index.html` asked for again, after an opening was answered from the cache. */
  const check = async () => {
    let html: string;
    try {
      const page = await scope.fetch(INDEX, { cache: "no-cache" });
      if (!page.ok) return;
      html = await page.text();
    } catch {
      // Nouride not answering: the kept shell stands, and the page says it is reconnecting.
      return;
    }
    const served = buildOf(html);
    if (served === build) return;
    moved = true;
    if (served) {
      await scope.registration.update();
      return;
    }
    await scope.registration.unregister();
    for (const name of await scope.caches.keys()) if (name.startsWith(CACHE_PREFIX)) await scope.caches.delete(name);
    await tell({ type: "nouride-build", build: null });
  };

  /**
   * Read from this build's cache without opening it: `caches.open` makes a cache that is not there, and a worker already
   * replaced, still answering a request in flight, made its deleted cache again (seen on the e2e VM: two builds' caches
   * after a take-over).
   */
  const kept = async (path: string) => (await scope.caches.has(cacheName)) ? await scope.caches.match(path, { cacheName }) : undefined;

  const opening = async (request: Request): Promise<Response> => {
    if (moved) {
      try {
        return await scope.fetch(request);
      } catch {
        return (await kept(INDEX)) ?? Response.error();
      }
    }
    return (await kept(INDEX)) ?? (await scope.fetch(request));
  };

  const file = async (request: Request, path: string): Promise<Response> => {
    const hit = await kept(path);
    if (hit) return hit;
    const answer = await scope.fetch(request);
    if (answer.ok && path.startsWith(`${BASE}assets/`) && (await scope.caches.has(cacheName))) await (await scope.caches.open(cacheName)).put(path, answer.clone());
    // One of this build's files is gone from the server: it runs another build now (`new-build.ts` reloads the page).
    if (answer.status === 404) {
      moved = true;
      void scope.registration.update().catch(() => undefined);
    }
    return answer;
  };

  scope.addEventListener("notificationclick", (event) => {
    event.notification.close();
    const page = event.notification.data?.page ?? "/";
    event.waitUntil(
      (async () => {
        // The browser lists the tab last in front first. It goes there by its own router: a load would drop what is typed.
        const [tab] = await scope.clients.matchAll({ type: "window" });
        if (!tab) return await scope.clients.openWindow(`${BASE}${page.slice(1)}`);
        await tab.focus();
        tab.postMessage({ type: "nouride-open", page });
      })(),
    );
  });

  scope.addEventListener("fetch", (event) => {
    const { request } = event;
    if (request.method !== "GET") return;
    const url = new URL(request.url);
    if (url.origin !== scope.location.origin || !url.pathname.startsWith(BASE)) return;
    const isFile = (shellPaths.has(url.pathname) && url.pathname !== INDEX) || url.pathname.startsWith(`${BASE}assets/`);
    if (request.mode === "navigate" && !isFile) {
      // An address of the dashboard is its app, whichever page it names: the router reads the rest.
      event.respondWith(opening(request));
      if (!moved) event.waitUntil(check());
      return;
    }
    if (isFile) event.respondWith(file(request, url.pathname));
  });
}
