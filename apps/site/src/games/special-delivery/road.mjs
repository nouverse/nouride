// @ts-check
/**
 * What of the town is this game's own: the road the cat rides on, the wires the messages go by, and how much of it all a
 * stage shows. The canvas draws it (`scene.mjs`), and so does the picture that stands there before (`poster.mjs`).
 *
 * @typedef {import('../shared/town.mjs').Strip} Strip
 */

/** How much road and sky the smallest screen shows, and the road's own depth under the line it is ridden on. */
export const WIDE = 540;
export const TALL = 350;
export const DEEP = 62;
/** As much of the road as the widest stage shows: a stage is no wider for its height (`components/games/Stage.astro`). */
export const LONGEST = 1200;
/** The sun by day and the moon by night, from the right edge and over the road. */
export const LIGHT = { x: 128, y: -232, r: 27 };
/** The dashes along the road: one every so many units, the first of them here. */
export const MARKS = { first: 60, apart: 130 };

/** On a dark page the ride begins at night, this far into the day, and it gets light on the way. */
export const NIGHTFALL = 7000;

/** Where the cat rides, from the left edge; and a frame of its riding strip, with the wheels on the road's line. */
export const CAT = 96;
export const FRAME = { w: 141, h: 117.6, foot: 113.7 };

/** The line the messages travel by: poles, and wires that hang from one to the next. @type {Strip} */
export const POLES = {
  length: 840,
  tall: 220,
  pace: 0.7,
  paint(brush, paint) {
    brush.dip(paint.pole);
    for (const x of [0, 420, 840]) {
      brush.box(x - 4, -212, 8, 220);
      brush.box(x - 27, -200, 54, 6);
      for (const end of [-24, 24]) brush.wire(x + end, -201, 420, 46);
    }
  },
};
