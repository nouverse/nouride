// @ts-check
/**
 * What of the town is this game's own: where the field lies over it, the clouds the cat flies through, and how much of it
 * all a stage shows. The canvas draws it (`scene.mjs`), and so does the picture that stands there before (`poster.mjs`).
 *
 * @typedef {import('../shared/town.mjs').Strip} Strip
 */

import { FIELD, GROUND } from './level.mjs';

/** What the smallest stage shows: the field, and over it a little sky for what is said in the corners. */
export const WIDE = FIELD.w;
export const TALL = FIELD.h + 50;
/** And the widest, in the field's units: a stage is no wider for its height (`components/games/Stage.astro`). */
export const LONGEST = 1180;
/** On the page, in its pixels: what is said in the corners is so high, and a thumb's button at the foot. */
const CORNERS = 60;
const THUMB = 84;

/** Where the field lies on a stage: in the middle, and under its corners where there is room. On a high one the thumb gets the ground, and the sky the rest. @param {import('../shared/view.mjs').View['view']} view */
export function placeField(view) {
  view.left = (FIELD.w - view.w) / 2;
  view.top = -Math.max(Math.min(view.h - FIELD.h, CORNERS / view.scale), view.h - GROUND - THUMB / view.scale);
}
/** The same for the page, in CSS: how far under the stage's edge the field begins. */
export const TOP = `max(min(100cqh - ${FIELD.h} * var(--u), ${CORNERS}px), 100cqh - ${GROUND} * var(--u) - ${THUMB}px)`;

/** The town is farther down than on the road, and smaller. */
export const FAR = 0.82;
/** The sun by day and the moon by night, from the right edge of the field and over the ground, in the town's units. */
export const LIGHT = { x: 150, y: -430, r: 30 };

/** The dashes along the street down there: one every so many units, the first of them here. In the town's units. */
export const DASHES = { first: 40, apart: 130, pace: 0.55 };

/** Clouds nearer than the hills, that go by almost as fast as somebody flies. @type {Strip} */
export const CLOUDS = {
  length: 1300,
  tall: 520,
  pace: 0.72,
  paint(brush, paint) {
    brush.dip(paint.wisp);
    for (const [x, y, size] of /** @type {Array<[number, number, number]>} */ ([[170, -300, 1.15], [560, -430, 0.8], [830, -226, 1.3], [1130, -366, 1]])) {
      for (const [dx, r] of /** @type {Array<[number, number]>} */ ([[-46, 15], [-20, 25], [12, 30], [42, 19]])) brush.dot(x + dx * size, y - r * size, r * size);
      brush.box(x - 46 * size, y - 16 * size, 88 * size, 16 * size, 7 * size);
    }
  },
};
