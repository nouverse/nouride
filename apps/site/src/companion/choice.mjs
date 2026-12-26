// @ts-check
/**
 * Whether the cat comes along: the reader's one choice, kept in their browser and shared by the landing page's
 * companion and the docs' corner cat, which are one cat. It comes along until it is told not to.
 */

const KEY = 'nouride-cat';
/** Told to the page when the choice changes, so whatever moves the cat hears it. */
export const CHANGED = 'nouride:cat';

/** The choice made on this page, for a browser that keeps nothing (a private window may refuse). @type {boolean | null} */
let here = null;

/** @returns {boolean} */
export function catIsOn() {
  try {
    return localStorage.getItem(KEY) !== 'off' && here !== false;
  } catch {
    return here !== false;
  }
}

/** @param {boolean} on */
export function setCat(on) {
  here = on;
  try {
    if (on) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, 'off');
  } catch {
    // Nothing is kept: the choice holds for this page.
  }
  document.documentElement.dataset.cat = on ? 'on' : 'off';
  document.dispatchEvent(new CustomEvent(CHANGED, { detail: { on } }));
}
