// @ts-check
/**
 * What of the town is this game's own: the office it is played in, on a floor from where the town is seen through its windows. The canvas
 * draws it (`scene.mjs`), and so does the picture that stands there before (`poster.mjs`).
 *
 * Across, nought is the middle of the stage; up and down it is the edge of the desk, and up is negative.
 *
 * @typedef {import('../shared/town.mjs').Brush} Brush
 * @typedef {import('../shared/town.mjs').Paint} Paint
 * @typedef {{ left: number, right: number, top: number, bare?: boolean }} Wall  From where to where it is seen. `bare`: nothing hangs on it and no window is in it.
 */

/** How much of the office the smallest stage shows, and how much of that is the desk. */
export const WIDE = 330;
export const TALL = 340;
export const DEEP = 70;
/** And how much of it the widest shows (`components/games/Stage.astro`). */
export const LONGEST = 1178;

/** The windows, from where to where in the wall, and the height they begin and end at over the desk. They are left of the middle: a phone shows none, and what the servers hang on is wall. */
export const WINDOWS = [[-565, -410], [-390, -235]];
export const [SILL, HEAD] = [96, 232];
/** The town is down there, and so much smaller. */
export const FAR = 0.62;
/** What there is of it, from the first window to the last. */
export const OUT = { left: -565, w: 330 };
/** The sun by day and the moon by night, in the window that most stages show. */
export const LIGHT = { x: -352, y: -196, r: 15 };
/** The room's floor begins so high over the desk, and what stands in the room stands there. */
const FLOOR = 36;
const STANDS = 14;

/** The shelf: how wide, and how far its middle is from the right edge. On the page it hangs so many pixels under the upper edge, clear of the corner's buttons. */
export const SHELF = { w: 96, right: 60, under: 62 };
/** A server on it, and how far one is from the next. A burning one is higher by its flames. */
export const SERVER = { w: 24, h: 27, apart: 31, flames: 11 };
const METAL = { line: '#2a2536', box: '#4a4460', slot: '#6f6889', on: '#86e0c1', burnt: '#2f2a3a', off: '#6b2f2f', board: '#8a6f5c' };

/** A chart in good spirits, a bar at a time: how high, and its colour. */
const CHART = /** @type {const} */ ([[12, '#a58be0'], [18, '#f0a08a'], [15, '#a58be0'], [27, '#6fc9ab']]);

/** The wall, with holes in it for the windows, and their frames. @param {Brush} brush @param {Paint} paint @param {Wall} wall */
function paintWindows(brush, paint, { left, right, top }) {
  const high = HEAD - SILL;
  brush.dip(paint.room);
  brush.box(left, top, right - left, -HEAD - top + 1);
  let from = left;
  for (const [start = 0, end = 0] of WINDOWS) {
    brush.box(from, -HEAD, start - from, high);
    from = end;
  }
  brush.box(from, -HEAD, right - from, high);
  brush.box(left, -SILL - 1, right - left, SILL + 1);
  brush.dip(paint.trim);
  for (const [start = 0, end = 0] of WINDOWS) {
    const wide = end - start;
    for (const x of [start - 3, start + wide / 2 - 2, end - 4]) brush.box(x, -HEAD - 3, x === start + wide / 2 - 2 ? 4 : 7, high + 4);
    brush.box(start - 3, -HEAD - 4, wide + 6, 7);
    brush.box(start - 9, -SILL - 3, wide + 18, 7, 2);
  }
}

/** A lamp on its cord, and the light under it. @param {Brush} brush @param {Paint} paint @param {number} x @param {number} top */
function paintLamp(brush, paint, x, top) {
  brush.dip(paint.light, 0.14);
  brush.shape([[x - 20, -216], [x + 20, -216], [x + 74, -FLOOR], [x - 74, -FLOOR]]);
  brush.dip(METAL.box);
  brush.box(x - 1, top, 2, -234 - top);
  brush.shape([[x - 7, -236], [x + 7, -236], [x + 22, -216], [x - 22, -216]]);
  brush.dip(paint.lit);
  brush.dot(x, -215, 8, 4);
}

