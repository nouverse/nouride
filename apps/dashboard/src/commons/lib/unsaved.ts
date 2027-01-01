/**
 * Whether the page on screen holds something a person wrote and has not saved. A page says so while it does
 * (`useUnsaved`), and what would take the person to another page by itself asks first (`holdsUnsaved`): the chat that
 * floats over a page opens what an agent made, and must not do that over a form half written.
 *
 * Most forms do not say it, so a field is also known by having been typed in (`holdsTyped`). A mission's brief half
 * written went with the reload an update makes, as its writer had last pressed somewhere else on the page.
 */

import { useEffect } from "react";

let holders = 0;

export function useUnsaved(holds: boolean): void {
  useEffect(() => {
    if (!holds) return undefined;
    holders += 1;
    return () => {
      holders -= 1;
    };
  }, [holds]);
}

export const holdsUnsaved = (): boolean => holders > 0;

/** The fields typed in, each until it is gone from the page with its form. */
const typedIn = new Set<Element>();

/** Remembers each field from its first key, for the whole page: `RootLayout` starts it. */
export function watchTyping(doc: Document): () => void {
  const typed = (event: Event) => {
    for (const field of typedIn) if (!field.isConnected) typedIn.delete(field);
    typedIn.add(event.target as Element);
  };
  doc.addEventListener("input", typed, true);
  return () => doc.removeEventListener("input", typed, true);
}

/** A field a person writes in, holding something. */
export function holdsText(element: Element | null): boolean {
  if (!element) return false;
  // By tag rather than `instanceof`: a field inside a frame has that frame's classes.
  const field = element as Partial<HTMLInputElement> & Element;
  if (element.tagName === "TEXTAREA") return (field.value ?? "").trim() !== "";
  if (element.tagName === "INPUT") return /^(text|search|email|url|tel|password|number|)$/.test(field.type ?? "") && (field.value ?? "").trim() !== "";
  return (element as Partial<HTMLElement>).isContentEditable === true && (element.textContent ?? "").trim() !== "";
}

/**
 * Whether a field that was typed in still stands there with words in it. One saved since counts too: from here the two
 * look the same. Not a search, and not a chat's box, whose words the chat keeps (`chat-box.ts`).
 */
export function holdsTyped(doc: Document): boolean {
  return [...typedIn].some((field) => field.isConnected && field.ownerDocument === doc && holdsText(field) && !field.matches('[type="search"], [data-composer]'));
}
