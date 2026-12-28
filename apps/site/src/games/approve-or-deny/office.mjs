// @ts-check
/**
 * What of the town is this game's own: the office it is played in, on a floor from where the town is seen. The canvas
 * draws it (`scene.mjs`), and so does the picture that stands there before (`poster.mjs`).
 *
 * Across, nought is the middle of the stage; up and down it is the edge of the desk, and up is negative.
 *
 * @typedef {import('../shared/town.mjs').Brush} Brush
 * @typedef {import('../shared/town.mjs').Paint} Paint
 * @typedef {{ left: number, right: number, top: number, sill: number, bars: readonly number[] }} Wall  From where to where it is seen, how high the window begins over the desk, and where its bars are.
 */

/** How much of the office the smallest stage shows, and how much of that is the desk. */
export const WIDE = 330;
export const TALL = 340;
export const DEEP = 70;
/** And how much of it the widest shows (`components/games/Stage.astro`). */
export const LONGEST = 1178;

/** The window begins so high over the desk, and has a bar at each of these to either side of the middle. */
export const SILL = 96;
export const BARS = [118, 290, 462];
/** The town is down there, and so much smaller. */
export const FAR = 0.62;
/** The sun by day and the moon by night, from the left edge. */
export const LIGHT = { x: 46, y: -208, r: 17 };

/** The shelf: how wide, and how far its middle is from the right edge. On the page it hangs so many pixels under the upper edge, clear of the corner's buttons. */
export const SHELF = { w: 96, right: 60, under: 62 };
/** A server on it, and how far one is from the next. A burning one is higher by its flames. */
export const SERVER = { w: 24, h: 27, apart: 31, flames: 11 };
const METAL = { line: '#2a2536', box: '#4a4460', slot: '#6f6889', on: '#86e0c1', burnt: '#2f2a3a', off: '#6b2f2f', board: '#8a6f5c' };

/** The wall under the window, its sill, and the bars. @param {Brush} brush @param {Paint} paint @param {Wall} wall */
export function paintWall(brush, paint, { left, right, top, sill, bars }) {
  brush.dip(paint.edge);
  for (const x of bars) for (const at of [-x, x]) brush.box(at - 2.5, top, 5, -sill - top);
  brush.dip(paint.low);
  brush.box(left, -sill, right - left, sill);
  brush.dip(paint.pole, 0.45);
  brush.box(left, -sill, right - left, sill);
  brush.dip(paint.edge);
  brush.box(left, -sill - 3, right - left, 7);
}

/** The desk, before everything that stands behind it. @param {Brush} brush @param {Paint} paint @param {{ left: number, right: number, deep: number }} desk */
export function paintDesk(brush, paint, { left, right, deep }) {
  brush.dip(paint.ground);
  brush.box(left, 0, right - left, deep);
  brush.dip(paint.edge);
  brush.box(left, 0, right - left, 4);
}

/** The shelf's board. @param {Brush} brush @param {number} x  Its middle. @param {number} y  Its upper edge. */
export function paintShelf(brush, x, y) {
  brush.dip(METAL.board);
  brush.box(x - SHELF.w / 2, y, SHELF.w, 4, 2);
  for (const at of [-32, 32]) brush.box(x + at - 2, y + 3, 4, 7, 1.5);
}

/** A server, from the middle of its foot: running, or not any more. @param {Brush} brush @param {number} x @param {number} y @param {boolean} runs */
export function paintServer(brush, x, y, runs) {
  const { w, h } = SERVER;
  brush.dip(METAL.line);
  brush.box(x - w / 2, y - h, w, h, 4.5);
  brush.dip(runs ? METAL.box : METAL.burnt);
  brush.box(x - w / 2 + 1.3, y - h + 1.3, w - 2.6, h - 2.6, 3.4);
  for (const at of [0.25, 0.5, 0.75]) {
    brush.dip(METAL.slot);
    brush.box(x - 7.5, y - h * at - 1.2, 15, 2.4, 1.2);
    brush.dip(runs ? METAL.on : METAL.off);
    brush.dot(x + 5.6, y - h * at, 1.8);
  }
}
