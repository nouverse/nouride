// @ts-check
/** The game's first picture, written while the site is built: the town and the road before the ride (`shared/poster.mjs`). */

import { NAMED, layer, painted, sky, stars } from '../shared/poster.mjs';
import { HILLS, TOWN, svgBrush } from '../shared/town.mjs';
import { CAT, DEEP, FRAME, LIGHT, LONGEST, MARKS, POLES, TALL, WIDE } from './road.mjs';

/** The road's surface and its dashes. */
function road() {
  const { brush, lines } = svgBrush(LONGEST);
  brush.dip(NAMED.ground);
  brush.box(0, 0, LONGEST, DEEP + 2);
  brush.dip(NAMED.edge);
  brush.box(0, 0, LONGEST, 3);
  brush.dip(NAMED.mark);
  for (let x = MARKS.first; x < LONGEST; x += MARKS.apart) brush.box(x, 28, 56, 6, 3);
  return lines.join('');
}

const view = { left: 0, top: DEEP - TALL, wide: WIDE, tall: TALL };

export const poster = [
  layer(view, 'xMaxYMax', sky({ ...LIGHT, x: WIDE - LIGHT.x })),
  layer(view, 'xMinYMax', `${stars(LONGEST)}${[HILLS, TOWN, POLES].map((strip) => painted(strip, LONGEST)).join('')}${road()}`),
].join('');

/** The cat that waits, on the wheels it will ride on, and the height its ears reach on the stage. */
export const waits = {
  at: `left: calc(${CAT - FRAME.w / 2} * var(--u)); bottom: calc(${Math.round(DEEP - (FRAME.h - FRAME.foot))} * var(--u)); width: calc(${FRAME.w} * var(--u))`,
  over: 'calc(162 * var(--u))',
};
