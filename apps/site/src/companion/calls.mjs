// @ts-check
/**
 * Where the cat is, and who sends it from there: at home (the landing page's road, the manual's corner) until the
 * reader clicks it, then out with their pointer, and home again by the one button that says so, or Escape. A click
 * anywhere else never sends it back. Nothing of it is kept: on the next page it is at home.
 *
 * `html[data-cat="out"]` says that it is out, for the styles of what it left.
 *
 * @typedef {import('./drive.mjs').Call} Call
 */

import { wasClicked } from './signs.mjs';
import { oneAtATime } from './turns.mjs';

/** A picture in the browser, or at least asked for. @param {string} address */
const pictureOf = (address) => {
  const picture = new Image();
  picture.src = address;
  return picture.decode().catch(() => {});
};

/**
 * @param {object} asked
 * @param {HTMLElement} asked.root      The element of `components/Mate.astro`.
 * @param {HTMLElement} asked.button    The way back (`components/CatBack.astro`).
 * @param {Call['home']} asked.home     Where its picture stands at home, in the window.
 * @param {string} [asked.chapter]      What it carries on a page without chapters.
 * @param {Element | null} [asked.bar]   What stands fast at the window's top, over the page.
 * @param {(back: boolean) => Promise<import('./turns.mjs').Mate>} [asked.atHome]  What moves it at home, told whether it has just come back.
 */
export function createCalls({ root, button, home, chapter, bar, atHome }) {
  /** @type {Call | null} */
  let call = null;
  /** @type {ReturnType<typeof import('./drive.mjs').drive> | null} */
  let out = null;
  let allowed = false;
  let back = false;
  /** @type {Promise<unknown> | null} */
  let fetched = null;

  const send = oneAtATime(async (/** @type {'out' | 'home'} */ where) => {
    if (where === 'out' && call) return (out = (await import('./drive.mjs')).drive(root, call));
    return /** @type {NonNullable<typeof atHome>} */ (atHome)(back);
  });
  /** What the click will need, fetched when a hand is near. The cat stays where it is until all of it is there. */
  const ready = () =>
    (fetched ??= Promise.all([import('./drive.mjs'), pictureOf(JSON.parse(root.dataset.files ?? '{}').ride)]));
  const settle = () => {
    button.hidden = !call;
    if (call) document.documentElement.dataset.cat = 'out';
    else delete document.documentElement.dataset.cat;
    void send(!allowed ? null : call ? 'out' : atHome ? 'home' : null);
  };
  const end = () => {
    call = null;
    out = null;
    settle();
    back = false;
  };
  const sendBack = () => {
    if (!call) return;
    back = true;
    button.hidden = true;
    if (out) out.back();
    else end();
  };

  button.addEventListener('click', sendBack);
  document.addEventListener('keydown', (event) => {
    // Escape closes what is open first.
    if (event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('dialog[open]')) sendBack();
  });

  return {
    isOut: () => call !== null,
    /** Whether there is a cat at all just now. Told no, it is at home when it is told yes again. @param {boolean} may */
    allow(may) {
      allowed = may;
      if (!may) call = out = null;
      settle();
    },
    ready,
    /** Clicked. @param {import('./spot.mjs').Box} from  Its picture, in the window. @param {MouseEvent} event */
    async call(from, event) {
      wasClicked();
      await ready();
      if (call || !allowed) return;
      call = { from, at: { x: event.clientX, y: event.clientY }, home, chapter, bar, ended: end };
      settle();
    },
  };
}
