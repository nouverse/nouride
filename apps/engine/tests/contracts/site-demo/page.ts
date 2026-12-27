/**
 * A page of the manual with one of its demos on it, for that demo's test: a DOM of its own, and what the site gives the
 * demo there (its words, and what it was handed at build time).
 *
 * The engine's tests know no DOM names, so what they touch of an element is `El`.
 */

import { createRequire } from "node:module";
import { join } from "node:path";
import { borrowedGlobals } from "../../../../dashboard/tests/borrowed-globals.ts";

export const ROOT = join(import.meta.dir, "../../../../..");
export const SITE = join(ROOT, "apps/site");
export type Locale = "en" | "id";

export interface El {
  textContent: string;
  innerHTML: string;
  hidden: boolean;
  checked: boolean;
  value: string;
  scrollTop: number;
  dataset: Record<string, string>;
  click: () => void;
  getAttribute: (name: string) => string | null;
  setAttribute: (name: string, value: string) => void;
  addEventListener: (what: string, hear: () => void) => void;
  dispatchEvent: (event: object) => boolean;
  querySelector: (found: string) => El | null;
  querySelectorAll: (found: string) => Iterable<El>;
}

interface Dom {
  document: El & { body: El; activeElement: El | null };
  Event: new (what: string, how: object) => object;
  MutationObserver: new (hear: () => void) => { observe: (el: El, how: object) => void };
}

const NEEDED = ["window", "document", "navigator", "Element", "HTMLElement", "MutationObserver", "CustomEvent"];
const globals = borrowedGlobals();
/** For the file's `afterEach`: the globals a demo reads, given back. */
export const leavePage = (): void => globals.giveBack();

/** A module of the site. It is plain JavaScript, so its shape is said by the test that reads it. */
export const site = async <T>(file: string): Promise<T> => (await import(join(SITE, "src", file))) as T;

/** A demo's words with the frame's, as its page hands them over. */
export async function wordsOf<T>(name: string, locale: Locale): Promise<T> {
  const [own, frame] = await Promise.all([site<Record<Locale, object>>(`i18n/demos/${name}.mjs`), site<Record<Locale, object>>("i18n/demos/frame.mjs")]);
  return { ...own[locale], ...frame[locale] } as T;
}

export interface Page {
  window: Dom;
  root: El;
  find: (found: string) => El;
  all: (found: string) => El[];
  /** The buttons of a part, by what is written on them. */
  buttons: (found: string) => string[];
  cheers: () => number;
  /** A field changed by hand: what it is now, and the browser saying so. */
  set: (el: El, how: Partial<El>, what?: "change" | "input" | "focusout") => void;
}

/** `body` is what the demo's component draws, as far as its script touches it; `beside`, what else of the page it does. */
export async function openPage(name: string, body: string, given: { words: object; own?: object; beside?: string }): Promise<Page> {
  const dom = (await import(createRequire(join(ROOT, "apps/dashboard/package.json")).resolve("happy-dom"))) as { Window: new (options: object) => Dom & Record<string, unknown> };
  const window = new dom.Window({ url: "https://nouride.com/en/docs/" });
  const { document } = window;
  document.body.innerHTML = `<section data-demo="${name}">${body}<p data-live></p></section>${given.beside ?? ""}`;
  const root = document.querySelector("section")!;
  Object.assign(root.dataset, { words: JSON.stringify(given.words), ...(given.own ? { own: JSON.stringify(given.own) } : {}) });
  globals.borrow({ ...Object.fromEntries(NEEDED.map((key) => [key, window[key]])), window, document });
  let cheers = 0;
  document.addEventListener("nouride:cheer", () => cheers++);
  const all = (found: string) => [...root.querySelectorAll(found)];
  return {
    window,
    root,
    find: (found) => root.querySelector(found)!,
    all,
    buttons: (found) => all(`${found} button`).map((button) => button.textContent),
    cheers: () => cheers,
    set(el, how, what = "change") {
      Object.assign(el, how);
      el.dispatchEvent(new window.Event(what, { bubbles: true }));
    },
  };
}
