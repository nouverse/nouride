/**
 * The page's half of the shell's service worker (`src/shell-worker/worker.ts`): registered where a browser can run one,
 * and told by it when a new build is kept.
 *
 * Then the page moves to it by itself while nobody is typing: a reload, once (`new-build.ts`). With something being
 * written, a reload would take it away, so a bar says Nouride was updated and leaves the reload to the person; the
 * next opening is on the new build either way, as the worker keeps only that one.
 *
 * Where no worker can run (plain http on a LAN address, a browser without them) nothing here happens, and the page
 * works as it did before the worker: `index.html` asked for at each opening, and `bundle.ts` comparing versions.
 */

import { reloadForNewBuild, tabStorage } from "./new-build";
import { holdsText, holdsTyped, holdsUnsaved } from "./unsaved";

const BASE = "/dashboard/";
/** How often a tab on screen asks for the worker again: one conditional request, answered 304 until a new build. */
const CHECK_MS = 5 * 60_000;

/** The build this page was made by: the `nouride-build` meta the build writes into `index.html`. None on the dev server. */
export function pageBuild(doc: Pick<Document, "querySelector">): string | null {
  return doc.querySelector('meta[name="nouride-build"]')?.getAttribute("content") ?? null;
}

/**
 * Whether a reload now would take something the person is writing: the field they are in holds text, or one they typed
 * in before does, a chat's composer does (focused or not), or a page says it holds unsaved edits (`unsaved.ts`).
 */
export function typing(doc: Document): boolean {
  if (holdsUnsaved() || holdsText(doc.activeElement) || holdsTyped(doc)) return true;
  return Array.from(doc.querySelectorAll("textarea[data-composer]")).some(holdsText);
}

let waiting = false;
const listeners = new Set<() => void>();

/** Whether the bar is up: a new build is kept and the page was not reloaded into it. */
export const newBuildWaiting = (): boolean => waiting;

export function onNewBuildWaiting(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

function setWaiting(value: boolean) {
  waiting = value;
  for (const listener of listeners) listener();
}

/** The bar taken down: the whole page's state, which the mount harness clears after each test. */
export function forgetNewBuild(): void {
  setWaiting(false);
}

/**
 * What the page does with the worker's word: nothing for its own build; else a reload while nobody types, the bar
 * otherwise, and the bar too when this tab reloaded for a new build a moment ago (`reloadForNewBuild`).
 */
export function onBuildMessage(build: string | null, own: string | null, doc: Document, reload: () => void, storage = tabStorage()): "same" | "reloaded" | "bar" {
  if (build === own) return "same";
  if (!typing(doc) && reloadForNewBuild(storage, reload)) return "reloaded";
  setWaiting(true);
  return "bar";
}

/**
 * A file of the build this tab started with, gone since an upgrade and failing as Vite preloads it: a reload into the
 * new build, once. Not while somebody is writing: a code block in the chat's answer asked for such a file, and the form
 * the chat stood over went with the reload. Left alone, the part that wanted the file does without it, and a page that
 * cannot be drawn says so and reloads (`RouteError`).
 */
export function onFileGone(event: Pick<Event, "preventDefault">, doc: Document, reload: () => void, storage = tabStorage()): void {
  if (!typing(doc) && reloadForNewBuild(storage, reload)) event.preventDefault();
}

/**
 * Asks the browser for the worker again, which installs a new one when the build changed. The worker checks at every
 * opening; a tab left open opens nothing, so it asks when it comes back to the screen and every few minutes on it.
 */
export function watchForNewBuild(registration: Pick<ServiceWorkerRegistration, "update">, doc: Pick<Document, "visibilityState" | "addEventListener">, every: (fn: () => void, ms: number) => unknown = setInterval): void {
  const ask = () => {
    if (doc.visibilityState === "visible") registration.update().catch(() => undefined);
  };
  doc.addEventListener("visibilitychange", ask);
  every(ask, CHECK_MS);
}

/**
 * A notification shown by the worker, for a browser that makes none from a page. Nothing where no worker is registered:
 * the page has said the same in a toast. `page` is where a tap on it leads, an address of the router's.
 */
export async function notifyThroughWorker(title: string, words: { body: string; tag: string }, page: string): Promise<void> {
  const registration = await navigator.serviceWorker?.getRegistration();
  await registration?.showNotification(title, { ...words, data: { page } });
}

/** A tap on one of those, which the worker tells the tab it brings to the front (`worker.ts`). */
export function onNotificationTap(open: (page: string) => void): () => void {
  const listen = (event: MessageEvent<{ type?: string; page?: string }>) => {
    if (event.data?.type === "nouride-open" && event.data.page) open(event.data.page);
  };
  navigator.serviceWorker?.addEventListener("message", listen);
  return () => navigator.serviceWorker?.removeEventListener("message", listen);
}

/** Registers the worker, where the browser has them and the page came from a build. */
export function registerShellWorker(): void {
  if (!("serviceWorker" in navigator) || !window.isSecureContext) return;
  const own = pageBuild(document);
  if (!own) return;
  navigator.serviceWorker.addEventListener("message", (event: MessageEvent<{ type?: string; build?: string | null }>) => {
    if (event.data?.type === "nouride-build") onBuildMessage(event.data.build ?? null, own, document, () => window.location.reload());
  });
  // Refused (storage blocked, a private window in some browsers): the page runs as it does without one.
  const registered = navigator.serviceWorker.register(`${BASE}sw.js`, { scope: BASE });
  registered.then((registration) => watchForNewBuild(registration, document)).catch(() => undefined);
}
