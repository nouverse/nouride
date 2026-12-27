// @ts-check
/**
 * The manual's corner, where the cat stands under "On this page", and the button that sends it back there (`CatBack`).
 *
 * The words come first there too. Where a line of that list reaches in, or the list is longer than the window and its
 * lines pass through, the cat is under the window's edge and only its head looks out, in the outermost corner, which no
 * line reaches. The answer is on the page for the styles of both: `data-corner` is `free` or `taken`.
 *
 * @typedef {import('./spot.mjs').Box} Box
 */

import { overlaps } from './spot.mjs';

/** Room kept round them, in pixels, so neither leans on a word. */
const ROOM = 6;

/** @param {DOMRect} rect @returns {Box} */
export const boxOf = (rect) => ({ x: rect.left, y: rect.top, w: rect.width, h: rect.height });

/** The part of its element the cat fills: its drawing has air above the ears, for the hop. @param {Element} cat @returns {Box} */
export function drawnOf(cat) {
  const box = boxOf(cat.getBoundingClientRect());
  const { y = 0, height = 1 } = cat.querySelector('svg')?.viewBox.baseVal ?? {};
  const air = (box.h * -y) / height;
  return { ...box, y: box.y + air, h: box.h - air };
}

/**
 * @param {Element} list  The column the list is in, which scrolls where it is longer than the window.
 * @param {Element} cat
 * @param {Element | null} control  Its way back: none where less motion was asked for.
 */
export function settleCorner(list, cat, control) {
  const { dataset } = document.documentElement;
  // Measured where both stand in a free corner, so an answer never depends on the one before it.
  dataset.corner = 'free';
  const standing = [drawnOf(cat), ...(control ? [boxOf(control.getBoundingClientRect())] : [])];
  const lines = [...list.querySelectorAll('a span')].flatMap((words) => [...words.getClientRects()].map(boxOf));
  const passes = list.scrollHeight > list.clientHeight + 1;
  if (passes || lines.some((line) => standing.some((box) => overlaps(line, box, ROOM)))) dataset.corner = 'taken';
}
