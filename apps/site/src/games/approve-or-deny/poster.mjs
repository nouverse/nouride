// @ts-check
/** The game's first picture, written while the site is built: the office before a shift, and the cat behind the desk (`shared/poster.mjs`). */

import { NAMED, layer, painted, sky, stars } from '../shared/poster.mjs';
import { HILLS, TOWN, svgBrush } from '../shared/town.mjs';
import { CAT } from './cat.mjs';
import { BARS, DEEP, FAR, LIGHT, LONGEST, SERVER, SHELF, SILL, TALL, WIDE, paintDesk, paintServer, paintShelf, paintWall } from './office.mjs';

const top = DEEP - TALL;
/** As far as the widest stage shows the town, in its own units. */
const END = Math.ceil(LONGEST / FAR);
const half = LONGEST / 2;

/** @param {(brush: import('../shared/town.mjs').Brush) => void} paint */
const drawn = (paint) => {
  const { brush, lines } = svgBrush(LONGEST);
  paint(brush);
  return lines.join('');
};
/** Seen from the middle of the stage. */
const middle = { left: -WIDE / 2, top, wide: WIDE, tall: TALL };

export const poster = [
  layer({ ...middle, left: 0 }, 'xMinYMax', `${sky(LIGHT)}<g transform="translate(0 ${-SILL}) scale(${FAR})">${stars(END)}${[HILLS, TOWN].map((strip) => painted(strip, END)).join('')}</g>`),
  layer(middle, 'xMidYMax', drawn((brush) => paintWall(brush, NAMED, { left: -half, right: half, top: 2 * top, sill: SILL, bars: BARS }))),
  layer({ left: -WIDE, top: 0, wide: WIDE, tall: TALL }, 'xMaxYMin', drawn((brush) => {
    const foot = SERVER.flames + SERVER.h;
    paintShelf(brush, -SHELF.right, foot);
    for (const nth of [-1, 0, 1]) paintServer(brush, nth * SERVER.apart - SHELF.right, foot, true);
  }), `${SHELF.under}px`),
].join('');

/** The desk, which the cat stands behind. */
export const before = layer(middle, 'xMidYMax', drawn((brush) => paintDesk(brush, NAMED, { left: -half, right: half, deep: DEEP + 2 })));

/** The cat that waits, where it will stand up from, and the height its ears reach on the stage. */
export const waits = {
  at: `left: calc(50cqw - ${CAT.chin.x} * var(--u)); bottom: calc(${DEEP - CAT.h + CAT.chin.y + CAT.waits} * var(--u)); width: calc(${CAT.w} * var(--u))`,
  over: `calc(${Math.ceil(DEEP + CAT.waits + CAT.chin.y)} * var(--u))`,
  under: true,
};
