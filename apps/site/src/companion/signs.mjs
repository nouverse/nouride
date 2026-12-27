// @ts-check
/**
 * How often the cat holds up its sign, "Click me!". A reader who never clicked it sees it a few times in a visit, one who
 * has knows the way: once is enough. A browser that keeps nothing counts for the page.
 */

/** This many in a visit, before the first click and after it. */
const NEW = 3;
const KNOWN = 1;
/** Up for as long as it takes to read, in milliseconds. */
export const SIGN_FOR = 4500;
/** And no two of them nearer than this, in milliseconds. */
const APART = 15_000;

const SHOWN = 'nouride-cat-signs';
const CLICKED = 'nouride-cat-clicked';

let shown = 0;
let clicked = false;
let last = -Infinity;

/** @param {() => string | null} read */
const kept = (read) => {
  try {
    return read();
  } catch {
    return null;
  }
};
/** @param {() => void} write */
const keep = (write) => {
  try {
    write();
  } catch {
    // Nothing is kept: the count is this page's.
  }
};

/** Whether it may hold it up now. @param {number} now */
export function maySign(now) {
  const seen = Math.max(shown, Number(kept(() => sessionStorage.getItem(SHOWN))) || 0);
  const known = clicked || kept(() => localStorage.getItem(CLICKED)) !== null;
  return seen < (known ? KNOWN : NEW) && now - last >= APART;
}

/** It holds it up. @param {number} now */
export function signed(now) {
  last = now;
  shown = Math.max(shown, Number(kept(() => sessionStorage.getItem(SHOWN))) || 0) + 1;
  keep(() => sessionStorage.setItem(SHOWN, String(shown)));
}

/** The reader clicked it. */
export function wasClicked() {
  clicked = true;
  keep(() => localStorage.setItem(CLICKED, '1'));
}