/** Where a colleague works: a desk, a screen and a chair. @param {Brush} brush @param {Paint} paint @param {number} x  Its left end. */
function paintPlace(brush, paint, x) {
  brush.dip(METAL.box);
  brush.box(x + 34, -68, 6, 10);
  brush.box(x + 26, -61, 22, 3, 1.5);
  brush.dip(METAL.line);
  brush.box(x + 10, -98, 54, 33, 4);
  brush.dip(METAL.slot);
  for (const [y, w] of /** @type {const} */ ([[-91, 30], [-84, 38], [-77, 22]])) brush.box(x + 18, y, w, 3, 1.5);
  brush.dip(METAL.on);
  brush.dot(x + 57, -90, 2);
  brush.dip(paint.grain);
  for (const leg of [x + 6, x + 119]) brush.box(leg, -56, 5, 56 - STANDS);
  brush.dip(paint.wood);
  brush.box(x, -59, 130, 6, 2);
  brush.dip(METAL.box);
  brush.box(x + 91, -40, 5, 40 - STANDS);
  brush.box(x + 80, -STANDS - 2, 27, 4, 2);
  brush.dip('#8f78cf');
  brush.box(x + 78, -84, 31, 36, 9);
  brush.box(x + 74, -46, 39, 8, 4);
}

/** A bookcase with binders in it. @param {Brush} brush @param {Paint} paint @param {number} x  Its left side. */
function paintBooks(brush, paint, x) {
  brush.dip(paint.grain);
  brush.box(x, -160, 92, 160 - STANDS, 3);
  for (const [row, y] of [-154, -110, -66].entries()) {
    brush.dip(paint.wood);
    brush.box(x + 5, y, 82, 39);
    for (let nth = 0; nth < 7 - row; nth++) {
      brush.dip(BINDERS[(nth + row * 2) % BINDERS.length] ?? '');
      brush.box(x + 8 + nth * 11, y + 8 + ((nth + row) % 3) * 2, 9, 31 - ((nth + row) % 3) * 2, 1.5);
    }
  }
}
const BINDERS = ['#a58be0', '#f0a08a', '#6fc9ab', '#f2c27b'];

/** A plant in a pot. @param {Brush} brush @param {number} x  Its middle. */
function paintPlant(brush, x) {
  brush.dip('#5fae90');
  for (const [dx, y, r, ry] of /** @type {const} */ ([[-13, -74, 9, 20], [13, -78, 9, 20], [0, -92, 10, 26], [-6, -62, 9, 16], [8, -60, 9, 16]])) brush.dot(x + dx, y, r, ry);
  brush.dip('#e08d70');
  brush.shape([[x - 15, -48], [x + 15, -48], [x + 11, -STANDS], [x - 11, -STANDS]]);
  brush.box(x - 17, -51, 34, 7, 2);
}

/** The room behind the desk. @param {Brush} brush @param {Paint} paint @param {Wall} wall */
export function paintWall(brush, paint, wall) {
  const { left, right, top, bare } = wall;
  if (bare) {
    brush.dip(paint.room);
    brush.box(left, top, right - left, -top);
  } else {
    paintWindows(brush, paint, wall);
    brush.dip(paint.trim);
    brush.box(-161, -239, 72, 43, 4);
    CHART.forEach(([high, colour], nth) => {
      brush.dip(colour);
      brush.box(-152 + nth * 14.5, -202 - high, 10, high, 2);
    });
  }
  brush.dip(paint.trim);
  brush.box(left, -FLOOR - 5, right - left, 6);
  brush.dip(paint.floor);
  brush.box(left, -FLOOR, right - left, FLOOR);
  if (!bare) paintLamp(brush, paint, -196, top);
  for (const x of [-560, -388, 322]) paintPlace(brush, paint, x);
  paintBooks(brush, paint, 176);
  for (const x of [-206, 296, 486]) paintPlant(brush, x);
}

/** The desk, before everything that stands behind it. @param {Brush} brush @param {Paint} paint @param {{ left: number, right: number, deep: number }} desk */
export function paintDesk(brush, paint, { left, right, deep }) {
  // On it: a pile of paper, and the boss's mug.
  brush.dip(METAL.box);
  brush.box(246, -5, 64, 6, 2);
  for (const [nth, x] of [250, 253, 249].entries()) {
    brush.dip(nth % 2 ? paint.edge : paint.trim);
    brush.box(x, -9 - nth * 4, 54, 4, 1);
  }
  brush.dip('#8f78cf');
  brush.dot(352, -11, 7);
  brush.dip(paint.room);
  brush.dot(352, -11, 3.6);
  brush.dip('#8f78cf');
  brush.box(330, -21, 20, 22, 3);
  brush.dip(paint.wood);
  brush.box(left, 0, right - left, deep);
  brush.dip(paint.grain);
  brush.box(left, 0, right - left, 5);
}
/** What stands on the desk reaches so high over it. */
export const ON_DESK = 24;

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
