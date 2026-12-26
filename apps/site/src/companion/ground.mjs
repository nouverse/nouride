// @ts-check
/**
 * The page the companion stands on, measured: what of it is in the window, which chapter is where, the chapters' large
 * pictures of the cat, and what is written, drawn or pressed that it may not stop on.
 *
 * All of it is in the page's own coordinates, so a box measured before a scroll is still right after one.
 *
 * @typedef {import('./spot.mjs').Box} Box
 * @typedef {{ el: HTMLElement, box: Box, shown: number }} Place  A chapter's picture of the cat: where the cat is in it, and how much of that is in the window.
 */

/** Taken whole: anything to press and anything drawn. */
const DRAWN = 'a, button, input, label, img, svg, pre, figure, canvas, [data-ui]';
/** What is this near the window counts as in it. */
const NEAR = 40;

/** How much of a span is inside another, from 0 to 1. @param {number} at @param {number} length @param {number} from @param {number} room */
const inside = (at, length, from, room) => Math.max(0, Math.min(at + length, from + room) - Math.max(at, from)) / length;

/**
 * @param {HTMLElement} page
 * @param {HTMLElement} own  The companion's own element, which is in nobody's way.
 */
export function createGround(page, own) {
  const places = [...page.querySelectorAll('[data-place]')].map((el) => /** @type {HTMLElement} */ (el));
  const chapters = [...page.querySelectorAll('[data-role]')].map((el) => /** @type {HTMLElement} */ (el));
  const range = document.createRange();

  /** The page's corner in the window, which turns one's coordinates into the other's. */
  const corner = () => page.getBoundingClientRect();
  /** @param {DOMRect} rect @param {DOMRect} from @returns {Box} */
  const onPage = (rect, from) => ({ x: rect.left - from.left, y: rect.top - from.top, w: rect.width, h: rect.height });

  return {
    corner,

    /** The window, on the page. @param {DOMRect} from @returns {Box} */
    view: (from) => ({ x: Math.max(0, -from.left), y: -from.top, w: document.documentElement.clientWidth, h: window.innerHeight }),

    /** The chapter's picture with most of itself in the window, if that is enough of one. @param {DOMRect} from @param {Box} view @param {number} least @returns {Place | null} */
    placeIn(from, view, least) {
      /** @type {Place | null} */
      let best = null;
      for (const el of places) {
        const drawn = onPage(el.getBoundingClientRect(), from);
        if (!drawn.w || !drawn.h) continue;
        // `data-cat` says which part of the picture is the cat, in parts of its width and height.
        const [x = 0, y = 0, w = 1, h = 1] = (el.dataset.cat ?? '').split(' ').filter(Boolean).map(Number);
        const box = { x: drawn.x + drawn.w * x, y: drawn.y + drawn.h * y, w: drawn.w * w, h: drawn.h * h };
        const shown = inside(box.x, box.w, view.x, view.w) * inside(box.y, box.h, view.y, view.h);
        if (shown >= least && shown > (best?.shown ?? 0)) best = { el, box, shown };
      }
      return best;
    },

    /** Every box in the window it may not stop on. A picture whose cat is out is empty ground. @param {DOMRect} from @returns {Box[]} */
    takenIn(from) {
      /** @type {Box[]} */
      const taken = [];
      /** @param {DOMRect} rect */
      const take = (rect) => {
        if (rect.width && rect.bottom >= -NEAR && rect.top <= window.innerHeight + NEAR) taken.push(onPage(rect, from));
      };
      for (const el of page.querySelectorAll(DRAWN)) if (!own.contains(el) && !el.closest('.is-away')) take(el.getBoundingClientRect());
      // All that is written, whatever it is written in, and line by line: a paragraph is as wide as its column and its
      // words often are not, so the room beside a short line is free.
      const words = document.createTreeWalker(page, NodeFilter.SHOW_TEXT);
      while (words.nextNode()) {
        const text = words.currentNode;
        if (!text.textContent?.trim() || text.parentElement?.closest(DRAWN)) continue;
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

    /** Empties the chapters' pictures while the cat is out, and fills them when it is home: both at once, not faded. @param {boolean} out */
    empty(out) {
      for (const el of places) {
        if (el.classList.contains('is-away') === out) continue;
        el.classList.toggle('is-away', out);
        el.classList.add('is-swapped');
      }
      requestAnimationFrame(() => requestAnimationFrame(() => places.forEach((el) => el.classList.remove('is-swapped'))));
    },
  };
}
