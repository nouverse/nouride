// @ts-check
/**
 * The page the companion stands on, measured: what of it is in the window, which chapter is where, and what is
 * written, drawn or pressed that the cat may not stop on.
 *
 * All of it is in the page's own coordinates, so a box measured before a scroll is still right after one.
 *
 * @typedef {import('./spot.mjs').Box} Box
 */

/** Taken whole: anything to press, and anything drawn. */
const PRESSED = 'a, button, input, label';
const DRAWN = `${PRESSED}, img, svg, pre, figure, canvas, [data-ui]`;
/** What is this near the window counts as in it. */
const NEAR = 40;

/**
 * @param {HTMLElement} page
 * @param {HTMLElement} own  The companion's own element, which is in nobody's way.
 * @param {Element | null} [bar]  What stands fast at the window's top, over the page: the cat keeps under it.
 */
export function createGround(page, own, bar = null) {
  const chapters = [...page.querySelectorAll('[data-role]')].map((el) => /** @type {HTMLElement} */ (el));
  const range = document.createRange();

  /** The page's corner in the window, which turns one's coordinates into the other's. */
  const corner = () => page.getBoundingClientRect();
  /** @param {DOMRect} rect @param {DOMRect} from @returns {Box} */
  const onPage = (rect, from) => ({ x: rect.left - from.left, y: rect.top - from.top, w: rect.width, h: rect.height });

  return {
    corner,

    /** The window as far as the page is seen in it, on the page. @param {DOMRect} from @returns {Box} */
    view(from) {
      const roof = bar ? Math.max(0, bar.getBoundingClientRect().bottom) : 0;
      return { x: Math.max(0, -from.left), y: roof - from.top, w: document.documentElement.clientWidth, h: window.innerHeight - roof };
    },

    /** What can be pressed in the window. @param {DOMRect} from @returns {Box[]} */
    pressedIn: (from) => [...page.querySelectorAll(PRESSED)].filter((el) => !own.contains(el)).map((el) => onPage(el.getBoundingClientRect(), from)).filter((box) => box.w > 0),

    /** Every box in the window it may not stop on: what is written and pressed, and what is drawn unless it may stand before a picture. @param {DOMRect} from @param {boolean} [before] @returns {Box[]} */
    takenIn(from, before = false) {
      const whole = before ? PRESSED : DRAWN;
      /** @type {Box[]} */
      const taken = [];
      /** @param {DOMRect} rect */
      const take = (rect) => {
        if (rect.width && rect.bottom >= -NEAR && rect.top <= window.innerHeight + NEAR) taken.push(onPage(rect, from));
      };
      for (const el of page.querySelectorAll(whole)) if (!own.contains(el)) take(el.getBoundingClientRect());
      // All that is written, whatever it is written in, and line by line: a paragraph is as wide as its column and its
      // words often are not, so the room beside a short line is free.
      const words = document.createTreeWalker(page, NodeFilter.SHOW_TEXT);
      while (words.nextNode()) {
        const text = words.currentNode;
        if (!text.textContent?.trim() || own.contains(text) || text.parentElement?.closest(whole)) continue;
        range.selectNodeContents(text);
        for (const line of range.getClientRects()) take(line);
      }
      return taken;
    },

    /** The name of the chapter at a height of the page. @param {number} y @param {DOMRect} from */
    chapterAt(y, from) {
      const at = chapters.find((el) => {
        const { top, bottom } = el.getBoundingClientRect();
        return y >= top - from.top && y < bottom - from.top;
      });
      return at?.dataset.role;
    },
  };
}
